import type { ScheduleForm, WebhookDelivery, ScheduledTask } from './types';

export type JevQuestion =
  | { type: 'choice'; instructions: string; criteria: Record<string, string>; }
  | { type: 'noul'; instructions: string; }
  | { type: 'score'; instructions: string; criteria: string[]; };
export type JevRunRoute = { action: 'run'; prompt: string; agentId: string; conversationId: string | null; lettaConnectionId?: string };
export type JevRoute = JevRunRoute | { action: 'skip' | 'review_required' };
export type JevDecisionContextSource={kind:'saved_user_background'}|{connectorId:string;path:string;sourceId:string};
export type JevConfig = {
  decisionContext?:JevDecisionContextSource;
  schemaVersion: 1 | 2;
  model: string;
  stateMapping: Record<string, string>;
  questions: Record<string, JevQuestion>;
  routeQuestion: string;
  policy: { minimumRouteConfidence: number; reviewQuestion?: string; reviewAtOrAbove?: number; unknownOrMissingAnswer: 'review_required'; };
  routes: Record<string, { action: 'run'; prompt: string; agentId?: string; conversationId?: string | null; lettaConnectionId?: string } | { action: 'skip' | 'review_required' }>;
};
export type JevStatus = { configured: boolean; enabled: boolean; allowed: boolean; verified: false; };
export const JEV_STARTER: JevConfig = {
  schemaVersion: 1, model: 'jev-1.13.0',
  stateMapping: { 'email.subject': 'body.email.subject', 'email.body': 'body.email.body' },
  routeQuestion: 'route',
  questions: {
    route: { type: 'choice', instructions: 'Choose the processing branch for this synthetic email.', criteria: { followup: 'Requires contextual review', skip: 'No review needed under the approved criteria' } },
    needs_human: { type: 'noul', instructions: 'Does this require human review before automated handling?' },
  },
  policy: { minimumRouteConfidence: 0.8, reviewQuestion: 'needs_human', reviewAtOrAbove: 0.7, unknownOrMissingAnswer: 'review_required' },
  routes: { followup: { action: 'run', prompt: 'Review the exact supplied email using authorized evidence. Do not send email.' }, skip: { action: 'skip' } },
};
export const JEV_SAMPLE = JSON.stringify({ body: { email: { subject: 'Synthetic inquiry', body: 'Synthetic planning fixture, not customer data.' } }, query: {} }, null, 2);
const forbidden = new Set(['__proto__', 'constructor', 'prototype']);
const own = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);
function check(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
function safeKey(key: string) { return key.length > 0 && key.length <= 128 && !forbidden.has(key); }
function record(value: unknown): Record<string, any> {
  check(value && typeof value === 'object' && !Array.isArray(value), 'Expected a JSON object.');
  return value as Record<string, any>;
}
function keys(value: Record<string, unknown>, allowed: string[]) { check(Object.keys(value).every(key => allowed.includes(key)), `Only these fields are supported: ${allowed.join(', ')}.`); }
function text(value: unknown, max: number): asserts value is string { check(typeof value === 'string' && !!value.trim() && value.length <= max, `Expected nonempty text (maximum ${max} characters).`); }
function number(value: unknown, max: number) { check(typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max, `Expected a number from 0 to ${max}.`); }

/** JSON-only parser: rejects duplicate/prototype keys, unsafe integers and oversized structure. */
export function parseStrictJson(input: string, maxBytes = 128 * 1024): unknown {
  check(new TextEncoder().encode(input).length <= maxBytes, `JSON exceeds ${maxBytes} bytes.`);
  let at = 0, nodes = 0;
  const whitespace = () => { while (/\s/.test(input[at] || '') && at < input.length) at++; };
  const string = (): string => {
    const start = at++;
    while (at < input.length) {
      if (input[at] === '\\') { at += 2; continue; }
      if (input[at++] === '"') return JSON.parse(input.slice(start, at));
    }
    throw new Error('Unterminated JSON string.');
  };
  const value = (depth: number): unknown => {
    check(++nodes <= 8192 && depth <= 16, 'JSON structure is too large or deep.');
    whitespace();
    if (input[at] === '"') return string();
    if (input[at] === '{' || input[at] === '[') {
      const object = input[at++] === '{';
      const end = object ? '}' : ']';
      const result: any = object ? Object.create(null) : [];
      whitespace();
      if (input[at] === end) { at++; return result; }
      while (at < input.length) {
        if (object) {
          check(input[at] === '"', 'Expected a JSON field name.');
          const key = string();
          check(safeKey(key) && !own(result, key), 'Duplicate, unsafe or oversized JSON field name.');
          whitespace(); check(input[at++] === ':', 'Expected colon.');
          result[key] = value(depth + 1);
        } else { check(result.length < 4096, 'Array is too large.'); result.push(value(depth + 1)); }
        whitespace();
        if (input[at] === end) { at++; return result; }
        check(input[at++] === ',', 'Expected comma.'); whitespace();
      }
      throw new Error('Unterminated JSON structure.');
    }
    const match = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(input.slice(at));
    check(match, 'Invalid JSON value.'); at += match[0].length;
    const parsed = JSON.parse(match[0]);
    if (typeof parsed === 'number') check(Number.isFinite(parsed) && (!Number.isInteger(parsed) || Number.isSafeInteger(parsed)), 'Unsafe numeric value; keep opaque IDs as strings.');
    return parsed;
  };
  const result = value(0); whitespace(); check(at === input.length, 'Unexpected trailing JSON content.');
  return result;
}
function path(value: unknown, source = false): string[] {
  text(value, 512);
  const parts = value.split('.');
  check(parts.length <= 12 && parts.every(part => safeKey(part) && /^[A-Za-z0-9_-]+$/.test(part)), 'Use safe dotted field paths (maximum 12 segments).');
  check(!source || ['body', 'query'].includes(parts[0]), 'Mapping sources must be body/query or start with body. or query.');
  return parts;
}
export function parseJevConfig(input: string): JevConfig {
  const c = record(parseStrictJson(input));
  keys(c, ['schemaVersion', 'model', 'stateMapping', 'questions', 'routeQuestion', 'policy', 'routes','decisionContext']);
  if(c.decisionContext!==undefined){const d=record(c.decisionContext);if(d.kind==='saved_user_background'){keys(d,['kind']);}else{keys(d,['connectorId','path','sourceId']);text(d.connectorId,36);check(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(d.connectorId),'Select an authorized docs connector.');text(d.path,512);check(d.path.endsWith('.md')&&d.path.split('/').every((part:string)=>/^[A-Za-z0-9_.-]+$/.test(part))&&!d.path.startsWith('/')&&!d.path.split('/').some((p:string)=>!p||p==='.'||p==='..'),'Use a relative Markdown path without traversal.');text(d.sourceId,128);check(/^[A-Za-z0-9_.-]+$/.test(d.sourceId),'Verify the docs corpus/source ID.');}check(!Object.keys(record(c.stateMapping)).some(t=>t==='decisionContext'||t.startsWith('decisionContext.')),'decisionContext is reserved for the verified server-fetched background.');}
  check(c.schemaVersion === 1 || c.schemaVersion === 2, 'schemaVersion must be 1 or 2.');
  const model = c.model === undefined ? 'jev-1.13.0' : c.model;
  text(model, 64); check(/^jev-\d+\.\d+\.\d+$/.test(model), 'Pin a model version such as jev-1.13.0.');
  const mapping = record(c.stateMapping), targets = Object.keys(mapping);
  check(targets.length >= 1 && targets.length <= 64, 'Use 1–64 state mappings.');
  for (const target of targets) {
    path(target); path(mapping[target], true);
    check(!targets.some(other => other !== target && other.startsWith(`${target}.`)), 'Mapping targets must not overlap.');
  }
  const questions = record(c.questions);
  check(Object.keys(questions).length >= 1 && Object.keys(questions).length <= 8, 'Use 1–8 questions.');
  for (const entry of Object.values(questions)) {
    const q = record(entry); text(q.instructions, 4096);
    keys(q, q.type === 'noul' ? ['type', 'instructions'] : ['type', 'instructions', 'criteria']);
    if (q.type === 'choice') {
      const criteria = record(q.criteria);
      check(Object.keys(criteria).length >= 2 && Object.keys(criteria).length <= 32, 'Choice questions need 2–32 options.');
      Object.values(criteria).forEach(description => text(description, 2048));
    } else if (q.type === 'score') {
      check(Array.isArray(q.criteria) && q.criteria.length >= 2 && q.criteria.length <= 10, 'Score questions need 2–10 ordered levels.');
      q.criteria.forEach((description: unknown) => text(description, 2048));
    } else check(q.type === 'noul', 'Question type must be choice, noul or score.');
  }
  text(c.routeQuestion, 128);
  check(own(questions, c.routeQuestion) && questions[c.routeQuestion].type === 'choice', 'routeQuestion must name a choice question.');
  const policy = record(c.policy);
  keys(policy, ['minimumRouteConfidence', 'reviewQuestion', 'reviewAtOrAbove', 'unknownOrMissingAnswer']);
  number(policy.minimumRouteConfidence, 1);
  check(policy.unknownOrMissingAnswer === 'review_required', 'Unknown/missing answers must require review.');
  if (policy.reviewQuestion !== undefined) {
    text(policy.reviewQuestion, 128);
    check(own(questions, policy.reviewQuestion), 'Review question not found.');
    const q = questions[policy.reviewQuestion];
    check(q.type === 'noul' || q.type === 'score', 'Review gate must use noul or score.');
    number(policy.reviewAtOrAbove, q.type === 'noul' ? 1 : q.criteria.length - 1);
  } else check(policy.reviewAtOrAbove === undefined, 'reviewAtOrAbove requires reviewQuestion.');
  const routes = record(c.routes), criteria = questions[c.routeQuestion].criteria;
  check(Object.keys(routes).length === Object.keys(criteria).length, 'Routes must exactly cover route-question choices.');
  for (const [key, entry] of Object.entries(routes)) {
    check(own(criteria, key), 'Route is not a route-question choice.');
    const route = record(entry);
    if (route.action === 'run') {
      keys(route, c.schemaVersion === 2 ? ['action', 'prompt', 'agentId', 'conversationId', 'lettaConnectionId'] : ['action', 'prompt']);
      text(route.prompt, 8192);
      if (c.schemaVersion === 2) {
        text(route.agentId, 255);
        check(own(route, 'conversationId'), 'Run routes require an explicit conversationId (null means new).');
        if (route.conversationId !== null) text(route.conversationId, 255);
        if (route.lettaConnectionId !== undefined){text(route.lettaConnectionId,100);check(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(route.lettaConnectionId),'Route connection must be a UUID.');}
      }
    }
    else { keys(route, ['action']); check(route.action === 'skip' || route.action === 'review_required', 'Unsupported route action.'); }
  }
  return { ...c, model } as JevConfig;
}
export function previewJevState(config: JevConfig, sample: string): unknown {
  const input = record(parseStrictJson(sample, 64 * 1024));
  const output: Record<string, any> = Object.create(null);
  let ordinal=0;
  for (const [target, source] of Object.entries(config.stateMapping)) {
    ordinal++;
    let selected: any = input;
    for (const part of path(source, true)) {
      check(selected && typeof selected === 'object' && own(selected, part), `Mapping ${ordinal}: source ${source} is missing or its parent is not an object. Use actual received fields; example paths are not auto-detected.`);
      selected = selected[part];
    }
    const bytes=new TextEncoder().encode(JSON.stringify(selected)).length;
    check(bytes<=32*1024,`Mapping ${ordinal}: selected source is ${bytes} bytes; limit 32768. Select smaller fields; content is never truncated automatically.`);
    const parts = path(target); let cursor = output;
    for (const part of parts.slice(0, -1)) cursor = cursor[part] ??= Object.create(null);
    cursor[parts[parts.length - 1]] = selected;
  }
  check(new TextEncoder().encode(JSON.stringify(output)).length <= 32 * 1024, 'Mapped state exceeds 32 KiB.');
  return output;
}
export function canEnableJev(status: unknown): status is JevStatus {
  if (!status || typeof status !== 'object') return false;
  const s = status as JevStatus;
  return s.configured === true && s.enabled === true && s.allowed === true && s.verified === false;
}
export function jevStatusLabel(status: JevStatus | null): string {
  if (!status || typeof status.configured !== 'boolean' || typeof status.enabled !== 'boolean' || typeof status.allowed !== 'boolean' || status.verified !== false) return 'Unavailable · not verified';
  return `Organization key ${status.configured ? 'configured' : 'missing'} · JEV ${status.enabled ? 'enabled' : 'disabled'} in organization settings · connectivity not verified`;
}
export function flowFieldsForSave(form: Pick<ScheduleForm, 'scheduleType' | 'processingMode' | 'jevConfig'>) {
  if (form.scheduleType !== 'inbound_webhook') return {};
  const processingMode = form.processingMode ?? 'direct';
  // Switching to Direct must not silently discard an authored JEV draft.
  return { processingMode, jevConfig: form.jevConfig ?? null };
}
/** Never attach a fresh revision/private config to stale list-row fields. */
export function scheduleDefinitionMatches(list: ScheduledTask, detail: ScheduledTask): boolean {
  const fields = ['name', 'description', 'prompt', 'agentId', 'conversationId', 'lettaConnectionId', 'scheduleType', 'cronExpression', 'timezone', 'enabled'] as const;
  return fields.every(key => (list[key] ?? null) === (detail[key] ?? null)) && (list.processingMode ?? 'direct') === (detail.processingMode ?? 'direct') && (list.flowRevision ?? 1) === (detail.flowRevision ?? 1);
}
/** Invalidates late detail requests on another edit, Create or close. */
export function createDetailRequestGuard() {
  let revision = 0;
  return { begin: () => ++revision, current: (request: number) => request === revision, invalidate: () => { revision++; } };
}
export function deliveryAgentNote(delivery: Pick<WebhookDelivery, 'flowStage' | 'flowOutcome'>) {
  return ['skip', 'skipped', 'review_required', 'review_expired'].includes(delivery.flowOutcome || '') || ['skipped', 'review_required', 'review_expired'].includes(delivery.flowStage || '') ? 'Agent not run' : null;
}
