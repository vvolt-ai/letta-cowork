import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import MarkdownRenderer from '../src/ui/render/markdownRenderer';

test('only valid web links get a separate copy control in assistant Markdown', () => {
  const text = '[Release](https://example.test/release?q=one&sort=asc#notes) [Section](#heading) [Mail](mailto:help@example.test) [Blocked](javascript:void%280%29)';
  const html = renderToStaticMarkup(<MarkdownRenderer text={text} copyLinks />);

  expect(html.match(/aria-label="Copy link address"/g)).toHaveLength(1);
  expect(html).toMatch(/href="https:\/\/example\.test\/release\?q=one&amp;sort=asc#notes"[^>]*>Release<\/a><span[^>]*><button/);
  expect(html).not.toContain('href="javascript:');
  expect(renderToStaticMarkup(<MarkdownRenderer text={text} />)).not.toContain('Copy link address');
  const restricted = renderToStaticMarkup(<MarkdownRenderer text={text} restricted copyLinks />);
  expect(restricted.match(/aria-label="Copy link address"/g)).toHaveLength(1);
  expect(restricted).not.toContain('href="mailto:');
  expect(restricted).not.toContain('href="#heading"');
});
