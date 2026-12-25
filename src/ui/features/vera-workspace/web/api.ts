import { createContext, useContext } from 'react';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

type WorkspaceTransport = {
  api: <T>(path: string, options?: RequestInit, retryOnUnauthorized?: boolean) => Promise<T>;
  /** Non-secret identity epoch used by the matching web components. */
  token: () => string;
  connectZoho: (channelId: string, mailboxEmail: string) => Promise<void>;
  portal: HTMLElement;
};

export const WorkspaceTransportContext = createContext<WorkspaceTransport | null>(null);

export function useWorkspaceApi() {
  const context = useContext(WorkspaceTransportContext);
  if (!context) throw Error('Vera workspace transport is not mounted.');
  return context;
}

export const useWorkspacePortal = () => useWorkspaceApi().portal;
