import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sessionErrorDetails,
  sessionErrorLabel,
} from '../dist-electron/libs/runner/session-error-display.js';

for (const code of [
  'SDK_SESSION_INITIALIZATION_TIMEOUT',
  'SDK_NATIVE_STARTUP_TIMEOUT',
  'SDK_CONVERSATION_LOOKUP_TIMEOUT',
  'ECONNRESET',
]) {
  test('specific failure remains visible: ' + code, () => {
    assert.equal(sessionErrorDetails(new Error(code)), 'Error: ' + code);
    assert.equal(sessionErrorLabel('Error: ' + code), code);
  });
}
test('provider status and reason survive without copying the whole response body', () => {
  const result = sessionErrorDetails(
    'HTTP 429: ' +
      JSON.stringify({
        error: { code: 'rate_limit_exceeded', message: 'Rate limit exceeded' },
        headers: { authorization: 'PRIVATE_HEADER' },
        request: { prompt: 'PRIVATE_PROMPT' },
      }),
  );
  assert.match(result, /HTTP 429/);
  assert.match(result, /Rate limit exceeded/);
  assert.doesNotMatch(result, /PRIVATE_|headers|prompt/);
});
test('credential-like data and URL query/path secrets are redacted', () => {
  const values = [
    'Bearer PRIVATE_BEARER',
    'api_key=PRIVATE_KEY',
    'password="PRIVATE_PASSWORD"',
    'refresh_token=PRIVATE_REFRESH',
    'https://fixture.invalid/PRIVATE_PATH?token=PRIVATE_URL',
    'Cookie: session=PRIVATE_COOKIE; other=PRIVATE_OTHER',
    'sk-fictional_private_token',
    'eyJfixture.eyJfixture.signature',
  ];
  for (const value of values) {
    const result = sessionErrorDetails('SDK_NATIVE_STARTUP_TIMEOUT ' + value);
    assert.match(result, /SDK_NATIVE_STARTUP_TIMEOUT/);
    assert.doesNotMatch(result, /PRIVATE_|fictional_private|eyJfixture/);
  }
});
test('bounded diagnostics omit stack traces, escapes, HTML and unsupported raw bodies', () => {
  assert.equal(
    sessionErrorDetails('SDK_NATIVE_STARTUP_TIMEOUT\n    at PRIVATE_STACK'),
    'SDK_NATIVE_STARTUP_TIMEOUT',
  );
  assert.equal(sessionErrorDetails('\u001b[31mECONNRESET\u001b[0m'), 'ECONNRESET');
  assert.doesNotMatch(sessionErrorDetails('HTTP 502 <html>PRIVATE_BODY</html>'), /PRIVATE_BODY/);
  assert.doesNotMatch(sessionErrorDetails('HTTP 500 { PRIVATE_BODY'), /PRIVATE_BODY/);
  assert.equal(sessionErrorDetails('x'.repeat(20000)).length, 4000);
  assert.equal(sessionErrorDetails(undefined), undefined);
  assert.equal(sessionErrorLabel(), 'Request failed');
});
test('unsafe quoted model identifiers do not reach diagnostics', () => {
  assert.doesNotMatch(
    sessionErrorDetails('Invalid model "PRIVATE_MODEL?token=PRIVATE_TOKEN"'),
    /PRIVATE_/,
  );
  assert.equal(
    sessionErrorDetails('Invalid model "openai/fixture-model"'),
    'Invalid model "openai/fixture-model"',
  );
});
