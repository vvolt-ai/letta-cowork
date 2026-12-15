import { expect, test } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { dashboardUrl, DashboardRequestGate } from '../src/ui/features/dashboard/dashboard-state';
import { PersonalDashboardPanel } from '../src/ui/features/dashboard/PersonalDashboardPanel';
import MarkdownRenderer from '../src/ui/render/markdownRenderer';

test('configuration-only dashboard has no execution controls', () => {
  const html = renderToStaticMarkup(
    <PersonalDashboardPanel identityScope='fixture:configuration-only' dashboardId={null} onAskAgent={() => { throw Error('must not execute'); }} />,
  );
  expect(html).toContain('Save settings');
  expect(html).toContain('Configuration is stored only');
  expect(html).not.toContain('Refresh now');
  expect(html).not.toContain('Ask agent');
  expect(html).not.toContain('Enable background refresh');
});

test('dashboard links accept only explicit safe HTTP(S) without credentials', () => {
  expect(dashboardUrl('https://example.test/record?id=one')).toBe(
    'https://example.test/record?id=one',
  );
  for (const url of [
    'javascript:alert(1)',
    'data:text/html,test',
    'file:///etc/passwd',
    'electron://bridge',
    'vera://approve/payment',
    '//example.test',
    '/workspace/admin',
    'https://user:password@example.test/',
    'https:\n//example.test',
  ])
    expect(dashboardUrl(url)).toBe('');
});

test('superseded reads and late callbacks after unmount are ignored', () => {
  const gate = new DashboardRequestGate();
  const first = gate.next(),
    second = gate.next();
  expect(gate.current(first)).toBe(false);
  expect(gate.current(second)).toBe(true);
  gate.invalidate();
  expect(gate.current(second)).toBe(false);
});

test('dashboard Markdown blocks HTML, tracking images, unsafe links and interactive approvals', () => {
  const html = renderToStaticMarkup(
    <MarkdownRenderer
      restricted
      text={
        '# Priorities\n\n<script>window.secret=true</script>\n\n![tracker](https://tracking.test/pixel)\n\n[run](javascript:alert%281%29)\n\n[record](https://example.test/record)\n\n- [ ] Pending action\n\n| Work | Status |\n| --- | --- |\n| Invoice | Draft |\n\n```js\nalert("example only")\n```'
      }
    />,
  );
  expect(html).not.toContain('<script');
  expect(html).not.toContain('<img');
  expect(html).not.toContain('tracking.test');
  expect(html).not.toContain('href="javascript:');
  expect(html).toContain('href="https://example.test/record"');
  expect(html).toContain('<table');
  expect(html).toContain('<code');
  expect(html).toContain('disabled');
  expect(html).toContain('Image omitted');
});

test('regular chat Markdown retains its existing image behavior', () => {
  const html = renderToStaticMarkup(
    <MarkdownRenderer text={'![Existing chat image](https://example.test/image.png)'} />,
  );
  expect(html).toContain('<img');
});
