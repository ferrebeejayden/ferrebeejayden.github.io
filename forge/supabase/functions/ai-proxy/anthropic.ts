import Anthropic from '@anthropic-ai/sdk';

import { toolsFor, userTurnText, type ProxyRequest, type ProxyResponse, type ProxyToolCall } from '../_shared/aiTools.ts';
import { EFFORT, systemPrompt } from './prompt.ts';

type Message = Anthropic.Beta.BetaMessage;
type MessageParam = Anthropic.Beta.BetaMessageParam;
type Block = Anthropic.Beta.BetaContentBlock;

const MODEL = () => Deno.env.get('AI_ANTHROPIC_MODEL') ?? 'claude-opus-5-5';

let client: Anthropic | null = null;
function anthropic(): Anthropic {
  // Reads ANTHROPIC_API_KEY from the function's secrets. The key never reaches the app.
  return (client ??= new Anthropic({ maxRetries: 2 }));
}

/** New user message in Anthropic's shape. */
function newUserMessage(input: ProxyRequest['input']): MessageParam {
  if (input.type === 'text') {
    const text = { type: 'text' as const, text: userTurnText(input.text, input.data) };
    if (!input.image) return { role: 'user', content: [text] };
    return { role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: input.image.media_type, data: input.image.data } }, text] };
  }
  return {
    role: 'user',
    content: input.results.map((r) => ({ type: 'tool_result' as const, tool_use_id: r.id, content: r.content, is_error: r.is_error || undefined })),
  };
}

/**
 * After a mid-output fallback, blocks of the declined attempt that sit before the last `fallback`
 * block must not be echoed back (thinking, tool_use, unpaired server tool use, unknown types).
 * Text blocks and the fallback block itself stay where they are.
 */
export function echoableContent(content: Block[]): Block[] {
  const last = content.map((b) => b.type).lastIndexOf('fallback');
  if (last < 0) return content;
  return content.filter((b, i) => i >= last || b.type === 'text');
}

export async function anthropicTurn(req: ProxyRequest): Promise<ProxyResponse> {
  const userMsg = newUserMessage(req.input);
  const messages = [...(req.history as MessageParam[]), userMsg];
  const tools = toolsFor(req.permissions).map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.input_schema as Anthropic.Beta.BetaTool.InputSchema,
    // Streamed request with client tools: stream tool inputs as generated. The app validates
    // every input against the tool's schema before running it.
    eager_input_streaming: true,
  }));

  let message: Message | null = null;
  for (let attempt = 0; attempt < 3 && !message; attempt++) {
    try {
      const stream = anthropic().beta.messages.stream({
        model: MODEL(),
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        // On a safety-classifier decline, re-run on Anthropic's recommended model for that category.
        fallbacks: 'default',
        cache_control: { type: 'ephemeral' },
        system: [{ type: 'text', text: systemPrompt(req.task) }],
        output_config: { effort: EFFORT[req.task] },
        tools: req.task === 'insight' ? tools.filter((t) => t.name !== 'propose_actions') : tools,
        messages,
      });
      message = await stream.finalMessage();
    } catch (err) {
      // API errors (auth, rate limit, bad request) are surfaced; an unparseable streamed tool
      // input or a dropped connection is retried.
      if (err instanceof Anthropic.APIError || attempt === 2) throw err;
    }
  }
  const msg = message!;
  const content = echoableContent(msg.content);
  const text = content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('\n')
    .trim();
  const toolCalls: ProxyToolCall[] = content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, input: b.input }));

  let stop: ProxyResponse['stop'] = 'other';
  if (msg.stop_reason === 'refusal') stop = 'refusal';
  else if (msg.stop_reason === 'max_tokens') stop = 'max_tokens';
  else if (msg.stop_reason === 'tool_use' && toolCalls.length) stop = 'tool_calls';
  else if (msg.stop_reason === 'end_turn' || msg.stop_reason === 'stop_sequence') stop = 'end';

  // On refusal or truncation the partial reply is dropped (its tool calls never run). The user
  // message is kept so tool_use/tool_result pairs stay intact; a following user message is merged
  // into the same turn by the API.
  const appended: unknown[] = stop === 'refusal' || stop === 'max_tokens' ? [userMsg] : [userMsg, { role: 'assistant', content }];
  return {
    provider: 'anthropic',
    model: msg.model,
    stop,
    appended,
    text: stop === 'refusal' ? '' : text,
    tool_calls: stop === 'tool_calls' ? toolCalls : [],
    refusal_category: msg.stop_details?.category ?? null,
    usage: { input_tokens: msg.usage.input_tokens + (msg.usage.cache_read_input_tokens ?? 0) + (msg.usage.cache_creation_input_tokens ?? 0), output_tokens: msg.usage.output_tokens },
  };
}
