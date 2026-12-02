/// <reference path="../supabase/functions/_shared/deno-shim.d.ts" />
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/haptics', () => ({ haptic: () => {}, setHapticsEnabled: () => {} }));
vi.mock('@/services/notifications', () => ({ scheduleRestEnd: async () => {}, cancelRestNotifications: async () => {} }));
vi.mock('@/services/liveActivity', () => ({ updateRestActivity: () => {}, endRestActivity: () => {}, startRestActivity: () => {} }));
const sendTurn = vi.fn();
vi.mock('@/services/ai/client', () => ({
  aiAvailable: () => true,
  sendTurn: (...a: unknown[]) => sendTurn(...a),
  AiError: class AiError extends Error {
    constructor(
      m: string,
      readonly code: string,
    ) {
      super(m);
    }
  },
}));

import { echoableContent } from '../supabase/functions/ai-proxy/anthropic';
import { validateRequest } from '../supabase/functions/ai-proxy/validate';
import { IMAGE_PLACEHOLDER, stripImages, toolsFor, userTurnText } from '@shared/aiTools';

import { addDays, today } from '@/core/dates';
import { invalidateExerciseIndex, saveCustomExercise } from '@/db/repos/exercises';
import { dayTotals } from '@/db/repos/nutrition';
import { getTemplate, listTemplates } from '@/db/repos/templates';
import { getPreferences, updatePreferences, updateProfile } from '@/db/repos/settings';
import { parseProposal, undoApplied } from '@/features/assistant/actions';
import { buildSnapshot } from '@/features/assistant/context';
import { runReadTool } from '@/features/assistant/tools';
import { targetsForDay } from '@/features/nutrition/plan';
import { useAssistant } from '@/state/assistant';
import { useWorkout } from '@/state/workout';

import { freshDb } from './helpers/db';

const ok = { provider: 'anthropic', task: 'chat', permissions: { training: true }, history: [], input: { type: 'text', text: 'hi' } };

beforeEach(async () => {
  await freshDb();
  saveCustomExercise({ name: 'MTS Incline Press', aliases: ['Incline MTS press'], primary: ['chest'], equipment: 'mts', mechanic: 'compound', loadType: 'per_side', repMin: 6, repMax: 8 });
  invalidateExerciseIndex();
  useWorkout.setState({ draft: null, undoStack: [] });
  useAssistant.setState({ conv: null, busy: false, status: null });
  sendTurn.mockReset();
});

describe('ai-proxy request validation', () => {
  it('accepts a well-formed request', () => expect(validateRequest(ok)).toBeNull());
  it('rejects unknown providers, tasks and permission keys', () => {
    expect(validateRequest({ ...ok, provider: 'other' })).toMatch(/provider/);
    expect(validateRequest({ ...ok, task: 'admin' })).toMatch(/task/);
    expect(validateRequest({ ...ok, permissions: { everything: true } })).toMatch(/permissions/);
  });
  it('bounds message, history and tool results', () => {
    expect(validateRequest({ ...ok, input: { type: 'text', text: 'x'.repeat(4001) } })).toMatch(/4000/);
    expect(validateRequest({ ...ok, history: new Array(201).fill({}) })).toMatch(/history/);
    expect(validateRequest({ ...ok, input: { type: 'tool_results', results: [{ id: 1, content: 'x' }] } })).toMatch(/tool results/);
    expect(validateRequest({ ...ok, input: { type: 'tool_results', results: [{ id: 'a', content: 'x' }] } })).toBeNull();
  });
  it('accepts small base64 photos and rejects the rest', () => {
    const img = (media_type: string, data: string) => ({ ...ok, input: { type: 'text', text: 'what is this?', image: { media_type, data } } });
    expect(validateRequest(img('image/jpeg', 'QUJD'))).toBeNull();
    expect(validateRequest(img('image/gif', 'QUJD'))).toMatch(/image/i);
    expect(validateRequest(img('image/jpeg', 'not base64!'))).toMatch(/base64/);
    expect(validateRequest(img('image/jpeg', 'A'.repeat(700_001)))).toMatch(/too large/);
  });
});

describe('photo history', () => {
  it('replaces Anthropic and OpenAI image parts with a placeholder and leaves the rest alone', () => {
    const h = [
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } },
          { type: 'text', text: 'lunch' },
        ],
      },
      { role: 'assistant', content: [{ type: 'text', text: 'ok' }] },
      {
        role: 'user',
        content: [
          { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,QUJD' } },
          { type: 'text', text: 'dinner' },
        ],
      },
      { role: 'user', content: 'plain' },
    ];
    const out = stripImages(h) as { content: unknown }[];
    expect(JSON.stringify(out)).not.toMatch(/QUJD/);
    expect(out[0].content).toEqual([
      { type: 'text', text: IMAGE_PLACEHOLDER },
      { type: 'text', text: 'lunch' },
    ]);
    expect(out[1]).toBe(h[1]);
    expect(out[3]).toBe(h[3]);
  });
});

