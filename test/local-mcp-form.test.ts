import { expect, test } from 'bun:test';
import { parseLocalMcpImport } from '../src/ui/features/settings/components/McpSettings/localMcpForm';

test('imports Desktop Commander as a disabled local command without executing it', () => {
  const value = parseLocalMcpImport(JSON.stringify({ mcpServers: {
    'desktop-commander': { command: 'npx', args: ['-y', '@wonderwhy-er/desktop-commander@latest'] },
  } }));
  expect(value).toEqual({ name: 'desktop-commander', command: 'npx', args: ['-y', '@wonderwhy-er/desktop-commander@latest'], enabled: false });
});

test('rejects remote, ambiguous, and environment-bearing imports', () => {
  for (const entries of [{ a: { url: 'https://example.invalid' } }, { a: { command: 'a' }, b: { command: 'b' } },
    { a: { command: 'a', env: { FIXTURE_TOKEN: 'unused' } } }, { a: { command: 'a', args: [false] } }]) {
    expect(() => parseLocalMcpImport(JSON.stringify({ mcpServers: entries }))).toThrow();
  }
});
