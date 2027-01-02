export interface MemoryRevisionEvidence {
  /** Local HEAD reference, not proof of publication or loaded model context. */
  revision?: string;
  revisionStatus?: 'available' | 'unborn' | 'unavailable';
  revisionSource?: 'local_git_head';
  revisionVerification?: 'reference_only';
  revisionErrorCode?: string;
  workingTree?: 'not_checked';
}

export interface AgentMemorySnapshot extends MemoryRevisionEvidence {
  agentId: string;
  state: 'cached';
  memoryDir: string;
  adapter: 'native';
  adapterReadOnly: true;
  capabilities: Record<'status' | 'list' | 'read' | 'search' | 'sync' | 'commit' | 'push', boolean>;
  verification: 'runtime_bound_checkout_revalidated';
  remoteFreshness: 'not_checked';
  publication: 'not_checked';
  compiledContextRevision: 'not_checked';
  sharedDiscovery: 'unavailable';
  sampledAt: string;
  repositories: Array<
    MemoryRevisionEvidence & {
      name: 'memory';
      isPrimary: true;
      path: string;
      readOnly: boolean;
      state: 'cached';
    }
  >;
}

export interface SessionMemoryAccess {
  snapshot(): Promise<AgentMemorySnapshot>;
  withRead?<T>(repository: string, read: (snapshot: AgentMemorySnapshot) => Promise<T>): Promise<T>;
}
