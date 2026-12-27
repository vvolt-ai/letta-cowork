import assert from 'node:assert/strict';
import test from 'node:test';

import { buildSessionCapabilitiesReminder } from '../dist-electron/libs/runner/session-capabilities.js';

const desktop = ['DesktopListTools', 'DesktopCallTool'];
const vera = ['VeraMcpListTools', 'VeraMcpCallTool'];
const local = (overrides = {}) => buildSessionCapabilitiesReminder({
  target: 'local', approvalMode: 'standard', exposedTools: new Set(),
  nativeAuto: false, planMode: false, sharedTab: false, ...overrides,
});

test('describes actual Cowork routes with conditional native delegation and no implicit access', () => {
  const reminder = local({ nativeAuto: true, approvalMode: 'unrestricted', exposedTools: new Set([...desktop, ...vera]) });
  assert.match(reminder, /Execution target: This computer\.\nApproval mode: Full access\./);
  assert.match(reminder, /If Agent is exposed this turn/);
  assert.match(reminder, /DesktopListTools.*includeSchemas: true.*DesktopCallTool/);
  assert.match(reminder, /VeraMcpListTools.*VeraMcpCallTool.*authorized configured connector.*draft only/);
  assert.match(reminder, /Discovery does not grant access or bypass approvals/);
  assert.doesNotMatch(reminder, /ChatBrowser|shared one Cowork tab/);
});

test('omits missing or half-exposed discovery pairs and reports read-only overlay', () => {
  const reminder = local({ approvalMode: 'strict', planMode: true, exposedTools: new Set(['DesktopListTools', 'VeraMcpCallTool']) });
  assert.match(reminder, /Approval mode: Strict approvals\.\nPlan mode: Read-only/);
  assert.match(reminder, /This turn has no Agent grant/);
  assert.doesNotMatch(reminder, /DesktopListTools|VeraMcpCallTool|ChatBrowser/);
});

test('reports shared-tab guidance only for a current scoped grant', () => {
  const reminder = local({ sharedTab: true, exposedTools: new Set(['ChatBrowserInspect']) });
  assert.match(reminder, /ChatBrowser tools for that tab only/);
  assert.match(reminder, /Never use the tab to send email or operate ERP/);
  assert.doesNotMatch(reminder, /DesktopListTools|VeraMcpListTools/);
});
