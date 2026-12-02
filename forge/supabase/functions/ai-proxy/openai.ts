import OpenAI from 'openai';

import { toolsFor, userTurnText, type ProxyRequest, type ProxyResponse, type ProxyToolCall } from '../_shared/aiTools.ts';
import { systemPrompt } from './prompt.ts';

type Msg = OpenAI.Chat.Completions.ChatCompletionMessageParam;

let client: OpenAI | null = null;
function openai(): OpenAI {
  // Reads OPENAI_API_KEY from the function's secrets. The key never reaches the app.
  return (client ??= new OpenAI({ maxRetries: 2 }));
}

/** OpenAI model id must be configured explicitly (AI_OPENAI_MODEL); there is no built-in default. */
export const openaiConfigured = () => !!Deno.env.get('OPENAI_API_KEY') && !!Deno.env.get('AI_OPENAI_MODEL');

function newMessages(input: ProxyRequest['input']): Msg[] {
  if (input.type === 'text') {
    const text = userTurnText(input.text, input.data);
    if (!input.image) return [{ role: 'user', content: text }];
    return [
      {
        role: 'user',
        content: [
          { type: 'image_url', image_url: { url: `data:${input.image.media_type};base64,${input.image.data}` } },
          { type: 'text', text },
        ],
      },
    ];
  }
  return input.results.map((r) => ({ role: 'tool' as const, tool_call_id: r.id, content: r.is_error ? `ERROR: ${r.content}` : r.content }));
}

export async function openaiTurn(req: ProxyRequest): Promise<ProxyResponse> {
  const added = newMessages(req.input);
  const tools: OpenAI.Chat.Completions.ChatCompletionTool[] = toolsFor(req.permissions)
    .filter((t) => req.task !== 'insight' || t.name !== 'propose_actions')
    .map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema as unknown as Record<string, unknown> } }));
  const res = await openai().chat.completions.create({
    model: Deno.env.get('AI_OPENAI_MODEL')!,
    max_completion_tokens: 16000,
    messages: [{ role: 'system', content: systemPrompt(req.task) }, ...(req.history as Msg[]), ...added],
    tools,
  });
  const choice = res.choices[0];
  const m = choice?.message;
  const calls: ProxyToolCall[] = (m?.tool_calls ?? [])
    .filter((c): c is OpenAI.Chat.Completions.ChatCompletionMessageFunctionToolCall => c.type === 'function')
    .map((c) => {
      let input: unknown = null;
      try {
        input = JSON.parse(c.function.arguments);
      } catch {
        input = { __invalid_json: c.function.arguments };
      }
      return { id: c.id, name: c.function.name, input };
    });
  const refused = !!m?.refusal || choice?.finish_reason === 'content_filter';
  const stop: ProxyResponse['stop'] = refused ? 'refusal' : choice?.finish_reason === 'length' ? 'max_tokens' : calls.length ? 'tool_calls' : choice?.finish_reason === 'stop' ? 'end' : 'other';
  const assistant: Msg = { role: 'assistant', content: m?.content ?? null, ...(m?.tool_calls?.length ? { tool_calls: m.tool_calls } : {}) };
  return {
    provider: 'openai',
    model: res.model,
    stop,
    appended: stop === 'refusal' || stop === 'max_tokens' ? added : [...added, assistant],
    text: refused ? '' : (m?.content ?? '').trim(),
    tool_calls: stop === 'tool_calls' ? calls : [],
    refusal_category: refused ? 'content_filter' : null,
    usage: res.usage ? { input_tokens: res.usage.prompt_tokens, output_tokens: res.usage.completion_tokens } : undefined,
  };
}