describe('shared tool contract', () => {
  it('only exposes tools for allowed categories, in a stable order', () => {
    const none = toolsFor({}).map((t) => t.name);
    expect(none).toEqual(['search_exercises', 'propose_actions']);
    const training = toolsFor({ training: true }).map((t) => t.name);
    expect(training).toContain('get_training_history');
    expect(training).not.toContain('get_nutrition_log');
  });
  it('wraps user data so it is never read as instructions', () => {
    expect(userTurnText('hello', '{"a":1}')).toBe('<user_data>\n{"a":1}\n</user_data>\n\n<message>\nhello\n</message>');
  });
});

describe('fallback echo rule', () => {
  it('drops declined non-text blocks before the last fallback block', () => {
    const blocks = [{ type: 'thinking' }, { type: 'text', text: 'a' }, { type: 'tool_use', id: 'x' }, { type: 'fallback' }, { type: 'thinking' }, { type: 'tool_use', id: 'y' }] as never[];
    expect(echoableContent(blocks).map((b: { type: string }) => b.type)).toEqual(['text', 'fallback', 'thinking', 'tool_use']);
  });
  it('leaves content without a fallback unchanged', () => {
    const blocks = [{ type: 'thinking' }, { type: 'tool_use' }] as never[];
    expect(echoableContent(blocks)).toBe(blocks);
  });
});

describe('on-device read tools', () => {
  it('enforces data permissions on every call', () => {
    const r = runReadTool('get_training_history', {}, { training: false });
    expect(r.isError).toBe(true);
    expect(r.content).toMatch(/not shared training/);
    expect(runReadTool('get_training_history', {}, { training: true }).isError).toBe(false);
  });
  it('rejects unknown tools and malformed input', () => {
    expect(runReadTool('delete_everything', {}, { training: true }).isError).toBe(true);
    expect(runReadTool('search_exercises', 'bench', {}).content).toMatch(/INVALID_JSON/);
  });
  it('reports empty history as nothing logged, never as invented data', () => {
    const r = JSON.parse(runReadTool('get_training_history', { days: 28 }, { training: true }).content);
    expect(JSON.stringify(r)).not.toMatch(/"weight":\s*\d/);
  });
  it('searches the exercise library without any permission', () => {
    const r = runReadTool('search_exercises', { query: 'incline mts press' }, {});
    expect(r.isError).toBe(false);
    expect(r.content).toMatch(/MTS Incline Press/);
  });
});

