export type ProjectContextJobUpdate = {
  id: string;
  state: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  projectRoot?: string;
  summary?: string;
  error?: string;
};
