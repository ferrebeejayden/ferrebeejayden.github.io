/**
 * Assistant conversation store. Runs the tool loop on-device:
 *   app → ai-proxy → model → tool calls → app runs them against local SQLite → results → …
 * History is provider-native and append-only (the proxy's `appended` messages, stored verbatim).
 * Data permissions are fixed when a conversation starts, so a running conversation never gains
 * access the user did not grant at that point.
 */
import { MAX_HISTORY_BYTES, stripImages, type AiProvider, type AiTask, type ProxyImage, type ProxyResponse } from '@shared/aiTools';
import { create } from 'zustand';

import { hasDb } from '@/db/driver';
import { kvDelete, kvGet, kvSet } from '@/db/helpers';
import { getPreferences } from '@/db/repos/settings';
import { parseProposal, undoApplied, type UndoRef } from '@/features/assistant/actions';
import { buildSnapshot, type Permissions } from '@/features/assistant/context';
import { runReadTool } from '@/features/assistant/tools';
import { AiError, sendTurn } from '@/services/ai/client';

const KEY = 'assistant.conversation';
const MAX_STEPS = 8;

export type ItemRole = 'user' | 'assistant' | 'actions' | 'notice' | 'error';

export interface ChatItem {
  id: string;
  role: ItemRole;
  text: string;
  at: number;
  /** Raw `propose_actions` input; rebuilt into validated cards when rendered. */
  proposal?: unknown;
  /** The user attached a photo to this message (the photo itself is not kept). */
  photo?: boolean;
  /** Names of the read tools used to produce the reply that follows. */
  tools?: string[];
}

export type ActionStatus = 'applied' | 'dismissed' | 'failed' | 'undone';

export interface Conversation {
  id: string;
  provider: AiProvider;
  task: AiTask;
  permissions: Permissions;
  history: unknown[];
  items: ChatItem[];
  actionStatus: Record<string, ActionStatus>;
  /** What each applied action wrote, keyed like actionStatus, so it can be undone later. */
  undo?: Record<string, UndoRef>;
  createdAt: number;
  model?: string;
  tokens: { input: number; output: number };
}

interface AssistantState {
  conv: Conversation | null;
  busy: boolean;
  status: string | null;
  load: () => void;
  start: (task?: AiTask) => Conversation;
  send: (text: string, opts?: { task?: AiTask; image?: ProxyImage }) => Promise<void>;
  stop: () => void;
  clear: () => void;
  applyAction: (itemId: string, actionKey: string) => string | null;
  dismissAction: (itemId: string, actionKey: string) => void;
  /** Reverses an applied action. Returns false when it can't be undone from here. */
  undoAction: (itemId: string, actionKey: string) => boolean;
}

let abort: AbortController | null = null;
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const TOOL_LABEL: Record<string, string> = {
  search_exercises: 'Searching exercises',
  get_training_history: 'Reading your workouts',
  get_exercise_progress: 'Checking progress',
  get_weekly_volume: 'Counting weekly sets',
  get_nutrition_log: 'Reading your food log',
  search_foods: 'Looking up foods',
  get_body_metrics: 'Reading body metrics',
  get_sleep_recovery: 'Reading sleep & recovery',
  get_activity: 'Reading activity',
  propose_actions: 'Preparing cards',
};

function persist(conv: Conversation | null) {
  if (!hasDb()) return;
  if (conv) kvSet(KEY, conv);
  else kvDelete(KEY);
}

