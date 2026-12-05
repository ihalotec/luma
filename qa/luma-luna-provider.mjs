import { pathToFileURL } from 'node:url';

const ENDPOINT = 'https://9router.halotec.my.id/v1/chat/completions';
const MODEL = 'gpt-6-luna';
const OUTPUT_TOKEN_CAP = 24;
const RESPONSE_BYTE_CAP = 16_384;

async function readSmallJson(response) {
  if (!response.headers.get('content-type')?.toLowerCase().startsWith('application/json') || !response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > RESPONSE_BYTE_CAP) {
        await reader.cancel();
        return;
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}

export async function smoke({ key, transport = fetch }) {
  if (typeof key !== 'string' || !/^[\x21-\x7e]+$/.test(key)) return 'missing_or_invalid_key';

  try {
    const response = await transport(ENDPOINT, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
      headers: {
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: MODEL,
        messages: [{ role: 'user', content: 'Synthetic connectivity check. Reply with exactly LUMA_QA_OK.' }],
        max_tokens: OUTPUT_TOKEN_CAP,
        stream: false,
      }),
    });
    if (!response.ok) return 'http_failure';

    const payload = await readSmallJson(response);
    if (!payload || typeof payload !== 'object' || payload.error) return 'invalid_provider_response';
    if (payload.model !== MODEL) return 'model_mismatch';
    const choice = payload.choices?.[0];
    if (choice?.finish_reason !== 'stop') return 'incomplete_response';
    return typeof choice?.message?.content === 'string' && choice.message.content.trim() === 'LUMA_QA_OK'
      ? 'pass'
      : 'unexpected_reply';
  } catch {
    // Never print upstream response text, exception details or credentials.
    return 'transport_or_response_failure';
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await smoke({ key: process.env.LUMA_LUNA_QA_9ROUTER_KEY });
  console.log('Luma Luna provider smoke: ' + result);
  if (result !== 'pass') process.exitCode = 1;
}
