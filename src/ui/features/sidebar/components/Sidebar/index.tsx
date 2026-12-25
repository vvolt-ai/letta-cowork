import { memo, useState } from 'react';
import { ResumeSessionDialog } from '../index';
import { AgentWorkspaceNavigation } from '../AgentWorkspaceNavigation';

export interface SidebarProps {
  connected: boolean;
  workspaceScope?: string;
  onNewSession: (agentId?: string) => void;
  onOpenSettings?: () => void;
  onOpenMemory?: (agentId: string) => void;
  onOpenSchedules?: () => void;
  onOpenDashboard?: () => void;
  onOpenRemoteAccess?: () => void;
  onShowChat?: () => void;
  onAgentSelection?: (agentId: string, name?: string) => void;
  lettaEnvOpen: boolean;
  onLettaEnvOpenChange: (open: boolean) => void;
  onDeleteSession: (sessionId: string) => void;
  userEmail?: string;
  organizations?: Array<{ id: string; name: string; role: string }>;
  currentOrganizationId?: string;
  isSwitchingOrganization?: boolean;
  organizationSwitchError?: string | null;
  onOrganizationChange?: (id: string) => void | Promise<void>;
  onLogout?: () => void;
}
const ignoreAgentSelection = () => {};
export const Sidebar = memo(function Sidebar(props: SidebarProps) {
  const [resumeSessionId, setResumeSessionId] = useState<string | null>(null);
  const footer = (
    <div className='agentAccountControls'>
      {(props.organizations?.length ?? 0) > 0 ? (
        <label>
          <span className='sr-only'>Active workspace</span>
          <select
            aria-label='Active workspace'
            value={props.currentOrganizationId ?? ''}
            disabled={props.isSwitchingOrganization || (props.organizations?.length ?? 0) < 2}
            onChange={(event) => void props.onOrganizationChange?.(event.target.value)}
          >
            {props.organizations?.map((org) => (
              <option key={org.id} value={org.id}>
                {org.name} · {org.role}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {props.isSwitchingOrganization ? <p role='status'>Switching workspace…</p> : null}
      {props.organizationSwitchError ? <p role='alert'>{props.organizationSwitchError}</p> : null}
      {props.userEmail ? (
        <div className='agentAccountIdentity'>
          <span title={props.userEmail}>{props.userEmail}</span>
          {props.onLogout ? (
            <button type='button' onClick={props.onLogout}>
              Logout
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
  return (
    <>
      <AgentWorkspaceNavigation
        connected={props.connected}
        scopeKey={props.workspaceScope ?? `${props.userEmail ?? ''}:${props.currentOrganizationId ?? ''}`}
        recencyScope={`${props.userEmail ?? ''}:${props.currentOrganizationId ?? ''}`}
        suspended={props.isSwitchingOrganization}
        footer={footer}
        onNewChat={props.onNewSession}
        onDeleteSession={props.onDeleteSession}
        onResumeSession={setResumeSessionId}
        onOpenSettings={props.onOpenSettings}
        onOpenMemory={(id) => props.onOpenMemory?.(id)}
        onOpenSchedules={() => props.onOpenSchedules?.()}
        onOpenDashboard={() => props.onOpenDashboard?.()}
        onOpenRemote={() => props.onOpenRemoteAccess?.()}
        onShowChat={() => props.onShowChat?.()}
        onSelectedAgentChange={props.onAgentSelection ?? ignoreAgentSelection}
      />
      <ResumeSessionDialog
        open={!!resumeSessionId}
        resumeSessionId={resumeSessionId}
        onOpenChange={(open) => {
          if (!open) setResumeSessionId(null);
        }}
      />
    </>
  );
});