export const useAssistant = create<AssistantState>((set, get) => {
  const update = (fn: (c: Conversation) => Conversation) => {
    const c = get().conv;
    if (!c) return;
    const next = fn(c);
    set({ conv: next });
    persist(next);
  };
  const push = (item: Omit<ChatItem, 'id' | 'at'>) => update((c) => ({ ...c, items: [...c.items, { ...item, id: uid(), at: Date.now() }] }));

  return {
    conv: null,
    busy: false,
    status: null,

    load: () => {
      if (get().conv || !hasDb()) return;
      const c = kvGet<Conversation | null>(KEY, null);
      if (c && Array.isArray(c.history) && Array.isArray(c.items)) set({ conv: { ...c, actionStatus: c.actionStatus ?? {}, tokens: c.tokens ?? { input: 0, output: 0 } } });
    },

    start: (task = 'chat') => {
      const prefs = getPreferences();
      const conv: Conversation = {
        id: uid(),
        provider: prefs.ai_provider,
        task,
        permissions: { ...prefs.ai_permissions },
        history: [],
        items: [],
        actionStatus: {},
        createdAt: Date.now(),
        tokens: { input: 0, output: 0 },
      };
      set({ conv });
      persist(conv);
      return conv;
    },

    send: async (raw, opts) => {
      const image = opts?.image;
      const text = raw.trim() || (image ? 'Estimate this meal from the photo and get it ready to log.' : '');
      if (!text || get().busy) return;
      if (!getPreferences().ai_enabled) return;
      let conv = get().conv ?? get().start(opts?.task);
      if (conv.history.length > 170 || JSON.stringify(conv.history).length > MAX_HISTORY_BYTES) {
        push({ role: 'notice', text: 'This conversation is getting long. Starting a new one keeps replies fast.' });
        conv = get().start(conv.task);
      }
      const first = conv.history.length === 0;
      push({ role: 'user', text, photo: image ? true : undefined });
      abort = new AbortController();
      set({ busy: true, status: 'Thinking' });

      let input: Parameters<typeof sendTurn>[0]['input'] = { type: 'text', text, data: first ? buildSnapshot(conv.permissions) : undefined, image };
      // True while the last history message is an assistant turn whose tool calls have no results yet.
      let dangling = false;
      let toolsUsed: string[] = [];
      try {
        for (let step = 0; step < MAX_STEPS; step++) {
          const c = get().conv!;
          const res: ProxyResponse = await sendTurn({ provider: c.provider, task: c.task, permissions: c.permissions, history: c.history, input }, abort.signal);
          update((x) => ({
            ...x,
            history: [...x.history, ...res.appended],
            model: res.model,
            tokens: { input: x.tokens.input + (res.usage?.input_tokens ?? 0), output: x.tokens.output + (res.usage?.output_tokens ?? 0) },
          }));
          dangling = false;
          if (res.text.trim()) {
            push({ role: 'assistant', text: res.text.trim(), tools: toolsUsed.length ? toolsUsed : undefined });
            toolsUsed = [];
          }
          if (res.stop === 'refusal') {
            push({ role: 'notice', text: 'The assistant could not help with that request.' });
            break;
          }
          if (res.stop === 'max_tokens') {
            push({ role: 'notice', text: 'The reply was cut short. Try asking for a shorter answer.' });
            break;
          }
          if (res.stop !== 'tool_calls' || !res.tool_calls.length) break;
          dangling = true;
          if (step === MAX_STEPS - 1) {
            push({ role: 'notice', text: 'The assistant needed too many steps. Try a more specific question.' });
            break;
          }
          const results = res.tool_calls.map((call) => {
            set({ status: TOOL_LABEL[call.name] ?? 'Working' });
            if (call.name === 'propose_actions') {
              const parsed = parseProposal(call.input);
              if (parsed.error) return { id: call.id, content: `INVALID_INPUT: ${parsed.error}. Re-issue propose_actions with valid actions.`, is_error: true };
              push({ role: 'actions', text: parsed.summary, proposal: call.input });
              const bad = parsed.actions.filter((a) => a.invalid);
              return {
                id: call.id,
                content: `Shown to the user as ${parsed.actions.length} card(s) for confirmation. Nothing is saved until they tap Apply.${bad.length ? ` These are shown as not applicable, with the reason: ${bad.map((a) => `${a.title}: ${a.invalid}`).join('; ')}.` : ''}`,
              };
            }
            if (!toolsUsed.includes(call.name)) toolsUsed.push(call.name);
            const r = runReadTool(call.name, call.input, c.permissions);
            return { id: call.id, content: r.content, is_error: r.isError || undefined };
          });
          if (step === MAX_STEPS - 2) results.forEach((r) => (r.content += '\n(Tool limit reached: reply to the user now without further tool calls.)'));
          input = { type: 'tool_results', results };
          set({ status: 'Thinking' });
        }
      } catch (e) {
        if ((e as Error)?.name === 'AbortError') push({ role: 'notice', text: 'Stopped.' });
        else if (e instanceof AiError) push({ role: 'error', text: e.code === 'rate_limited' && e.retryAfterSec ? `${e.message} Try again in ${Math.ceil(e.retryAfterSec / 60)} min.` : e.message });
        else push({ role: 'error', text: 'Something went wrong talking to the assistant.' });
      } finally {
        // Never leave a tool call without its result in history; providers reject that on the next turn.
        if (dangling) update((x) => ({ ...x, history: x.history.slice(0, -1) }));
        // Photos are only needed for this turn's tool loop: don't store or resend them.
        if (image) update((x) => ({ ...x, history: stripImages(x.history) }));
        abort = null;
        set({ busy: false, status: null });
      }
    },

    stop: () => abort?.abort(),

    clear: () => {
      abort?.abort();
      set({ conv: null });
      persist(null);
    },

    applyAction: (itemId, actionKey) => {
      const c = get().conv;
      const item = c?.items.find((i) => i.id === itemId);
      if (!c || !item || c.actionStatus[`${itemId}:${actionKey}`]) return null;
      const action = parseProposal(item.proposal).actions.find((a) => a.key === actionKey);
      if (!action || action.invalid) return null;
      try {
        const { message, undo } = action.apply();
        const k = `${itemId}:${actionKey}`;
        update((x) => ({ ...x, actionStatus: { ...x.actionStatus, [k]: 'applied' }, undo: undo ? { ...x.undo, [k]: undo } : x.undo }));
        return message;
      } catch {
        update((x) => ({ ...x, actionStatus: { ...x.actionStatus, [`${itemId}:${actionKey}`]: 'failed' } }));
        return null;
      }
    },

    dismissAction: (itemId, actionKey) => update((x) => ({ ...x, actionStatus: { ...x.actionStatus, [`${itemId}:${actionKey}`]: 'dismissed' } })),

    undoAction: (itemId, actionKey) => {
      const k = `${itemId}:${actionKey}`;
      const c = get().conv;
      const ref = c?.undo?.[k];
      if (!c || c.actionStatus[k] !== 'applied' || !ref) return false;
      try {
        if (!undoApplied(ref)) return false;
      } catch {
        return false;
      }
      update((x) => ({ ...x, actionStatus: { ...x.actionStatus, [k]: 'undone' } }));
      return true;
    },
  };
});
