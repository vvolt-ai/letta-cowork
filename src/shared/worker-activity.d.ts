/** Display-only activity; never a parent-turn outcome or cancellation receipt. */
export type WorkerState = 'queued' | 'running' | 'completed' | 'failed';
export type WorkerAction = 'command' | 'files' | 'search' | 'web' | 'mcp' | 'tool';
export interface WorkerActivityPacket {
  version: 1;
  workerId: string;
  agentId: string;
  conversationId: string;
  parentToolCallId: string;
  seq: number;
  at: number;
  kind: 'state' | 'tool_start' | 'tool_result' | 'channel_closed';
  state?: WorkerState;
  actionId?: string;
  action?: WorkerAction;
  isError?: boolean;
}
export interface OwnedWorkerActivity extends WorkerActivityPacket {
  clientRunId: string;
  lettaConnectionId?: string;
}
export interface WorkerActivityView {
  agentId: string;
  conversationId: string;
  lettaConnectionId?: string;
  workerId: string;
  parentToolCallId: string;
  clientRunId: string;
  seq: number;
  status: WorkerState;
  startedAt: number;
  updatedAt: number;
  updatesUnavailable?: boolean;
  actions: Array<{
    id: string;
    action: WorkerAction;
    status: 'running' | 'completed' | 'failed';
    startedAt: number;
    finishedAt?: number;
  }>;
}
