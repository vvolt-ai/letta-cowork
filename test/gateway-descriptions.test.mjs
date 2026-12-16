import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { getClientToolsForWire } from '../dist-electron/services/client-tools/index.js';
import { DesktopToolCatalog } from '../dist-electron/libs/runner/sdk/tool-catalog.js';
const strip = (value) =>
  Array.isArray(value)
    ? value.map(strip)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .filter(([key]) => key !== 'description')
            .map(([key, v]) => [key, strip(v)]),
        )
      : value;
test('short gateway descriptions preserve the exact pre-change schema structure', () => {
  const tools = new DesktopToolCatalog(getClientToolsForWire()).bootstrap();
  assert.equal(tools.length, 4);
  assert.equal(
    createHash('sha256')
      .update(JSON.stringify(strip(tools)))
      .digest('hex'),
    '65a1517b5c2d08e352495da3c9f325927e637ac09fc13b67cdf1b5b608a7ab6d',
  );
  // Keep the full gateway below 2 KiB, including the current safety wording.
  // The exact schema fingerprint and per-description limits remain pinned.
  assert.ok(Buffer.byteLength(JSON.stringify(tools)) < 2 * 1024);
  for (const tool of tools) {
    assert.ok(tool.description.length <= 180);
    assert.ok(tool.description.length > 40);
  }
});
test('compact descriptions retain routing, paging and approval/uncertain-write essentials', () => {
  const tools = new Map(
    new DesktopToolCatalog(getClientToolsForWire()).bootstrap().map((tool) => [tool.name, tool]),
  );
  assert.match(tools.get('VeraMcpListTools').description, /exact returned slugs\/names\/schemas/);
  assert.match(tools.get('VeraMcpListTools').description, /nextOffset/);
  assert.match(tools.get('VeraMcpListTools').description, /no access/);
  assert.match(tools.get('VeraMcpCallTool').description, /ACLs\/confirmations/);
  assert.match(tools.get('VeraMcpCallTool').description, /identity fallback/);
  assert.match(tools.get('DesktopListTools').description, /schemaUnavailable/);
  assert.match(tools.get('DesktopListTools').description, /Not approval/);
  for (const name of ['DesktopCallTool', 'VeraMcpCallTool'])
    assert.match(tools.get(name).description, /uncertain-write retry/);
});
