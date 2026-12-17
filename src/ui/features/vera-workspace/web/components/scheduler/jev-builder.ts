import { JEV_STARTER, parseJevConfig, parseStrictJson, previewJevState, type JevConfig, type JevQuestion } from './jev-flow';

export type LegacyJevTarget = { prompt?: string; agentId?: string; conversationId?: string | null; lettaConnectionId?: string };
export type RouteDraft = { key: string; criteria: string; action: 'run' | 'skip' | 'review_required'; prompt: string; agentId: string; conversationId: string; lettaConnectionId?: string };
export type JevDraft = {
  contextEnabled:boolean;contextLegacy:boolean;
  model: string; mappings: { source: string; target: string }[]; routes: RouteDraft[];
  routeQuestion: string; decisionInstructions: string; questions: Record<string, JevQuestion>;
  minimumConfidence: string; reviewEnabled: boolean; reviewQuestion: string;
  reviewInstructions: string; reviewThreshold: string;
};

/** Only existing v1 definitions inherit the old global target. New flows never do. */
export function createJevDraft(value?: unknown, legacy: LegacyJevTarget = {}): JevDraft {
  const config = parseJevConfig(JSON.stringify(value ?? JEV_STARTER));
  const upgrading = value != null && config.schemaVersion === 1;
  const choice = config.questions[config.routeQuestion];
  if (choice.type !== 'choice') throw Error('Route question must be a choice.');
  const gate = config.policy.reviewQuestion;
  return {
    contextEnabled:!!config.decisionContext,contextLegacy:!!config.decisionContext&&!('kind' in config.decisionContext),
    model: config.model,
    mappings: value==null?[{source:'',target:''}]:Object.entries(config.stateMapping).map(([target, source]) => ({ target, source })),
    routeQuestion: config.routeQuestion, decisionInstructions: value==null?'Choose the appropriate route for this webhook event using the saved criteria.':choice.instructions,
    questions: structuredClone(config.questions),
    minimumConfidence: String(config.policy.minimumRouteConfidence),
    reviewEnabled: !!gate, reviewQuestion: gate ?? 'needs_human',
    reviewInstructions: gate ? config.questions[gate].instructions : 'Does this require human review before automated handling?',
    reviewThreshold: String(config.policy.reviewAtOrAbove ?? 0.7),
    routes: Object.entries(config.routes).map(([key, route]) => ({
      key, criteria: choice.criteria[key], action: route.action,
      prompt: route.action === 'run' ? (value==null?'':upgrading ? [legacy.prompt, route.prompt].filter(Boolean).join('\n\n') : route.prompt) : '',
      agentId: route.action === 'run' ? (upgrading ? legacy.agentId ?? '' : route.agentId ?? '') : '',
      conversationId: route.action === 'run' ? (upgrading ? legacy.conversationId ?? '' : route.conversationId ?? '') : '',
      ...(route.action === 'run' && (upgrading ? legacy.lettaConnectionId : route.lettaConnectionId) ? { lettaConnectionId: upgrading ? legacy.lettaConnectionId : route.lettaConnectionId } : {}),
    })),
  };
}
function unique(values: string[], name: string) {
  if (new Set(values).size !== values.length) throw Error(`Duplicate ${name}. Each must be unique.`);
  if (values.some(value => !value.trim() || ['__proto__', 'constructor', 'prototype'].includes(value))) throw Error(`Invalid ${name}.`);
}
function numeric(value: string) {
  if (!value.trim()) throw Error('Enter a numeric confidence/threshold.');
  return Number(value);
}
/** Validate rows before converting to objects so duplicates cannot be silently lost. */
export function buildJevConfig(draft: JevDraft): JevConfig {
  if(draft.contextEnabled&&draft.contextLegacy)throw Error('Replace the old documentation source with saved background, or explicitly disable background before saving.');
  draft.mappings.forEach((row,index)=>{if(!row.source.trim())throw Error(`Mapping ${index+1}: select a received source field or enter a source path. No webhook schema is auto-detected.`);if(!row.target.trim())throw Error(`Mapping ${index+1}: enter the destination JEV field.`);});
  draft.routes.forEach((row,index)=>{if(row.action==='run'){if(!row.prompt.trim())throw Error(`Route ${index+1}: enter a route prompt.`);if(row.prompt.length>8192)throw Error(`Route ${index+1}: prompt is ${row.prompt.length} characters; maximum 8192.`);if(!row.agentId.trim())throw Error(`Route ${index+1}: select an agent.`);}});
  unique(draft.mappings.map(row => row.target), 'JEV field');
  unique(draft.routes.map(row => row.key), 'route key');
  const questions = structuredClone(draft.questions);
  questions[draft.routeQuestion] = { type: 'choice', instructions: draft.decisionInstructions, criteria: Object.fromEntries(draft.routes.map(row => [row.key, row.criteria])) };
  const policy: JevConfig['policy'] = { minimumRouteConfidence: numeric(draft.minimumConfidence), unknownOrMissingAnswer: 'review_required' };
  if (draft.reviewEnabled) {
    const existing = questions[draft.reviewQuestion];
    if (existing && existing.type !== 'noul' && existing.type !== 'score') throw Error('Review question conflicts with an existing question.');
    questions[draft.reviewQuestion] = existing ? { ...existing, instructions: draft.reviewInstructions } : { type: 'noul', instructions: draft.reviewInstructions };
    policy.reviewQuestion = draft.reviewQuestion;
    policy.reviewAtOrAbove = numeric(draft.reviewThreshold);
  }
  return parseJevConfig(JSON.stringify({
    schemaVersion: 2, model: draft.model,
    ...(draft.contextEnabled?{decisionContext:{kind:'saved_user_background'}}:{}),
    stateMapping: Object.fromEntries(draft.mappings.map(row => [row.target, row.source])),
    questions, routeQuestion: draft.routeQuestion, policy,
    routes: Object.fromEntries(draft.routes.map(row => [row.key, row.action === 'run' ? {
      action: 'run', prompt: row.prompt, agentId: row.agentId, conversationId: row.conversationId || null,
      ...(row.lettaConnectionId !== undefined ? { lettaConnectionId: row.lettaConnectionId } : {}),
    } : { action: row.action }])),
  }));
}
/** Local-only validation of mapping rows; never validates/executes a route or sends data. */
export function previewDraftMappings(draft:JevDraft,sample:string,format:'body'|'context'='body'){
 unique(draft.mappings.map(row=>row.target),'JEV field');
 const parsed=parseStrictJson(sample,64*1024);
 const context=format==='body'?{body:parsed,query:{}}:parsed;
 const mapping=Object.fromEntries(draft.mappings.map(row=>[row.target,row.source]));
 const config=parseJevConfig(JSON.stringify({...JEV_STARTER,stateMapping:mapping}));
 return previewJevState(config,JSON.stringify(context));
}
export function jevRootFieldsForSave(form: LegacyJevTarget & { scheduleType: string; processingMode?: string; jevConfig?: unknown }) {
  if (form.scheduleType === 'inbound_webhook' && form.processingMode === 'jev') {
    const config = parseJevConfig(JSON.stringify(form.jevConfig));
    if (config.schemaVersion !== 2) throw Error('Upgrade the JEV definition before saving.');
    return { prompt: '', agentId: '', conversationId: null };
  }
  return { prompt: form.prompt?.trim() ?? '', agentId: form.agentId ?? '', conversationId: form.conversationId?.trim() || null };
}
