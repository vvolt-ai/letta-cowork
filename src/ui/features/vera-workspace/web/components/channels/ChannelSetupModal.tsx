import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CHANNEL_PROVIDERS } from '../../constants';
import { useWorkspacePortal, useWorkspaceApi } from '../../api';
import type { AuthUser, Channel, ChannelDraft, ChannelProviderDefinition, LettaAgent, LettaConnection, OrganizationUser, RuntimeStatus, SetupProvider, WhatsappBusinessSender } from '../../types';
import { extractAgentList, readJsonArrayText, readJsonBool, readJsonField, setJsonArrayFromText, setJsonField, setJsonValue } from '../../utils';
import { isValidHttpUrl, isValidPhoneNumber } from '../../validation';
import { FormValidationSummary } from '../FormValidationSummary';
import { SearchableAgentSelect } from '../SearchableAgentSelect';
import { DiscordReplyRules, DiscordSetupPrerequisites } from './configs/DiscordConfig';
import { TelegramReplyRules } from './configs/TelegramConfig';
import { WeChatReplyRules } from './configs/WeChatConfig';
import { WhatsAppAccountRules, WhatsAppConnectConfig, WhatsAppModeSelector, WhatsAppRouteRules } from './configs/WhatsAppConfig';
import { FieldLabel, HelpTooltip } from './FieldHelp';
import type { UpdateChannelDraft } from './types';
import { PublicAccessFields, type PublicAccessFormHandle } from '../PublicAccessPanel';
import { organizationAccess } from '../../organization-access';

type ChannelSetupModalProps = {
  editingChannel: Channel | null;
  addChannelStep: 1 | 2;
  setAddChannelStep: (step: 1 | 2) => void;
  activeSetupProvider: SetupProvider;
  setActiveSetupProvider: (provider: SetupProvider) => void;
  activeProviderDefinition: ChannelProviderDefinition;
  activeDraft: ChannelDraft;
  user: AuthUser | null;
  displayedAgents: LettaAgent[];
  agents: LettaAgent[];
  whatsappSetupMode: 'account' | 'agent_route';
  setWhatsappSetupMode: (mode: 'account' | 'agent_route') => void;
  startAfterCreate: boolean;
  setStartAfterCreate: (value: boolean) => void;
  whatsappAccountChannels: Channel[];
  whatsappBusinessSenders: WhatsappBusinessSender[];
  runtimeStatuses: Record<string, RuntimeStatus>;
  isWhatsAppRoute: boolean;
  whatsappRouteUsers: OrganizationUser[];
  organizationUsersLoading: boolean;
  saving: boolean;
  updateChannelDraft: UpdateChannelDraft;
  saveChannelFromDialog: (provider: SetupProvider, resourceId?:string, onPersisted?:(id:string)=>void) => Promise<string|void>;
  publicAccessAllowed?:boolean;
  contextFields?: ReactNode;
  validateContext?: () => string[];
  onClose: () => void;
};

