import { personaDisplayName } from './personas.mjs';

export function buildBridgeMessages({ persona = '', personaName = '中性助手', personaId = 'neutral', context = '', history = [], maxMessages = 40 } = {}) {
  const system = [
    '你是' + personaName + '。按给定人设回答，并协助用户制卡；使用大白话，一次问不超过两三个问题。',
    persona,
    context,
    '当前是 OpenAI 兼容对话后端，只能讨论、引导和整理完整待确认稿，不能直接修改文件。不得声称已经写入、保存、检查或打包；需要落盘时，明确告诉用户切换到 Codex 后端或在修改模式中手动写入。',
  ].filter(Boolean).join('\n\n');
  const chat = history
    .filter((message) => message && !message.pinned && !message.pending && ['user', 'agent', 'assistant'].includes(message.role) && String(message.text || '').trim())
    .slice(-Math.max(1, maxMessages))
    .map((message) => {
      const role = message.role === 'user' ? 'user' : 'assistant';
      const previousPersona = message.personaId || 'xiaoxi';
      const previousName = personaDisplayName(previousPersona, message.personaName);
      const label = role === 'assistant' && (previousPersona !== personaId || previousName !== personaName)
        ? '【' + previousName + '此前的回复】\n' : '';
      return { role, content: label + String(message.text) };
    });
  return [{ role: 'system', content: system }, ...chat];
}

export async function requestBridgeCompletion({ baseUrl = '', apiKey = '', model, messages, temperature }, { timeoutMs = 8 * 60 * 1000, signal: cancellationSignal } = {}) {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = cancellationSignal ? AbortSignal.any([timeoutSignal, cancellationSignal]) : timeoutSignal;
  try {
    const base = String(baseUrl).replace(/\/+$/, '');
    const response = await fetch(base + '/chat/completions', {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: 'Bearer ' + apiKey } : {}) },
      body: JSON.stringify({ model, messages, temperature: typeof temperature === 'number' ? temperature : 0.7 }),
    });
    if (!response.ok) throw new Error('LLM ' + response.status + ' ' + (await response.text()).slice(0, 120));
    const result = await response.json();
    const text = result?.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) throw new Error('模型没有返回有效的文本答复');
    return text;
  } catch (error) {
    if (cancellationSignal?.aborted) throw new Error('本轮回复已停止');
    if (timeoutSignal.aborted) throw new Error('外部模型回复超时，请检查服务后重试');
    throw error;
  }
}
