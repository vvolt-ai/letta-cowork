import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchNativeGit } from '../dist-electron/services/letta-runtime/native-git-retry.js';

const root = 'https://fixture.invalid/letta/runtime/v1/git/agent-fixture/repositories/example.git';
const discovery = '/info/refs?service=git-upload-pack';
const upload = '/git-upload-pack';
const limited = (value = '0') => new Response('limited', { status: 429, headers: { 'Retry-After': value } });

test('retries shared clone discovery and pack negotiation once without consuming the successful response', async () => {
  for (const [method, path] of [['GET', discovery], ['POST', upload]]) {
    const first = limited();
    const next = new Response('fixture pack');
    let calls = 0;
    const response = await fetchNativeGit(new URL(root + path), method, new AbortController().signal,
      async () => ++calls === 1 ? first : next);
    assert.equal(calls, 2);
    assert.equal(first.bodyUsed, true);
    assert.equal(response, next);
    assert.equal(await response.text(), 'fixture pack');
  }
});

test('leaves persistent throttling and its headers intact after one retry', async () => {
  const last = limited('30');
  let calls = 0;
  const response = await fetchNativeGit(new URL(root + upload), 'POST', new AbortController().signal,
    async () => ++calls === 1 ? limited() : last);
  assert.equal(calls, 2);
  assert.equal(response, last);
  assert.equal(response.headers.get('retry-after'), '30');
});

test('never retries pushes, ambiguous discovery, auth failures, or longer/invalid Retry-After values', async () => {
  for (const [method, path, first] of [
    ['POST', '/git-receive-pack', limited()],
    ['GET', '/info/refs?service=git-receive-pack', limited()],
    ['GET', discovery + '&service=git-receive-pack', limited()],
    ['POST', upload, limited('3')],
    ['POST', upload, limited('-1')],
    ['POST', upload, limited(new Date(0).toUTCString().replace('1970', '2099'))],
    ['POST', upload, new Response('denied', { status: 401 })],
    ['POST', upload, new Response('denied', { status: 403 })],
  ]) {
    let calls = 0;
    const response = await fetchNativeGit(new URL(root + path), method, new AbortController().signal,
      async () => { calls++; return first; });
    assert.equal(calls, 1, path);
    assert.equal(response, first, path);
    assert.equal(first.bodyUsed, false, path);
  }
});

test('cancellation during backoff prevents a second request', async () => {
  const controller = new AbortController();
  let calls = 0;
  const result = fetchNativeGit(new URL(root + upload), 'POST', controller.signal, async () => {
    calls++;
    return limited('2');
  });
  setImmediate(() => controller.abort());
  await assert.rejects(result, { name: 'AbortError' });
  assert.equal(calls, 1);
});
