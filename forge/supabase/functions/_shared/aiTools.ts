/**
 * AI tool contract shared by the app (which executes the tools on-device) and the ai-proxy
 * edge function (which declares them to the model). Pure TypeScript, no dependencies, so it can
 * be imported from both Deno and React Native.
 *
 * Read tools return data from the user's local database, filtered by the data categories the
 * user allowed. The only write path is `propose_actions`: the app shows each proposed action
 * as a card and nothing changes until the user confirms it.
 */

export type DataCategory = 'training' | 'nutrition' | 'body' | 'sleep_recovery' | 'activity' | 'profile';
export type AiTask = 'chat' | 'log' | 'insight';
export type AiProvider = 'anthropic' | 'openai';

export interface JsonSchema {
  type: 'object';
  properties: Record<string, unknown>;
  required?: string[];
  additionalProperties?: boolean;
}

export interface ToolSpec {
  name: string;
  description: string;
  /** null = always available (no personal data returned beyond what the tool is about). */
  category: DataCategory | null;
  input_schema: JsonSchema;
}

const days = (def: number, max: number) => ({ type: 'integer', minimum: 1, maximum: max, description: `Number of days to look back, including today (default ${def}, max ${max}).` });

export const ACTION_TYPES = ['log_set', 'log_food', 'log_water', 'log_weight', 'log_cardio', 'log_sleep', 'create_template', 'schedule_workout', 'set_nutrition_targets'] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

export const TOOL_SPECS: ToolSpec[] = [
  {
    name: 'search_exercises',
    category: null,
    description:
      "Search the app's exercise library by name or alias (e.g. 'incline MTS press', 'RDL'). Returns ids, names, equipment and load type. Use it to resolve an exercise before proposing a set or a template, and to suggest alternatives.",
    input_schema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Exercise name or alias.' }, limit: { type: 'integer', minimum: 1, maximum: 15 } },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_training_history',
    category: 'training',
    description:
      'Completed workouts in a recent window: date, name, duration, and per exercise the completed working sets (weight in the user unit, reps, RIR/RPE when logged). Returns only what was actually logged; an empty list means no workouts in that window.',
    input_schema: { type: 'object', properties: { days: days(28, 180), exercise: { type: 'string', description: 'Optional: only include this exercise (name or id).' } }, additionalProperties: false },
  },
  {
    name: 'get_exercise_progress',
    category: 'training',
    description:
      'Per-session progress for one exercise: top set, estimated 1RM (an estimate), volume and average RIR, oldest first, plus personal records and the current progression suggestion. Use for questions like "am I progressing on bench?".',
    input_schema: { type: 'object', properties: { exercise: { type: 'string', description: 'Exercise name or id.' }, days: days(180, 730) }, required: ['exercise'], additionalProperties: false },
  },
  {
    name: 'get_weekly_volume',
    category: 'training',
    description: 'Hard sets per muscle (primary = 1, secondary = 0.5) for the last 7 days and the previous 7 days, plus days since each muscle was last trained.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_nutrition_log',
    category: 'nutrition',
    description: "Daily calorie and macro totals vs targets for a recent window, plus today's entries by meal. Days with nothing logged are reported as not logged (not as zero intake).",
    input_schema: {
      type: 'object',
      properties: { days: days(7, 60), include_entries: { type: 'boolean', description: 'Include individual food entries for each day (default: only for today).' } },
      additionalProperties: false,
    },
  },
  {
    name: 'search_foods',
    category: 'nutrition',
    description:
      "Search the user's foods (custom, recent and the built-in USDA-based reference database) for nutrition per 100 g and common serving sizes. Use this before proposing a food log so values come from a database rather than guesses; if nothing matches, say the values are estimates.",
    input_schema: { type: 'object', properties: { query: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 10 } }, required: ['query'], additionalProperties: false },
  },
  {
    name: 'get_body_metrics',
    category: 'body',
    description: 'Weigh-ins (scale and smoothed trend), weekly rate of change, body-fat and tape measurements for a recent window, and the active goal weight.',
    input_schema: { type: 'object', properties: { days: days(60, 365) }, additionalProperties: false },
  },
  {
    name: 'get_sleep_recovery',
    category: 'sleep_recovery',
    description: "Sleep duration and timing, resting heart rate, HRV, recovery check-ins (soreness, stress, energy) and today's readiness estimate. Readiness is an estimate, not a medical measurement.",
    input_schema: { type: 'object', properties: { days: days(14, 90) }, additionalProperties: false },
  },
  {
    name: 'get_activity',
    category: 'activity',
    description: 'Daily steps, active energy (estimate) and cardio sessions for a recent window.',
    input_schema: { type: 'object', properties: { days: days(14, 90) }, additionalProperties: false },
  },
  {
    name: 'propose_actions',
    category: null,
    description: `Prepare changes for the user to review. Nothing is saved until the user confirms each card in the app, so never say an item was logged — say it is ready to confirm.
Each action has a "type" and the fields for that type:
- log_set: exercise (name or id), weight (number, omit for bodyweight), unit ("kg"|"lb"), reps, set_type ("warmup"|"normal"|"failure"|"drop"), rir (optional). Logs into the active workout, or starts one.
- log_food: name, meal ("breakfast"|"lunch"|"dinner"|"snack"), grams OR servings, kcal, protein, carbs, fat (grams), food_id (from search_foods when available), estimated (true when values are not from a database).
- log_water: amount, unit ("ml"|"oz").
- log_weight: value, unit ("kg"|"lb").
- log_cardio: activity (e.g. "walking", "running", "cycling", "rowing"), minutes, distance + distance_unit ("km"|"mi") optional.
- log_sleep: bedtime and wake ("HH:MM", 24 h), date ("YYYY-MM-DD", the morning you woke up), quality 1–5 optional.
- create_template: name, exercises: [{ exercise, sets, rep_min, rep_max, rest_sec? }].
- schedule_workout: template (name or id), date ("YYYY-MM-DD").
- set_nutrition_targets: kcal, protein, carbs, fat. The app rejects unsafe values.
Only propose logs for things the user said they did or ate. Do not create history the user did not describe.`,
    input_schema: {
      type: 'object',
      properties: {
        summary: { type: 'string', description: 'One short sentence describing what is being proposed.' },
        actions: {
          type: 'array',
          minItems: 1,
          maxItems: 20,
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: [...ACTION_TYPES] },
              exercise: { type: 'string' },
              weight: { type: 'number' },
              unit: { type: 'string' },
              reps: { type: 'integer' },
              set_type: { type: 'string' },
              rir: { type: 'number' },
              name: { type: 'string' },
              meal: { type: 'string' },
              grams: { type: 'number' },
              servings: { type: 'number' },
              kcal: { type: 'number' },
              protein: { type: 'number' },
              carbs: { type: 'number' },
              fat: { type: 'number' },
              food_id: { type: 'string' },
              estimated: { type: 'boolean' },
              amount: { type: 'number' },
              value: { type: 'number' },
              activity: { type: 'string' },
              minutes: { type: 'number' },
              distance: { type: 'number' },
              distance_unit: { type: 'string' },
              bedtime: { type: 'string' },
              wake: { type: 'string' },
              date: { type: 'string' },
              quality: { type: 'integer' },
              template: { type: 'string' },
              exercises: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: { exercise: { type: 'string' }, sets: { type: 'integer' }, rep_min: { type: 'integer' }, rep_max: { type: 'integer' }, rest_sec: { type: 'integer' } },
                  required: ['exercise', 'sets'],
                },
              },
            },
            required: ['type'],
          },
        },
      },
      required: ['summary', 'actions'],
      additionalProperties: false,
    },
  },
];