export function ChannelSetupModal(props: ChannelSetupModalProps) {
  const portal = useWorkspacePortal();
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [submitting,setSubmitting]=useState(false);
  const publicAccess=useRef<PublicAccessFormHandle>(null),savedId=useRef(props.editingChannel?.id);
  const busy=props.saving||submitting;

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) props.onClose();
    };

    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [props.onClose,busy]);

  useEffect(() => {
    setValidationErrors([]);
  }, [props.activeDraft, props.activeSetupProvider, props.whatsappSetupMode, props.addChannelStep]);

  async function handlePrimaryAction() {
    if(busy)return;
    const errors = [...validateChannelDraft(props, props.addChannelStep === 2), ...(props.validateContext?.() || []), ...(props.addChannelStep===2?publicAccess.current?.validate(!savedId.current)??[]:[])];
    setValidationErrors(errors);
    if (errors.length) return;
    if (props.addChannelStep === 1) props.setAddChannelStep(2);
    else {
      setSubmitting(true);
      try{await publicAccess.current?.beforeResourceSave(savedId.current);const id=await props.saveChannelFromDialog(props.activeSetupProvider,savedId.current,id=>{savedId.current=id;});if(!id){if(publicAccess.current)throw new Error('A saved channel ID is required before public access can be updated.');return;}savedId.current=id;await publicAccess.current?.save(id);props.onClose();}
      catch(error){setValidationErrors([error instanceof Error?error.message:'Could not save channel.']);}
      finally{setSubmitting(false);}
    }
  }

  return createPortal(
    <div
      className="channelDrawerBackdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) props.onClose();
      }}
    >
      <aside className="channelDrawer" role="dialog" aria-modal="true" aria-labelledby="channelDrawerTitle">
        <ChannelModalHeader editingChannel={props.editingChannel} onClose={()=>{if(!busy)props.onClose();}} />
        <ChannelStepCards activeStep={props.addChannelStep} setActiveStep={step=>{if(!busy)props.setAddChannelStep(step);}} activeSetupProvider={props.activeSetupProvider} isWhatsAppRoute={props.isWhatsAppRoute} />
        <div className="modalBody">
          <fieldset disabled={busy} style={{border:0,padding:0,margin:0,minWidth:0}}>
          <FormValidationSummary errors={validationErrors} title="Fix these channel details" />
          {props.addChannelStep === 1 ? <ProviderStep {...props} validationErrors={validationErrors} /> : null}
          {props.addChannelStep === 2 ? <SetupAndRulesStep {...props} /> : null}
          <div style={{display:props.addChannelStep===2?'block':'none'}}>{props.publicAccessAllowed!==false && organizationAccess(props.user).canManageOrganization && props.activeSetupProvider!=='email'?<PublicAccessFields key={props.activeSetupProvider} ref={publicAccess} kind='channels' resourceId={props.editingChannel?.id} agents={props.displayedAgents} disabled={busy}/>:null}</div>
          </fieldset>
        </div>
        {props.addChannelStep === 2 ? <AfterSaveNote activeSetupProvider={props.activeSetupProvider} isWhatsAppRoute={props.isWhatsAppRoute} editingChannel={props.editingChannel} /> : null}
        <div className="modalFooter">
          <button className="ghostButton" disabled={busy} onClick={() => (props.addChannelStep === 1 ? props.onClose() : props.setAddChannelStep(1))}>
            {props.addChannelStep === 1 ? 'Cancel' : 'Back'}
          </button>
          <button className="primarySmall" onClick={handlePrimaryAction} disabled={busy}>
            {props.addChannelStep === 2 ? (props.editingChannel ? 'Update channel' : 'Save channel') : 'Continue'}
          </button>
        </div>
      </aside>
    </div>,
    portal,
  );
}

function AfterSaveNote({ activeSetupProvider, isWhatsAppRoute, editingChannel }: Pick<ChannelSetupModalProps, 'activeSetupProvider' | 'isWhatsAppRoute' | 'editingChannel'>) {
  const title = editingChannel ? 'After update' : 'After save';
  let body = 'The channel will be saved. Return to the channel card to start it when you are ready.';

  if ((activeSetupProvider === 'whatsapp' || activeSetupProvider === 'whatsapp_business') && isWhatsAppRoute) {
    body = `No new connection is needed. The route will reuse the selected ${activeSetupProvider === 'whatsapp_business' ? 'WhatsApp Business sender' : 'WhatsApp account'}, and matching messages will be handled by this route’s agent.`;
  } else if (activeSetupProvider === 'whatsapp') {
    body = 'Vera will match this number to an active registered bridge in the background when available. If no bridge matches, the channel uses the normal Vera server QR/session setup path.';
  } else if (activeSetupProvider === 'whatsapp_business') {
    body = 'Vera will use the company-managed Meta app, access token, Graph API version, and webhook settings. No QR scan is needed.';
  } else if (activeSetupProvider === 'email') {
    body = 'Enter the primary Zoho mailbox address on the saved channel card, then click Connect Zoho Mail. Vera verifies the selected mailbox before connecting it.';
  }

  return (
    <div className="afterSaveNote">
      <strong>{title}</strong>
      <HelpTooltip content={body} label={title} className="helpAbove" />
    </div>
  );
}

