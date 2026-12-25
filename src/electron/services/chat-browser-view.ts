import type { WebContents } from 'electron';

const WORLD = 1019;
const SELECTOR = 'a[href],button,input:not([type=hidden]),textarea,select,[role=button],[role=link]';

// Fixed programs in an isolated world; the model only supplies structured target
// IDs and text. No page code, Electron APIs, or debugger endpoint is exposed.
const describe = (node: HTMLElement) => ({
  label: (node.getAttribute('aria-label') || node.innerText || node.getAttribute('placeholder') || node.getAttribute('title') || node.getAttribute('name') || node.tagName).trim().replace(/\s+/g, ' ').slice(0, 140),
  tag: node.tagName.toLowerCase(), type: node.getAttribute('type')?.toLowerCase() ?? '', href: node.getAttribute('href') ?? '',
  name: [node.getAttribute('name'), node.getAttribute('autocomplete'), node.getAttribute('id')].join(' '),
  placement: node.closest('form') ? '' :
    node.matches('.drawerBackdrop[role="dialog"][aria-modal="true"][aria-label="Run history"] > .runsDrawer > .modalHeader > .buttonRow > button.iconButton[aria-label="Close run history"]') ? 'vera-run-history-close' :
    node.closest('[role=dialog],dialog') ? '' :
    node.matches('#primary-sidebar-navigation button') && node.querySelector('.sideNavLabel') ? 'vera-sidebar' :
    node.matches('button.sidebarToggle[aria-controls="primary-sidebar-navigation"][aria-expanded]') ? 'vera-sidebar-toggle' :
    node.matches('.schedulesPanel .pageTabs.compactTabs[aria-label="Schedule type"] > button') ? 'vera-schedule-tab' : '',
});

function browserProgram(op: string, arg: { index?: number; text?: string; direction?: string; expected?: string; url?: string }, selector: string, describeNode: typeof describe) {
  const state = window as Window & { coworkNodes?: HTMLElement[] };
  const visible = (node: Element) => node.getClientRects().length > 0 && getComputedStyle(node).visibility === 'visible';
  const secret = Array.from(document.querySelectorAll('input[type=password],input[autocomplete=one-time-code]')).some(visible);
  if (arg.url && location.href !== arg.url) throw Error('Page changed. Inspect again.');
  if (secret) throw Error('Finish sign-in or verification yourself before using the agent.');
  if (op === 'check') return;
  if (op === 'inspect') {
    state.coworkNodes = Array.from(document.querySelectorAll<HTMLElement>(selector)).slice(0, 130).filter(visible).slice(0, 65);
    return { text: document.body?.innerText.slice(0, 8500) ?? '', targets: state.coworkNodes.map(describeNode) };
  }
  if (op === 'scroll') { window.scrollBy(0, arg.direction === 'up' ? -480 : 480); return; }
  const node = state.coworkNodes?.[(arg.index ?? 0) - 1];
  if (!node?.isConnected || !visible(node) || JSON.stringify(describeNode(node)) !== arg.expected) throw Error('The approved target changed. Inspect again.');
  state.coworkNodes = undefined;
  if (op === 'click') {
    node.scrollIntoView({ block: 'center', inline: 'nearest' });
    const box = node.getBoundingClientRect();
    const x = Math.round(Math.max(0, box.left) + (Math.min(innerWidth, box.right) - Math.max(0, box.left)) / 2);
    const y = Math.round(Math.max(0, box.top) + (Math.min(innerHeight, box.bottom) - Math.max(0, box.top)) / 2);
    const hit = document.elementFromPoint(x, y);
    if (!hit || (hit !== node && !node.contains(hit))) throw Error('The approved target is covered. Inspect again.');
    if (node.matches(':disabled,input[type=file]')) throw Error('This control requires manual interaction.');
    node.click();
    return;
  }
  if (op === 'fill' && (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement)) {
    const prototype = node instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    node.focus();
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(node, arg.text);
    node.dispatchEvent(new Event('input', { bubbles: true }));
  } else if (op === 'select' && node instanceof HTMLSelectElement) {
    const options = Array.from(node.options).filter(option => !option.disabled && option.label === arg.text);
    if (options.length !== 1) throw Error('That option label is missing or ambiguous.');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(node, options[0].value);
    node.dispatchEvent(new Event('input', { bubbles: true }));
    node.dispatchEvent(new Event('change', { bubbles: true }));
  } else throw Error('Unexpected browser target.');
}

export type EmbeddedBrowserTarget = ReturnType<typeof describe>;
export type EmbeddedBrowserDocument = { text: string; targets: EmbeddedBrowserTarget[] };

export async function runEmbeddedBrowserProgram(contents: WebContents, op: string, arg: Parameters<typeof browserProgram>[1]): Promise<unknown> {
  const code = `(${browserProgram.toString()})(${JSON.stringify(op)},${JSON.stringify(arg)},${JSON.stringify(SELECTOR)},(${describe.toString()}))`;
  return contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]);
}
