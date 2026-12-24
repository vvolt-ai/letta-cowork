export interface ChatComputer {
  deviceId: string;
  name: string;
  status: 'online' | 'offline';
}

export type ChatComputerCatalog =
  | { supported: true; computers: ChatComputer[]; truncated: boolean }
  | { supported: false; reason: string };