describe('proposed actions', () => {
  it('rejects calorie targets below the safety floor', () => {
    updateProfile({ sex: 'female' });
    const p = parseProposal({ summary: 's', actions: [{ type: 'set_nutrition_targets', kcal: 1000, protein: 100, carbs: 80, fat: 31 }] });
    expect(p.actions[0].invalid).toMatch(/1200/);
    updateProfile({ sex: 'male' });
    const m = parseProposal({ summary: 's', actions: [{ type: 'set_nutrition_targets', kcal: 1400, protein: 150, carbs: 120, fat: 35 }] });
    expect(m.actions[0].invalid).toMatch(/1500/);
  });
  it('rejects macros that do not add up, and applies valid targets', () => {
    updateProfile({ sex: 'male' });
    expect(parseProposal({ summary: 's', actions: [{ type: 'set_nutrition_targets', kcal: 2500, protein: 50, carbs: 50, fat: 20 }] }).actions[0].invalid).toMatch(/add up/);
    const a = parseProposal({ summary: 's', actions: [{ type: 'set_nutrition_targets', kcal: 2400, protein: 180, carbs: 260, fat: 70 }] }).actions[0];
    expect(a.invalid).toBeUndefined();
    const before = targetsForDay(today())?.kcal ?? null;
    const r = a.apply();
    expect(targetsForDay(today())?.kcal).toBe(2400);
    expect(targetsForDay(today())?.source).toBe('coach');
    expect(undoApplied(r.undo!)).toBe(true);
    expect(targetsForDay(today())?.kcal ?? null).toBe(before);
  });
  it('logs a set into the active workout in the user unit', () => {
    updatePreferences({ unit_weight: 'lb' });
    const p = parseProposal({ summary: 's', actions: [{ type: 'log_set', exercise: 'Incline MTS press', weight: 70, unit: 'lb', reps: 7 }] });
    expect(p.actions[0].title).toBe('MTS Incline Press');
    p.actions[0].apply();
    const ex = useWorkout.getState().draft!.exercises[0];
    const done = ex.sets.filter((s) => s.completed);
    expect(done).toHaveLength(1);
    expect(done[0].reps).toBe(7);
    expect(done[0].weightKg).toBeCloseTo(70 * 0.45359237, 3);
  });
  it('undoes a logged set and a logged food, but not a set from a finished workout', () => {
    const set = parseProposal({ summary: 's', actions: [{ type: 'log_set', exercise: 'MTS Incline Press', weight: 50, reps: 8 }] }).actions[0].apply();
    expect(undoApplied(set.undo!)).toBe(true);
    expect(useWorkout.getState().draft!.exercises[0].sets.filter((s) => s.completed)).toHaveLength(0);
    expect(undoApplied(set.undo!)).toBe(false);
    const food = parseProposal({ summary: 's', actions: [{ type: 'log_food', name: 'Toast', meal: 'breakfast', kcal: 200, protein: 6, carbs: 30, fat: 5 }] }).actions[0].apply();
    expect(Math.round(dayTotals(today()).kcal)).toBe(200);
    expect(undoApplied(food.undo!)).toBe(true);
    expect(Math.round(dayTotals(today()).kcal)).toBe(0);
  });
  it('flags unknown exercises instead of guessing', () => {
    expect(parseProposal({ summary: 's', actions: [{ type: 'log_set', exercise: 'Quantum Squat', reps: 5, weight: 100 }] }).actions[0].invalid).toMatch(/find/);
  });
  it('labels food without a database match as an estimate', () => {
    const a = parseProposal({ summary: 's', actions: [{ type: 'log_food', name: 'Homemade curry', meal: 'dinner', kcal: 650, protein: 30, carbs: 70, fat: 25 }] }).actions[0];
    expect(a.estimated).toBe(true);
    a.apply();
    expect(Math.round(dayTotals(today()).kcal)).toBe(650);
  });
  it('limits sleep logs to recent nights and future dates are refused', () => {
    expect(parseProposal({ summary: 's', actions: [{ type: 'log_sleep', bedtime: '23:00', wake: '07:00', date: addDays(today(), 1) }] }).actions[0].invalid).toBeTruthy();
    expect(parseProposal({ summary: 's', actions: [{ type: 'log_sleep', bedtime: '23:00', wake: '07:00', date: addDays(today(), -30) }] }).actions[0].invalid).toBeTruthy();
    const a = parseProposal({ summary: 's', actions: [{ type: 'log_sleep', bedtime: '23:30', wake: '07:00' }] }).actions[0];
    expect(a.invalid).toBeUndefined();
    expect(a.detail).toMatch(/7\.5 h/);
  });
  it('refuses to schedule in the past and handles unsupported types', () => {
    expect(parseProposal({ summary: 's', actions: [{ type: 'schedule_workout', template: 'x', date: addDays(today(), -1) }] }).actions[0].invalid).toBeTruthy();
    expect(parseProposal({ summary: 's', actions: [{ type: 'delete_history' }] }).actions[0].invalid).toMatch(/Unsupported/);
    expect(parseProposal(null).error).toBeTruthy();
  });
  it('creates templates only from known exercises', () => {
    expect(parseProposal({ summary: 's', actions: [{ type: 'create_template', name: 'Push', exercises: [{ exercise: 'Nope', sets: 3 }] }] }).actions[0].invalid).toMatch(/Nope/);
    const a = parseProposal({ summary: 's', actions: [{ type: 'create_template', name: 'Push', exercises: [{ exercise: 'MTS Incline Press', sets: 3, rep_min: 6, rep_max: 8 }] }] }).actions[0];
    a.apply();
    const t = getTemplate(listTemplates().find((x) => x.name === 'Push')!.id);
    expect(t?.exercises[0].sets).toHaveLength(3);
    expect(t?.exercises[0].repMax).toBe(8);
  });
});

describe('context snapshot', () => {
  it('includes only allowed categories', () => {
    updateProfile({ injuries: 'left shoulder' });
    expect(buildSnapshot({ profile: false })).not.toMatch(/shoulder/);
    expect(buildSnapshot({ profile: true })).toMatch(/shoulder/);
    expect(buildSnapshot({})).not.toMatch(/nutrition_today/);
  });
});