function ChannelModalHeader({ editingChannel, onClose }: { editingChannel: Channel | null; onClose: () => void }) {
  return (
    <div className="modalHeader">
      <div className="channelDrawerTitle">
        <h2 id="channelDrawerTitle">{editingChannel ? 'Edit channel' : 'Add channel'}</h2>
        <span>{editingChannel ? 'Update connection and reply settings' : 'Connect an app to a Letta agent'}</span>
      </div>
      <button className="iconButton" type="button" aria-label="Close channel setup" onClick={onClose}>
        ×
      </button>
    </div>
  );
}

function ChannelStepCards({
  activeStep,
  setActiveStep,
  activeSetupProvider,
  isWhatsAppRoute,
}: Pick<ChannelSetupModalProps, 'activeSetupProvider' | 'isWhatsAppRoute'> & {
  activeStep: 1 | 2;
  setActiveStep: (step: 1 | 2) => void;
}) {
  const steps: Array<{ step: 1 | 2; label: string; help: string }> = [
    { step: 1, label: 'Choose app', help: 'Select the source app and default agent for incoming messages.' },
    {
      step: 2,
      label: 'Setup & rules',
      help: `${getConnectStepDescription(activeSetupProvider, isWhatsAppRoute)} Then configure who can message it and how the agent replies.`,
    },
  ];

  return (
    <div className="stepCards">
      {steps.map(({ step, label, help }) => {
        const helpId = `channel-step-${step}-help`;
        return (
          <div className="stepCardShell" key={step}>
            <button className={activeStep === step ? 'stepCard activeStepCard' : 'stepCard'} aria-current={activeStep === step ? 'step' : undefined} onClick={() => setActiveStep(step)}>
              <span>{step}</span>
              <strong>{label}</strong>
            </button>
            <span className="stepInfoIcon" tabIndex={0} aria-label={`${label} instructions`} aria-describedby={helpId}>
              i
            </span>
            <span className="stepTooltip" id={helpId} role="tooltip">
              {help}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function ProviderStep({ activeSetupProvider, setActiveSetupProvider, activeDraft, displayedAgents, whatsappSetupMode, setWhatsappSetupMode, setStartAfterCreate, whatsappAccountChannels, runtimeStatuses, updateChannelDraft, contextFields, validationErrors }: ChannelSetupModalProps & { validationErrors: string[] }) {
  const { api } = useWorkspaceApi();
  const [connections, setConnections] = useState<LettaConnection[]>([]);
  const [connectionAgents, setConnectionAgents] = useState<LettaAgent[]>([]);
  const [loadingConnectionAgents, setLoadingConnectionAgents] = useState(false);
  const selectedConnectionId = readJsonField(activeDraft.config, 'lettaConnectionId');
  const availableConnections = connections;
  const selectedConnectionIsUnavailable = Boolean(selectedConnectionId) && !availableConnections.some((connection) => connection.id === selectedConnectionId);

  useEffect(() => {
    let active = true;
    void api<LettaConnection[]>('/letta/connections')
      .then((items) => {
        if (active) setConnections(items.filter((item) => item.isActive));
      })
      .catch(() => {
        if (active) setConnections([]);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedConnectionId) {
      setConnectionAgents([]);
      setLoadingConnectionAgents(false);
      return;
    }
    let active = true;
    setLoadingConnectionAgents(true);
    void api<unknown>(`/letta/agents?all=true&limit=100&connectionId=${encodeURIComponent(selectedConnectionId)}`)
      .then((response) => {
        if (active) setConnectionAgents(extractAgentList(response));
      })
      .catch(() => {
        if (active) setConnectionAgents([]);
      })
      .finally(() => {
        if (active) setLoadingConnectionAgents(false);
      });
    return () => {
      active = false;
    };
  }, [selectedConnectionId]);

  const selectableAgents = selectedConnectionId ? connectionAgents : displayedAgents;

  return (
    <div className="form">
      {contextFields}
      <label>
        <FieldLabel help="The external app that sends messages to this channel.">Provider</FieldLabel>
        <select
          value={activeSetupProvider}
          onChange={(event) => {
            const nextProvider = event.target.value as SetupProvider;
            setActiveSetupProvider(nextProvider);
            setWhatsappSetupMode(nextProvider === 'whatsapp' ? 'agent_route' : 'account');
            setStartAfterCreate(nextProvider !== 'email' && nextProvider !== 'whatsapp');
          }}
        >
          {CHANNEL_PROVIDERS.map((item) => (
            <option key={item.provider} value={item.provider}>
              {item.icon} {item.label}
            </option>
          ))}
        </select>
      </label>

      {activeSetupProvider === 'discord' ? <DiscordSetupPrerequisites /> : null}

      {activeSetupProvider === 'whatsapp' || activeSetupProvider === 'whatsapp_business' ? <WhatsAppModeSelector draft={activeDraft} provider={activeSetupProvider} mode={whatsappSetupMode} accountChannels={whatsappAccountChannels} runtimeStatuses={runtimeStatuses} setMode={setWhatsappSetupMode} setStartAfterCreate={setStartAfterCreate} updateChannelDraft={updateChannelDraft} /> : null}

      <label>
        <FieldLabel help="The name shown for this connection in Vera.">Channel name</FieldLabel>
        <input placeholder="Customer support bot" value={activeDraft.name} maxLength={120} required aria-invalid={validationErrors.length > 0 && !activeDraft.name.trim()} onChange={(event) => updateChannelDraft(activeSetupProvider, { name: event.target.value })} />
      </label>
      <label>
        <FieldLabel help="Leave this on the organization default, or explicitly bind this channel to another account in the active organization. The binding remains stable for every inbound sender.">Letta account</FieldLabel>
        <select
          value={selectedConnectionId}
          onChange={(event) => {
            const connectionId = event.target.value;
            let nextConfig = setJsonValue(activeDraft.config, 'lettaConnectionId', connectionId || null);
            nextConfig = setJsonValue(nextConfig, 'defaultAgentId', null);
            nextConfig = setJsonValue(nextConfig, 'defaultAgentName', null);
            updateChannelDraft(activeSetupProvider, { config: nextConfig });
          }}
        >
          <option value="">Default organization account</option>
          {selectedConnectionIsUnavailable ? <option value={selectedConnectionId}>Previously selected account (unavailable)</option> : null}
          {availableConnections.length ? (
            <optgroup label="Organization accounts">
              {availableConnections.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                  {item.isDefault ? ' (default)' : ''}
                </option>
              ))}
            </optgroup>
          ) : null}
        </select>
      </label>
      <label>
        <FieldLabel help="The Letta agent that receives and responds to incoming messages.">Default agent</FieldLabel>
        <SearchableAgentSelect
          agents={selectableAgents}
          value={readJsonField(activeDraft.config, 'defaultAgentId')}
          required
          disabled={loadingConnectionAgents}
          placeholder={loadingConnectionAgents ? 'Loading account agents…' : 'Select an agent'}
          connectionId={selectedConnectionId || undefined}
          invalid={validationErrors.length > 0 && !readJsonField(activeDraft.config, 'defaultAgentId')}
          onChange={(agentId) => {
            const selectedAgent = selectableAgents.find((agent) => agent.id === agentId);
            const selectedAgentName = selectedAgent?.name?.trim() || '';
            const nextConfig = setJsonValue(setJsonField(activeDraft.config, 'defaultAgentId', agentId), 'defaultAgentName', selectedAgentName && selectedAgentName !== 'Unknown agent' ? selectedAgentName : undefined);
            updateChannelDraft(activeSetupProvider, { config: nextConfig });
          }}
        />
      </label>
    </div>
  );
}

function SetupAndRulesStep(props: ChannelSetupModalProps) {
  return (
    <div className="combinedChannelSetup">
      <ConnectAccountStep {...props} />
      <div className="combinedSetupDivider">
        <strong>Reply rules</strong>
        <HelpTooltip content={props.isWhatsAppRoute ? 'Choose which messages this route handles and whether its agent may reply.' : 'Control auto-start, allowed users, and provider-specific reply behavior.'} label="About reply rules" />
      </div>
      <ReplyRulesStep {...props} />
    </div>
  );
}

function ConnectAccountStep({ activeSetupProvider, activeProviderDefinition, activeDraft, isWhatsAppRoute, startAfterCreate, setStartAfterCreate, whatsappBusinessSenders, updateChannelDraft }: ChannelSetupModalProps) {
  return (
    <div className="form">
      <div className="connectionContext">
        <strong>
          {activeProviderDefinition.icon} {activeProviderDefinition.label}
        </strong>
        <HelpTooltip content={`${activeProviderDefinition.help} Setup: ${activeProviderDefinition.steps.join(' → ')}.`} label={`About ${activeProviderDefinition.label} setup`} />
      </div>

      {activeSetupProvider === 'whatsapp' ? <WhatsAppConnectConfig draft={activeDraft} isRoute={isWhatsAppRoute} startAfterCreate={startAfterCreate} setStartAfterCreate={setStartAfterCreate} updateChannelDraft={updateChannelDraft} /> : null}
      {activeSetupProvider === 'whatsapp_business' && isWhatsAppRoute ? (
        <div className="optionPanel greenPanel">
          <div className="compactInfoRow">
            <strong>Uses linked Business sender</strong>
            <HelpTooltip content="The selected parent channel owns the Meta sender, webhook, credentials, and runtime. This route only selects the agent and matching policy." label="About linked Business sender routing" />
          </div>
        </div>
      ) : null}
      {activeSetupProvider === 'whatsapp_business' && !isWhatsAppRoute ? <WhatsAppBusinessConnectConfig activeDraft={activeDraft} whatsappBusinessSenders={whatsappBusinessSenders} updateChannelDraft={updateChannelDraft} /> : null}

      {!isWhatsAppRoute && activeProviderDefinition.credentialFields.length ? (
        <div className="twoCols credentialFields">
          {activeProviderDefinition.credentialFields.map((field) => (
            <label key={field.key}>
              <FieldLabel help={getCredentialFieldHelp(activeSetupProvider, field.key)} required={field.required}>
                {field.label}
              </FieldLabel>
              <input type={field.secret ? 'password' : 'text'} placeholder={field.placeholder} value={readJsonField(activeDraft.credentials, field.key)} onChange={(event) => updateChannelDraft(activeSetupProvider, { credentials: setJsonField(activeDraft.credentials, field.key, event.target.value) })} />
            </label>
          ))}
        </div>
      ) : null}

      {activeSetupProvider === 'email' ? (
        <div className="emptyRuleState">
          <strong>No credentials required</strong>
          <HelpTooltip content="Save the channel first, then authorize the mailbox with Zoho OAuth from its channel card." label="About Zoho Mail authorization" />
        </div>
      ) : null}
    </div>
  );
}

function WhatsAppBusinessConnectConfig({ activeDraft, whatsappBusinessSenders, updateChannelDraft }: Pick<ChannelSetupModalProps, 'activeDraft' | 'whatsappBusinessSenders' | 'updateChannelDraft'>) {
  const selectedSenderId = readJsonField(activeDraft.config, 'whatsappBusinessSenderId');
  const selectedSender = whatsappBusinessSenders.find((sender) => sender.id === selectedSenderId);
  return (
    <div className="twoCols credentialFields">
      <label className="fullWidthField">
        <FieldLabel help="Choose a sender configured by a super admin. Senders already assigned to another channel are not shown." required>
          WhatsApp Business sender
        </FieldLabel>
        <select
          value={selectedSenderId}
          onChange={(event) => {
            const sender = whatsappBusinessSenders.find((item) => item.id === event.target.value);
            let config = setJsonField(activeDraft.config, 'whatsappBusinessSenderId', sender?.id || '');
            config = setJsonField(config, 'displayPhoneNumber', sender?.displayPhoneNumber || '');
            config = setJsonField(config, 'phoneNumberId', sender?.phoneNumberId || '');
            updateChannelDraft('whatsapp_business', { config });
          }}
        >
          <option value="">{whatsappBusinessSenders.length ? 'Select an available sender…' : 'No available senders'}</option>
          {whatsappBusinessSenders.map((sender) => (
            <option key={sender.id} value={sender.id}>
              {sender.name} — {sender.displayPhoneNumber}
            </option>
          ))}
        </select>
        {!whatsappBusinessSenders.length ? <span className="fieldHint warning">Ask a super admin to add a sender, or free one from another channel.</span> : null}
      </label>
      {selectedSender ? (
        <div className="fullWidthField helpBox">
          <strong>{selectedSender.displayPhoneNumber}</strong>
          <p>
            Meta phone number ID: <code>{selectedSender.phoneNumberId}</code>
          </p>
        </div>
      ) : null}
    </div>
  );
}

function validateChannelDraft(props: ChannelSetupModalProps, includeSetup: boolean) {
  const errors: string[] = [];
  const { activeDraft: draft, activeSetupProvider: provider } = props;
  const name = draft.name.trim();
  const defaultAgentId = readJsonField(draft.config, 'defaultAgentId');
  const lettaConnectionId = readJsonField(draft.config, 'lettaConnectionId');

  if (!name) errors.push('Channel name is required.');
  else if (name.length > 120) errors.push('Channel name must be 120 characters or fewer.');
  if (!defaultAgentId) errors.push('Select a default agent.');
  else if (!lettaConnectionId && !props.displayedAgents.some((agent) => agent.id === defaultAgentId)) errors.push('Select an available default agent.');

  if ((provider === 'whatsapp' || provider === 'whatsapp_business') && props.whatsappSetupMode === 'agent_route') {
    const parentChannelId = readJsonField(draft.config, 'parentChannelId');
    if (!parentChannelId) errors.push(`Select an existing ${provider === 'whatsapp_business' ? 'WhatsApp Business sender' : 'WhatsApp account'}.`);
    else if (!props.whatsappAccountChannels.some((channel) => channel.id === parentChannelId)) errors.push(`Select an available ${provider === 'whatsapp_business' ? 'WhatsApp Business sender' : 'WhatsApp account'}.`);
  }

  if (!includeSetup) return errors;

  if (provider === 'whatsapp' && props.whatsappSetupMode === 'account') {
    const phoneNumber = readJsonField(draft.config, 'phoneNumber');
    if (!phoneNumber) errors.push('WhatsApp phone number is required.');
    else if (!isValidPhoneNumber(phoneNumber)) errors.push('WhatsApp phone number must contain 8–15 digits.');
    else if (phoneNumber.length > 32) errors.push('WhatsApp phone number must be 32 characters or fewer.');
  }

  if ((provider === 'whatsapp' || provider === 'whatsapp_business') && props.whatsappSetupMode === 'agent_route') {
    const routeType = readJsonField(draft.config, 'routeType') || 'dm_server';
    if (routeType !== 'mention' && routeType !== 'fallback') {
      const routeUserId = readJsonField(draft.config, 'routeUserId');
      if (props.organizationUsersLoading) errors.push('Wait for organization profiles to finish loading.');
      else if (!routeUserId) errors.push('Select the Vera profile whose messages this route handles.');
      else if (!props.whatsappRouteUsers.some((user) => user.id === routeUserId)) errors.push('Select an available Vera profile for this route.');
    }
    if (routeType === 'mention' && !readJsonArrayText(draft.config, 'mentionAliases').trim()) {
      errors.push('Add at least one mention alias.');
    }
    const groupJid = readJsonField(draft.config, 'groupJid');
    if (groupJid && !/^\d+@g\.us$/i.test(groupJid)) errors.push('Group JID must look like 120363…@g.us.');
  }

  if (provider === 'whatsapp_business' && props.whatsappSetupMode === 'account') {
    const senderId = readJsonField(draft.config, 'whatsappBusinessSenderId');
    if (!senderId) errors.push('Select a WhatsApp Business sender.');
    else if (!props.whatsappBusinessSenders.some((sender) => sender.id === senderId)) errors.push('Select an available WhatsApp Business sender.');
  }

  const credentialValues = props.activeProviderDefinition.credentialFields.map((field) => readJsonField(draft.credentials, field.key));
  const shouldValidateCredentials = !props.editingChannel || credentialValues.some((value) => value.trim());
  if (!props.isWhatsAppRoute && shouldValidateCredentials) {
    props.activeProviderDefinition.credentialFields.forEach((field) => {
      const value = readJsonField(draft.credentials, field.key);
      if (field.required && !value.trim()) errors.push(`${field.label} is required.`);
      if (field.key === 'baseUrl' && value && !isValidHttpUrl(value)) errors.push(`${field.label} must be a valid http:// or https:// URL.`);
    });
  }

  if (provider === 'slack') {
    const botToken = readJsonField(draft.credentials, 'botToken');
    const appToken = readJsonField(draft.credentials, 'appToken');
    if (botToken && !botToken.startsWith('xoxb-')) errors.push('Slack bot token must start with xoxb-.');
    if (appToken && !appToken.startsWith('xapp-')) errors.push('Slack app token must start with xapp-.');
  }
  if (provider === 'telegram') {
    const botToken = readJsonField(draft.credentials, 'botToken');
    if (botToken && !/^\d+:[A-Za-z0-9_-]+$/.test(botToken)) errors.push('Telegram bot token must look like 123456:ABC….');
  }

  const wechatBaseUrl = provider === 'wechat' ? readJsonField(draft.config, 'baseUrl') : '';
  if (wechatBaseUrl && !isValidHttpUrl(wechatBaseUrl)) errors.push('WeChat API base URL must be a valid http:// or https:// URL.');

  if (provider === 'whatsapp_business' && props.whatsappSetupMode === 'account') {
    const allowedUsers = readJsonArrayText(draft.config, 'allowedUsers')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    if (allowedUsers.some((value) => !isValidPhoneNumber(value))) errors.push('Each allowed WhatsApp sender must contain 8–15 digits.');
  }

  return [...new Set(errors)];
}

function getCredentialFieldHelp(provider: SetupProvider, fieldKey: string) {
  const helpByField: Partial<Record<SetupProvider, Record<string, string>>> = {
    whatsapp_business: { accessToken: 'Optional fallback when the server has no managed WhatsApp Business app token. It is encrypted on the backend.' },
    telegram: { botToken: 'Create the bot with @BotFather and paste its private HTTP API token.' },
    discord: { botToken: 'Create a Discord bot, enable Message Content Intent, then copy its private token from the Developer Portal.' },
    wechat: {
      accountId: 'The account identifier returned by the WeChat iLink authorization flow.',
      botToken: 'The private bot token returned by the WeChat iLink authorization flow.',
      baseUrl: 'Optional custom iLink API host. Leave blank to use the default endpoint.',
    },
    slack: {
      botToken: 'The Slack bot token beginning with xoxb-.',
      appToken: 'The Socket Mode app token beginning with xapp-.',
    },
  };
  return helpByField[provider]?.[fieldKey] || 'Credential required by this provider. Keep secret values private.';
}

function getConnectStepDescription(provider: SetupProvider, isWhatsAppRoute: boolean) {
  if ((provider === 'whatsapp' || provider === 'whatsapp_business') && isWhatsAppRoute) {
    return `Reuse an existing ${provider === 'whatsapp_business' ? 'WhatsApp Business sender' : 'WhatsApp account'}—no new connection.`;
  }
  if (provider === 'whatsapp') {
    return 'Enter the number; Vera reuses a matching bridge or starts QR setup.';
  }
  if (provider === 'whatsapp_business') {
    return 'Add the sender phone number. Vera uses the managed company token and discovers the Meta phone number ID when needed.';
  }
  if (provider === 'email') {
    return 'Save the channel, then authorize the mailbox with Zoho OAuth.';
  }
  if (provider === 'discord') {
    return 'Add the bot token, then save and start the channel.';
  }
  if (provider === 'telegram') {
    return 'Add the bot token, then save and start the channel.';
  }
  if (provider === 'wechat') {
    return 'Add the required WeChat/iLink credentials, then save and start.';
  }
  return 'Add the account credentials, then save and start the channel.';
}

function ReplyRulesStep({ activeSetupProvider, activeDraft, isWhatsAppRoute, whatsappRouteUsers, organizationUsersLoading, user, updateChannelDraft }: ChannelSetupModalProps) {
  return (
    <div className="form">
      {isWhatsAppRoute && (activeSetupProvider === 'whatsapp' || activeSetupProvider === 'whatsapp_business') ? <WhatsAppRouteRules draft={activeDraft} routeUsers={whatsappRouteUsers} currentUser={user} provider={activeSetupProvider} organizationUsersLoading={organizationUsersLoading} updateChannelDraft={updateChannelDraft} /> : null}

      {!isWhatsAppRoute ? <CommonReplyRules activeSetupProvider={activeSetupProvider} activeDraft={activeDraft} updateChannelDraft={updateChannelDraft} /> : null}
      {(activeSetupProvider === 'whatsapp' || activeSetupProvider === 'whatsapp_business') && !isWhatsAppRoute ? <WhatsAppAccountRules draft={activeDraft} provider={activeSetupProvider} updateChannelDraft={updateChannelDraft} /> : null}
      {activeSetupProvider === 'telegram' ? <TelegramReplyRules draft={activeDraft} updateChannelDraft={updateChannelDraft} /> : null}
      {activeSetupProvider === 'discord' ? <DiscordReplyRules draft={activeDraft} updateChannelDraft={updateChannelDraft} /> : null}
      {activeSetupProvider === 'wechat' ? <WeChatReplyRules draft={activeDraft} updateChannelDraft={updateChannelDraft} /> : null}
    </div>
  );
}

function CommonReplyRules({ activeSetupProvider, activeDraft, updateChannelDraft }: Pick<ChannelSetupModalProps, 'activeSetupProvider' | 'activeDraft' | 'updateChannelDraft'>) {
  return (
    <>
      <label className="checkboxLabel">
        <input type="checkbox" checked={readJsonBool(activeDraft.config, 'autoStart')} onChange={(event) => updateChannelDraft(activeSetupProvider, { config: setJsonValue(activeDraft.config, 'autoStart', event.target.checked) })} />
        <FieldLabel help="Start this channel automatically whenever the Vera server starts.">Auto-start when server starts</FieldLabel>
      </label>
      {activeSetupProvider !== 'email' ? (
        <label className="checkboxLabel">
          <input type="checkbox" checked={readJsonBool(activeDraft.config, 'typingIndicator', true)} onChange={(event) => updateChannelDraft(activeSetupProvider, { config: setJsonValue(activeDraft.config, 'typingIndicator', event.target.checked) })} />
          <FieldLabel help="Show the provider's typing indicator while the agent prepares a response.">Show typing indicator while processing</FieldLabel>
        </label>
      ) : null}
      {activeSetupProvider !== 'whatsapp' && activeSetupProvider !== 'email' ? (
        <label>
          <FieldLabel help={activeSetupProvider === 'whatsapp_business' ? 'Optional sender phone allowlist. Use country code without + and separate values with commas. Leave blank to allow all senders.' : 'Optional comma-separated user IDs. Leave blank to allow all users.'}>Allowed users</FieldLabel>
          <input placeholder={activeSetupProvider === 'whatsapp_business' ? '919999999999, 14155552671' : 'user_id_1, user_id_2'} value={readJsonArrayText(activeDraft.config, 'allowedUsers')} onChange={(event) => updateChannelDraft(activeSetupProvider, { config: setJsonArrayFromText(activeDraft.config, 'allowedUsers', event.target.value) })} />
        </label>
      ) : null}
    </>
  );
}