/** Tools available for a set of permissions (stable order, so the prompt prefix stays cacheable). */
export function toolsFor(permissions: Partial<Record<DataCategory, boolean>>): ToolSpec[] {
  return TOOL_SPECS.filter((t) => t.category == null || !!permissions[t.category]);
}

export const TOOL_NAMES = new Set(TOOL_SPECS.map((t) => t.name));

export type ProxyInput =
  | {
      type: 'text';
      text: string;
      /** Snapshot of allowed user data (JSON). Sent with the first message of a conversation only. */
      data?: string;
      /** Optional photo (a meal or a nutrition label). The app swaps it for a placeholder once the turn's tool loop ends. */
      image?: ProxyImage;
    }
  | { type: 'tool_results'; results: { id: string; content: string; is_error?: boolean }[] };

/** Request body sent by the app to the ai-proxy function. */
export interface ProxyRequest {
  provider: AiProvider;
  task: AiTask;
  /** Data categories the user allowed when this conversation started (fixed per conversation). */
  permissions: Partial<Record<DataCategory, boolean>>;
  /** Provider-native history, append-only: exactly the `appended` messages of earlier turns, in order. */
  history: unknown[];
  input: ProxyInput;
}

export interface ProxyToolCall {
  id: string;
  name: string;
  input: unknown;
}

/** One model turn. The app executes `tool_calls` locally and sends their results as the next input. */
export interface ProxyResponse {
  provider: AiProvider;
  model: string;
  stop: 'end' | 'tool_calls' | 'refusal' | 'max_tokens' | 'other';
  /** Provider-native messages to append to `history` verbatim (the new user message, then the reply). */
  appended: unknown[];
  text: string;
  tool_calls: ProxyToolCall[];
  refusal_category?: string | null;
  usage?: { input_tokens: number; output_tokens: number };
}

export interface ProxyError {
  error: string;
  code: 'unauthorized' | 'rate_limited' | 'bad_request' | 'not_configured' | 'upstream' | 'too_large';
  retry_after_sec?: number;
}

export interface ProxyImage {
  media_type: (typeof IMAGE_TYPES)[number];
  /** Base64 without a data: prefix. */
  data: string;
}

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
/** Base64 characters allowed for one photo (about 520 KB of JPEG). The app resizes photos well below this. */
export const MAX_IMAGE_CHARS = 700_000;
export const MAX_REQUEST_BYTES = 1_200_000;
/** The app starts a new conversation once history grows past this. */
export const MAX_HISTORY_BYTES = 280_000;
export const IMAGE_PLACEHOLDER = '[A photo was attached here. It is not kept in the conversation; rely on what you said about it.]';

/**
 * Replaces image parts in provider-native history (Anthropic `image` blocks, OpenAI `image_url`
 * parts) with a text placeholder, so photos aren't stored on the device or resent every turn.
 */
export function stripImages(history: unknown[]): unknown[] {
  return history.map((m) => {
    const msg = m as { content?: unknown };
    if (!msg || !Array.isArray(msg.content)) return m;
    if (!msg.content.some((p) => p && (p.type === 'image' || p.type === 'image_url'))) return m;
    return { ...msg, content: msg.content.map((p) => (p && (p.type === 'image' || p.type === 'image_url') ? { type: 'text', text: IMAGE_PLACEHOLDER } : p)) };
  });
}

/** Wraps the user's message (and the first-turn data snapshot) so data is never read as instructions. */
export function userTurnText(text: string, data?: string): string {
  const msg = `<message>\n${text}\n</message>`;
  return data ? `<user_data>\n${data}\n</user_data>\n\n${msg}` : msg;
}
