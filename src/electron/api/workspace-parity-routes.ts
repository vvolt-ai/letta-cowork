export type WorkspaceMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

// Do not expose an arbitrary authenticated Vera HTTP proxy to the renderer.
const id = '[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}';
const match = (value: string) => new RegExp(`^${value}$`);
const rules: Partial<Record<WorkspaceMethod, RegExp[]>> = {
  GET: [
    match('/channels/(accessible|organization|runtime/status|whatsapp-business/senders)'),
    match(`/channels/${id}/(shares|credentials)`), match('/letta/(agents|connections|conversations)'), match('/users/organization'),
    match('/public-access'), match('/user-backgrounds/me'), match('/schedules(/jev/status)?'),
    match(`/schedules/${id}(/webhook|/history|/webhook-input-shape|/flow-executions/${id})?`),
  ],
  POST: [match('/channels'), match(`/channels/${id}/(start|stop|shares)`), match('/schedules(/webhook-credentials)?'), match(`/schedules/${id}/(run-now|webhook/rotate)`)],
  PUT: [match(`/channels/${id}/credentials`), match(`/public-access/channels?/${id}`), match('/user-backgrounds/me')],
  PATCH: [match(`/channels/${id}`), match(`/schedules/${id}(/toggle)?`)],
  DELETE: [match(`/channels/${id}(/credentials|/shares/${id})?`), match(`/schedules/${id}(/webhook)?`)],
};

export function workspaceRoute(method: unknown, path: unknown): { method: WorkspaceMethod; path: string; pathname: string } | undefined {
  if (typeof method !== 'string' || !Object.hasOwn(rules, method) || typeof path !== 'string' || path.length > 8192 || /[\\#]/.test(path) || [...path].some(char => char.charCodeAt(0) <= 32)) return;
  const pathname = path.split('?')[0];
  if (!(rules[method as WorkspaceMethod]?.some(rule => rule.test(pathname)))) return;
  return { method: method as WorkspaceMethod, path, pathname };
}

export function isWorkspaceScheduleMutation(method: WorkspaceMethod, pathname: string): boolean {
  return (method === 'POST' && pathname === '/schedules') ||
    ((method === 'PATCH' || method === 'DELETE') && match(`/schedules/${id}(/toggle)?`).test(pathname));
}
