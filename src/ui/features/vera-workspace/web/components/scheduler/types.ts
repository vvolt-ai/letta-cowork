export type ScheduleType = 'recurring' | 'one_off' | 'inbound_webhook';

export type WebhookCredential = {
  id: string;
  url: string;
  draftExpiresAt: string | null;
  active: boolean;
};
export type WebhookStatus = { id: string; active: boolean; revoked: boolean; enabled: boolean };
export type JevEvaluationSummary = {
  status:'recorded'|'not_recorded'|'unreadable';source:string;model?:string;provider?:string;chosenRoute?:string|null;confidence?:number|null;minimumConfidence?:number;policyOutcome?:'run'|'skip'|'review_required';policyReason?:string;matchesRecordedOutcome?:boolean|null;reviewGate?:{type:string;value:number;threshold:number}|null;usage?:{input_tokens:number;output_tokens?:number};
};
export type WebhookDelivery = {
  emailSubject?:string|null;
  decisionContext?:{status:'ready'|'unavailable';code?:string;sourceId:string;path?:string;kind?:'saved_user_background';profileRevision?:number;contentHash?:string;commit?:string|null;retrievedAt:string;textRetained:boolean}|null;
  evaluation?:JevEvaluationSummary|null;
  requestStartedAt?:string|null;
  reviewExpiresAt?:string|null;
  processingMode?:'direct'|'jev';
  flowStage?: string | null;
  flowOutcome?: string | null;
  routeKey?: string | null;
  id: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'uncertain' | 'cancelled';
  method: string;
  runId: string | null;
  createdAt: string;
  completedAt: string | null;
  reason: string | null;
};
export type WebhookRunAccepted = { status: 'accepted'; deliveryId: string; duplicate: boolean };
export type ScheduleExecutionTarget = 'server' | 'cowork';
export const scheduleExecutionTarget = (scheduleType: ScheduleType, target?: ScheduleExecutionTarget): ScheduleExecutionTarget =>
  scheduleType !== 'inbound_webhook' && target === 'cowork' ? 'cowork' : 'server';

export type ScheduledTask = {
  processingMode?: 'direct' | 'jev';
  flowRevision?: number;
  jevConfig?: unknown;
  id: string;
  organizationId?: string;
  name: string;
  description: string | null;
  prompt: string;
  agentId: string;
  conversationId: string | null;
  lettaConnectionId?: string;
  scheduleType: ScheduleType;
  executionTarget?: 'cowork' | 'server';
  cronExpression: string;
  timezone: string;
  enabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  runCount?: number;
  createdAt: string;
  updatedAt: string;
};

export type ScheduleRun = {
  id: string;
  taskId: string;
  startedAt: string;
  completedAt: string | null;
  status: 'running' | 'completed' | 'failed';
  output: string | null;
  error: string | null;
  conversationId: string | null;
  createdAt: string;
};

export type ScheduleForm = {
  executionTarget: ScheduleExecutionTarget;
  flowRevision?:number;
  processingMode?: 'direct' | 'jev';
  jevConfig?: unknown;
  name: string;
  description: string;
  prompt: string;
  agentId: string;
  conversationId: string;
  lettaConnectionId?: string;
  webhookCredentialId?: string;
  scheduleType: ScheduleType;
  frequency:
    | 'every_5_minutes'
    | 'every_10_minutes'
    | 'every_15_minutes'
    | 'every_30_minutes'
    | 'hourly'
    | 'daily'
    | 'weekly'
    | 'monthly'
    | 'custom';
  time: string;
  dayOfWeek: string;
  runAt: string;
  cronExpression: string;
  timezone: string;
  enabled: boolean;
};

export const TIMEZONES = ['UTC', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'Europe/London', 'Europe/Paris', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo'];
export const DAYS_OF_WEEK = [
  { value: '0', label: 'Sunday' },
  { value: '1', label: 'Monday' },
  { value: '2', label: 'Tuesday' },
  { value: '3', label: 'Wednesday' },
  { value: '4', label: 'Thursday' },
  { value: '5', label: 'Friday' },
  { value: '6', label: 'Saturday' },
];

export function buildCronExpression(form: ScheduleForm): string {
  if (form.scheduleType === 'inbound_webhook') return '';
  if (form.scheduleType === 'one_off') return new Date(form.runAt).toISOString();
  if (form.frequency === 'custom') return form.cronExpression.trim();
  const [hourStr, minStr] = form.time.split(':');
  const hour = parseInt(hourStr || '9', 10);
  const minute = parseInt(minStr || '0', 10);
  switch (form.frequency) {
    case 'every_5_minutes': return '*/5 * * * *';
    case 'every_10_minutes': return '*/10 * * * *';
    case 'every_15_minutes': return '*/15 * * * *';
    case 'every_30_minutes': return '*/30 * * * *';
    case 'hourly': return `${minute} * * * *`;
    case 'weekly': return `${minute} ${hour} * * ${form.dayOfWeek}`;
    case 'monthly': return `${minute} ${hour} 1 * *`;
    case 'daily':
    default: return `${minute} ${hour} * * *`;
  }
}

/** A deliberate New selection must survive PATCH serialization for every trigger. */
export function conversationIdForSchedule(form:Pick<ScheduleForm,'scheduleType'|'conversationId'>):string|null {
  return form.conversationId.trim() || null;
}

export function frequencyFromCron(cronExpression: string): ScheduleForm['frequency'] {
  switch (cronExpression.trim()) {
    case '*/5 * * * *': return 'every_5_minutes';
    case '*/10 * * * *': return 'every_10_minutes';
    case '*/15 * * * *': return 'every_15_minutes';
    case '*/30 * * * *': return 'every_30_minutes';
    default: return 'custom';
  }
}

export function defaultRunAtLocal(): string {
  const date = new Date(Date.now() + 60 * 60 * 1000);
  date.setMinutes(0, 0, 0);
  const offsetMs = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
}
