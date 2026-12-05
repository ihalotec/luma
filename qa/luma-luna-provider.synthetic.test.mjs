import assert from 'node:assert/strict';
import test from 'node:test';
import { smoke } from './luma-luna-provider.mjs';

const model = 'gpt-6-luna';
const choice = { finish_reason: 'stop', message: { content: 'LUMA_QA_OK' } };

test('synthetic: fixed endpoint and exact model; one bounded request; no redirect', async () => {
  let calls = 0;
  const result = await smoke({ key: 'fake-key', transport: async (url, options) => {
    ++calls;
    assert.equal(url, 'https://9router.halotec.my.id/v1/chat/completions');
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.headers.Authorization, 'Bearer fake-key');
    const body = JSON.parse(options.body);
    assert.equal(body.model, model);
    assert.equal(body.stream, false);
    assert.equal(body.messages.length, 1);
    assert.match(body.messages[0].content, /synthetic/i);
    assert.ok(Number.isInteger(body.max_tokens) && body.max_tokens > 0 && body.max_tokens <= 32);
    return Response.json({ model, choices: [choice] });
  } });
  assert.equal(result, 'pass');
  assert.equal(calls, 1);
});

test('synthetic: invalid or absent key does not reach transport', async () => {
  let calls = 0;
  for (const key of [undefined, '', ' a', 'a\nb']) {
    assert.equal(await smoke({ key, transport: async () => { ++calls; } }), 'missing_or_invalid_key');
  }
  assert.equal(calls, 0);
});

test('synthetic: provider failures do not retry or reveal response details', async () => {
  for (const [createResponse, expected] of [
    [() => Response.json({ error: 'sensitive-provider-details' }, { status: 401 }), 'http_failure'],
    [() => Response.json({ error: 'sensitive-provider-details' }), 'invalid_provider_response'],
    [() => Response.json({ model: 'luna', choices: [choice] }), 'model_mismatch'],
    [() => Response.json({ choices: [choice] }), 'model_mismatch'],
    [() => Response.json({ model, choices: [{ ...choice, finish_reason: 'length' }] }), 'incomplete_response'],
    [() => Response.json({ model, choices: [{ ...choice, message: { content: 'sensitive-provider-details' } }] }), 'unexpected_reply'],
    [() => Response.json({ model, ignored: 'x'.repeat(20_000), choices: [choice] }), 'invalid_provider_response'],
    [() => new Response('not-json'), 'invalid_provider_response'],
    [() => { throw new Error('sensitive-transport-details'); }, 'transport_or_response_failure'],
  ]) {
    let calls = 0;
    assert.equal(await smoke({ key: 'fake-key', transport: async () => { ++calls; return createResponse(); } }), expected);
    assert.equal(calls, 1);
  }
});
