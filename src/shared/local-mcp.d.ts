export type LocalMcpServer = { name: string; command: string; args: string[]; enabled: boolean };
export type LocalMcpConfig = { revision: string; servers: LocalMcpServer[] };