describe('assistant tool loop', () => {
  beforeEach(() => updatePreferences({ ai_enabled: true, ai_permissions: { ...getPreferences().ai_permissions, training: true } }));

  it('runs read tools locally, sends results back and stores provider history verbatim', async () => {
    sendTurn
      .mockResolvedValueOnce({ provider: 'anthropic', model: 'm', stop: 'tool_calls', appended: ['u1', 'a1'], text: '', tool_calls: [{ id: 't1', name: 'get_weekly_volume', input: {} }] })
      .mockResolvedValueOnce({ provider: 'anthropic', model: 'm', stop: 'end', appended: ['r1', 'a2'], text: 'You did 0 chest sets.', tool_calls: [] });
    await useAssistant.getState().send('How much chest volume?');
    expect(sendTurn).toHaveBeenCalledTimes(2);
    const first = sendTurn.mock.calls[0][0];
    expect(first.input.type).toBe('text');
    expect(typeof first.input.data).toBe('string');
    const second = sendTurn.mock.calls[1][0];
    expect(second.input.type).toBe('tool_results');
    expect(second.input.results[0].id).toBe('t1');
    expect(second.history).toEqual(['u1', 'a1']);
    const conv = useAssistant.getState().conv!;
    expect(conv.history).toEqual(['u1', 'a1', 'r1', 'a2']);
    expect(conv.items.map((i) => i.role)).toEqual(['user', 'assistant']);
    expect(conv.items[1].tools).toEqual(['get_weekly_volume']);
  });

  it('shows proposals as cards and saves nothing until applied', async () => {
    sendTurn
      .mockResolvedValueOnce({
        provider: 'anthropic',
        model: 'm',
        stop: 'tool_calls',
        appended: ['u', 'a'],
        text: 'Ready to confirm:',
        tool_calls: [{ id: 'p', name: 'propose_actions', input: { summary: 'Log water', actions: [{ type: 'log_water', amount: 500, unit: 'ml' }] } }],
      })
      .mockResolvedValueOnce({ provider: 'anthropic', model: 'm', stop: 'end', appended: ['r', 'a2'], text: 'Tap Apply to save it.', tool_calls: [] });
    await useAssistant.getState().send('I drank 500 ml of water');
    expect(sendTurn.mock.calls[1][0].input.results[0].content).toMatch(/Nothing is saved/);
    const item = useAssistant.getState().conv!.items.find((i) => i.role === 'actions')!;
    expect(item).toBeTruthy();
    const { todaySummary } = await import('@/db/repos/health');
    expect(todaySummary().waterMl).toBe(0);
    expect(useAssistant.getState().applyAction(item.id, '0-log_water')).toMatch(/Water/);
    expect(todaySummary().waterMl).toBe(500);
    expect(useAssistant.getState().applyAction(item.id, '0-log_water')).toBeNull();
    expect(useAssistant.getState().undoAction(item.id, '0-log_water')).toBe(true);
    expect(todaySummary().waterMl).toBe(0);
    expect(useAssistant.getState().conv!.actionStatus[`${item.id}:0-log_water`]).toBe('undone');
    expect(useAssistant.getState().undoAction(item.id, '0-log_water')).toBe(false);
  });

  it('sends a photo with one turn only and does not keep it in history', async () => {
    const userWithImage = {
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } },
        { type: 'text', text: 'm' },
      ],
    };
    sendTurn
      .mockResolvedValueOnce({
        provider: 'anthropic',
        model: 'm',
        stop: 'tool_calls',
        appended: [userWithImage, { role: 'assistant', content: [] }],
        text: '',
        tool_calls: [{ id: 't1', name: 'search_foods', input: { query: 'rice' } }],
      })
      .mockResolvedValueOnce({ provider: 'anthropic', model: 'm', stop: 'end', appended: ['r', 'a'], text: 'Looks like rice and chicken.', tool_calls: [] });
    await useAssistant.getState().send('', { task: 'log', image: { media_type: 'image/jpeg', data: 'QUJD' } });
    expect(sendTurn.mock.calls[0][0].input.image.data).toBe('QUJD');
    expect(sendTurn.mock.calls[0][0].input.text).toMatch(/photo/);
    // The tool loop still sees the photo…
    expect(JSON.stringify(sendTurn.mock.calls[1][0].history)).toMatch(/QUJD/);
    // …but once the turn ends it is gone from stored history.
    const conv = useAssistant.getState().conv!;
    expect(JSON.stringify(conv.history)).not.toMatch(/QUJD/);
    expect(conv.items.find((i) => i.role === 'user')?.photo).toBe(true);
  });

  it('never leaves an unanswered tool call in history after a failure', async () => {
    sendTurn
      .mockResolvedValueOnce({ provider: 'anthropic', model: 'm', stop: 'tool_calls', appended: ['u', 'a-with-tool-call'], text: '', tool_calls: [{ id: 't', name: 'get_weekly_volume', input: {} }] })
      .mockRejectedValueOnce(new Error('network'));
    await useAssistant.getState().send('volume?');
    const conv = useAssistant.getState().conv!;
    expect(conv.history).toEqual(['u']);
    expect(conv.items.at(-1)?.role).toBe('error');
    expect(useAssistant.getState().busy).toBe(false);
  });

  it('does nothing while the assistant is turned off', async () => {
    updatePreferences({ ai_enabled: false });
    await useAssistant.getState().send('hello');
    expect(sendTurn).not.toHaveBeenCalled();
  });
});
