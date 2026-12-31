import assert from 'node:assert/strict';
import test from 'node:test';
import {
  desktopCapabilityHints,
  withoutDesktopCapabilityHints,
} from '../dist-electron/libs/runner/sdk/desktop-capabilities.js';
import { getClientToolsForWire } from '../dist-electron/services/client-tools/index.js';

test('desktop hints describe supported tasks without listing tools or implying access', () => {
  const names = [
    'CodeSearch',
    'AskUserQuestion',
    'TestFindRelated',
    'vera_get_email',
    'PRIVATE_UNKNOWN_TOOL',
  ];
  const hints = desktopCapabilityHints(new Set(names));
  assert.match(hints, /Inspect projects and code/);
  assert.match(hints, /Ask for input/);
  assert.match(hints, /Find tests/);
  assert.match(hints, /summary, not a full inventory.*nextOffset.*Approvals still apply/);
  assert.doesNotMatch(
    hints,
    /CodeSearch|AskUserQuestion|TestFindRelated|Run tests|Edit code|Set reminders|PRIVATE_|vera_get_email/,
  );
  assert.equal(desktopCapabilityHints(new Set(names.reverse())), hints);
  assert.equal(desktopCapabilityHints(new Set(['codesearch', 'Bash'])), '');
  assert.equal(withoutDesktopCapabilityHints('Base description' + hints), 'Base description');
});

test('the normal catalog fits the cap and Local MCP hints require both gateways', () => {
  const names = new Set(getClientToolsForWire({ nativeAuto: true }).map(({ name }) => name));
  const ordinary = desktopCapabilityHints(names);
  assert.match(ordinary, /Inspect projects and code/);
  assert.doesNotMatch(ordinary, /shared browser tab|local MCP servers/);
  names.add('LocalMcpListTools');
  assert.equal(desktopCapabilityHints(names), ordinary);
  names.add('LocalMcpCallTool');
  const localMcp = desktopCapabilityHints(names);
  assert.match(localMcp, /Discover and use enabled local MCP servers/);
  assert.doesNotMatch(localMcp, /LocalMcpListTools|LocalMcpCallTool/);
  assert.ok(localMcp.length <= 800);
  const sharedNames = new Set(
    getClientToolsForWire({ nativeAuto: true, chatBrowser: true }).map(({ name }) => name),
  );
  const shared = desktopCapabilityHints(sharedNames);
  assert.match(shared, /Inspect a shared browser tab/);
  assert.doesNotMatch(shared, /Use the desktop browser|ChatBrowserInspect|BrowserSnapshot/);
});
