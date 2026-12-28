import { afterEach, describe, expect, it, vi } from 'vitest';
import { QuotaError } from './ai';
import { AgentCall, AgentOptions, runAgent } from './agent';
import { DEFAULT_ALT_PREFS } from './prompt';

const IMAGE = { data: 'QUJD', mimeType: 'image/png' as const };
/** Each provider's way of asking for a tool and of finishing. */
const WIRE = {
  anthropic: {
    use: (name: string, args: any) => ({ id: 'm', type: 'message', role: 'assistant', content: [{ type: 'tool_use', id: 'c1', name, input: args }], stop_reason: 'tool_use', usage: {} }),
    done: { id: 'm', type: 'message', role: 'assistant', content: [{ type: 'text', text: 'Finished' }], stop_reason: 'end_turn', usage: {} },
    toolName: (b: any) => b.tools[0].name,
  },
  openai: {
    use: (name: string, args: any) => ({ choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name, arguments: JSON.stringify(args) } }] } }] }),
    done: { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'Finished' } }] },
    toolName: (b: any) => b.tools[0].function.name,
  },
  gemini: {
    use: (name: string, args: any) => ({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name, args }, thoughtSignature: 'sig' }] } }] }),
    done: { candidates: [{ content: { role: 'model', parts: [{ text: 'Finished' }] } }] },
    toolName: (b: any) => b.tools[0].functionDeclarations[0].name,
  },
};

const setup = (provider: keyof typeof WIRE, answers: (object | number)[], execute: AgentOptions['execute']) => {
  const sent: any[] = [];
  vi.stubGlobal('fetch', async (input: any, init: any) => {
    const body = init?.body ?? (await input.text());
    sent.push(JSON.parse(typeof body === 'string' ? body : new TextDecoder().decode(body)));
    const a = answers[sent.length - 1];
    return typeof a === 'number' ? new Response('{"error":{"message":"limit"}}', { status: a, headers: { 'content-type': 'application/json', 'x-should-retry': 'false' } }) : new Response(JSON.stringify(a), { headers: { 'content-type': 'application/json' } });
  });
  const texts: string[] = [];
  const done = runAgent({
    provider, apiKey: 'k', task: 'Go', service: 'Shop', prefs: DEFAULT_ALT_PREFS, execute, onText: (t) => texts.push(t), signal: new AbortController().signal,
    tools: [{ name: 'files.update/alt', description: 'd', inputSchema: { type: 'object', properties: { id: { type: 'string' } } } }],
  });
  return { sent, texts, done };
};
afterEach(() => vi.unstubAllGlobals());

describe.each(Object.keys(WIRE) as (keyof typeof WIRE)[])('working with a service through %s', (provider) => {
  const wire = WIRE[provider];
  it('runs the tool, returns its text and image, and finishes', async () => {
    const calls: AgentCall[] = [];
    const t = setup(provider, [wire.use('files_update_alt', { id: '7' }), wire.done], async (c) => { calls.push(c); return { text: 'RESULT-1', images: [IMAGE] }; });
    await t.done;
    expect(wire.toolName(t.sent[0])).toBe('files_update_alt');
    expect(calls.map((c) => [c.name, c.args])).toEqual([['files.update/alt', { id: '7' }]]);
    const second = JSON.stringify(t.sent[1]);
    expect(second).toContain('RESULT-1');
    expect(second).toContain('QUJD');
    if (provider === 'gemini') expect(second).toContain('"thoughtSignature":"sig"');
    expect(t.texts).toEqual(['Finished']);
  });
  it('tells the AI about failures and unknown tools instead of stopping', async () => {
    const t = setup(provider, [wire.use('files_update_alt', {}), wire.use('made_up', {}), wire.done], async () => { throw new Error('DECLINED'); });
    await t.done;
    expect(JSON.stringify(t.sent[1])).toContain('DECLINED');
    expect(JSON.stringify(t.sent[2])).toContain('no such tool');
  });
  it('reports a used-up quota', async () => {
    const t = setup(provider, [429, 429, 429, 429, 429, 429], async () => ({ text: '' }));
    await expect(t.done).rejects.toBeInstanceOf(QuotaError);
  });
});
