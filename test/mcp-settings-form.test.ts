import { expect, test } from 'bun:test';
import {
  buildMcpPayload,
  createMcpDraft,
  parsePastedMcpConfig,
} from '../src/ui/features/settings/components/McpSettings/mcpForm';
import type { McpServer } from '../src/ui/features/settings/components/McpSettings/types';

const server = {
  id: 'fixture',
  name: 'Sales',
  slug: 'sales',
  description: 'Search sales',
  transport: 'http',
  url: 'https://example.invalid/mcp',
  ownerUserId: 'fixture-user',
  authMode: 'static',
  authHeaderName: 'Authorization',
  hasAuth: true,
  customHeaders: { Authorization: 'MASKED_MUST_NOT_RESUBMIT' },
  enabled: false,
} as McpServer;
const valid = () => ({ ...createMcpDraft(), name: 'Sales', url: 'https://example.invalid/mcp' });

test('new defaults match web; edits retain private/shared ownership, description, auth mode and enabled state', () => {
  expect(createMcpDraft()).toMatchObject({
    transport: 'http',
    authMode: 'none',
    enabled: true,
    shareOrgWide: true,
  });
  expect(createMcpDraft(server)).toMatchObject({
    description: 'Search sales',
    authMode: 'static',
    shareOrgWide: false,
    enabled: false,
  });
  expect(createMcpDraft({ ...server, ownerUserId: null }).shareOrgWide).toBe(true);
});
test('blank edit secrets preserve encrypted maps/tokens and never hydrate masked responses', () => {
  const draft = createMcpDraft(server),
    result = buildMcpPayload(draft);
  expect(result.errors).toEqual([]);
  expect(result.payload?.auth).toEqual({ authHeaderName: 'Authorization' });
  expect(JSON.stringify(draft)).not.toContain('MASKED_MUST_NOT_RESUBMIT');
  expect(JSON.stringify(result.payload)).not.toContain('MASKED_MUST_NOT_RESUBMIT');
});
test('explicit empty maps clear only the selected map; new secret values are not trimmed', () => {
  const result = buildMcpPayload({
    ...createMcpDraft(server),
    customHeaders: '{}',
    authToken: ' fixture token ',
  });
  expect(result.payload?.auth).toEqual({
    authHeaderName: 'Authorization',
    customHeaders: {},
    authToken: ' fixture token ',
  });
  expect(result.payload?.auth).not.toHaveProperty('env');
});
test('explicit parsing separates auth/header/env and later manual fields win over pasted text', () => {
  const pastedConfig = JSON.stringify({
    mcpServers: {
      sales: {
        url: 'https://example.invalid/mcp',
        headers: { 'x-api-key': 'fixture-key', 'X-Workspace': 'fixture' },
        env: { FIXTURE_KEY: 'fixture-env' },
      },
    },
  });
  const draft = { ...valid(), ...parsePastedMcpConfig(pastedConfig), pastedConfig };
  expect(draft.authMode).toBe('static');
  expect(draft.authHeaderName).toBe('x-api-key');
  expect(
    buildMcpPayload({ ...draft, name: 'Manual', url: 'https://changed.invalid/mcp' }).payload,
  ).toMatchObject({
    name: 'Manual',
    url: 'https://changed.invalid/mcp',
    auth: { customHeaders: { 'X-Workspace': 'fixture' }, env: { FIXTURE_KEY: 'fixture-env' } },
  });
});
test('parsing URL-only configs does not erase existing auth or omitted secret maps', () => {
  const draft = {
    ...createMcpDraft(server),
    ...parsePastedMcpConfig('{"url":"https://changed.invalid/mcp"}'),
  };
  expect(draft.authMode).toBe('static');
  expect(draft.customHeaders).toBe('');
  expect(draft.env).toBe('');
  expect(buildMcpPayload(draft).payload?.auth).toEqual({ authHeaderName: 'Authorization' });
});
for (const text of [
  'null',
  '[]',
  '{"command":"npx","url":"https://example.invalid"}',
  '{"mcpServers":{}}',
  '{"mcpServers":{"a":{"url":"https://a.invalid"},"b":{"url":"https://b.invalid"}}}',
  '{"url":"https://example.invalid","headers":{"X-Test":123}}',
]) {
  test(`invalid/ambiguous import is rejected: ${text}`, () => {
    expect(() => parsePastedMcpConfig(text)).toThrow();
  });
}
test('OAuth payload includes distinct mode, de-duplicated scopes and optional registration credentials', () => {
  const result = buildMcpPayload({
    ...valid(),
    authMode: 'oauth',
    oauthScopes: 'openid profile openid',
    oauthClientId: ' fixture-client ',
    oauthClientSecret: 'fixture-secret',
  });
  expect(result.payload).toMatchObject({
    authMode: 'oauth',
    oauthScopes: ['openid', 'profile'],
    auth: { oauthClientId: 'fixture-client', oauthClientSecret: 'fixture-secret' },
  });
  expect(buildMcpPayload({ ...valid(), authMode: 'oauth', transport: 'sse' }).errors).toContain(
    'OAuth/OpenID MCP connections require HTTP transport.',
  );
});
for (const patch of [
  { url: 'file:///tmp/fixture' },
  { name: '' },
  { name: 'a'.repeat(121) },
  { description: 'x'.repeat(1001) },
  { authHeaderName: 'Bad Header' },
  { authToken: 'x'.repeat(4097) },
  { customHeaders: '[]' },
  { env: '{"lowercase":"value"}' },
  { env: '{"FIXTURE":3}' },
  { oauthScopes: Array.from({ length: 31 }, (_, i) => 's' + i).join(' ') },
]) {
  test('invalid fields do not produce a save payload: ' + Object.keys(patch)[0], () => {
    const result = buildMcpPayload({ ...valid(), ...patch });
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.payload).toBeUndefined();
  });
}
