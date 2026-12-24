import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../../../store/useAppStore';
import { ConversationList } from './ConversationList';
import { AgentThumbnail } from './AgentThumbnail';
import { readConversationName } from '../../../utils/conversation-names';
import { hasFavoriteScope, MAX_FAVORITE_AGENTS, readAgentFavorites, writeAgentFavorites } from '../agent-favorites';
import {
  mergeNavigationChats,
  navigationAgents,
  NAVIGATION_PAGE_SIZE,
  readAgentRecency,
  readConversationPins,
  writeAgentRecency,
  writeConversationPins,
  MAX_PINNED_CONVERSATIONS,
  type AgentRecency,
  type NavigationAgent,
  type NavigationChat,
  type NavigationConversation,
} from '../navigation';
import './agent-workspace.css';

type Props = {
  connected: boolean;
  scopeKey: string;
  recencyScope?: string;
  suspended?: boolean;
  footer: ReactNode;
  onNewChat: (agentId?: string) => void;
  onDeleteSession: (id: string) => void;
  onResumeSession: (id: string) => void;
  onOpenMemory: (agentId: string) => void;
  onOpenSchedules: () => void;
  onOpenDashboard?: () => void;
  onOpenRemote: () => void;
  onOpenEmails: () => void;
  onOpenSettings?: () => void;
  onShowChat: () => void;
  onSelectedAgentChange: (agentId: string, name?: string) => void;
};
function Icon({ name }: { name: string }) {
  const paths: Record<string, ReactNode> = {
    dashboard: <><rect x='3' y='3' width='7' height='7' rx='1' /><rect x='14' y='3' width='7' height='4' rx='1' /><rect x='3' y='14' width='7' height='7' rx='1' /><rect x='14' y='11' width='7' height='10' rx='1' /></>,
    chats: <path d='M21 15a3 3 0 0 1-3 3H8l-5 3V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3Z' />,
    schedules: (
      <>
        <circle cx='12' cy='12' r='9' />
        <path d='M12 7v5l3 2' />
      </>
    ),
    remote: (
      <>
        <rect x='3' y='4' width='18' height='13' rx='2' />
        <path d='M8 21h8m-4-4v4' />
      </>
    ),
    emails: (
      <>
        <rect x='3' y='5' width='18' height='14' rx='2' />
        <path d='m3 6 9 7 9-7' />
      </>
    ),
    settings: (
      <>
        <circle cx='12' cy='12' r='3' />
        <path d='m9 3-.5 3-2 1-3-.5-1 3 2.5 2v2L2.5 16l2 2 3-1 2 1L11 21h3l1-3 2-1 3 1 2-3-2.5-2v-2L22 8l-2-2-3 1-2-1L14 3Z' />
      </>
    ),
    search: (
      <>
        <circle cx='10' cy='10' r='6' />
        <path d='m15 15 5 5' />
      </>
    ),
    plus: <path d='M12 5v14M5 12h14' />,
    star: <path d='m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9L12 3Z' />,
  };
  return (
    <svg
      viewBox='0 0 24 24'
      fill='none'
      stroke='currentColor'
      strokeWidth='1.7'
      strokeLinecap='round'
      strokeLinejoin='round'
      aria-hidden='true'
    >
      {paths[name]}
    </svg>
  );
}
export function AgentWorkspaceNavigation(props: Props) {
  const tokens = useAppStore(
    useShallow((state) =>
      Object.values(state.sessions)
        .map((s) =>
          JSON.stringify({
            id: s.id,
            title: s.title,
            status: s.status,
            agentId: s.agentId,
            agentName: s.agentName,
            createdAt: s.createdAt,
            updatedAt: s.updatedAt,
            lettaConnectionId: s.lettaConnectionId,
            model: s.model,
            ephemeralStatus: s.ephemeral?.status,
            errorDetails: s.ephemeral?.errorDetails,
          }),
        )
        .sort(),
    ),
  );
  const local = useMemo(() => tokens.map((t) => JSON.parse(t) as NavigationChat), [tokens]);
  const activeId = useAppStore((s) => s.activeSessionId),
    activeAgent = useAppStore((s) =>
      s.activeSessionId ? s.sessions[s.activeSessionId]?.agentId : undefined,
    );
  const newAgentId = useAppStore((s) => s.newConversationAgentId),
    setAgent = useAppStore((s) => s.setNewConversationAgentId);
  const pendingStart = useAppStore((s) => s.pendingStart),
    navigationDisabled = props.suspended || pendingStart;
  const selected = activeAgent ?? newAgentId;
  const [allChats, setAllChats] = useState(false),
    [agents, setAgents] = useState<NavigationAgent[]>([]),
    [remote, setRemote] = useState<NavigationConversation[]>([]),
    [remoteAgentId, setRemoteAgentId] = useState('');
  const [agentLoading, setAgentLoading] = useState(false),
    [chatLoading, setChatLoading] = useState(false),
    [agentError, setAgentError] = useState(''),
    [chatError, setChatError] = useState('');
  const [agentQuery, setAgentQuery] = useState(''),
    [chatQuery, setChatQuery] = useState(''),
    [searchOpen, setSearchOpen] = useState(false),
    [revision, setRevision] = useState(0);
  const [agentsLoaded, setAgentsLoaded] = useState(false);
  const [catalogScope, setCatalogScope] = useState('');
  const knownAgents = useRef(new Map<string, NavigationAgent>());
  let preferenceStorage: Storage | undefined;
  try {
    preferenceStorage = globalThis.localStorage;
  } catch {
    /* Private-mode storage can be unavailable. */
  }
  const recencyScope = props.recencyScope ?? props.scopeKey;
  const [favorites, setFavorites] = useState(() => ({
    scope: props.scopeKey,
    ids: readAgentFavorites(preferenceStorage, props.scopeKey),
    showOnly: false,
    notice: '',
  }));
  const favoritesInScope = favorites.scope === props.scopeKey;
  const showFavorites = favoritesInScope && favorites.showOnly;
  const favoriteIds = useMemo(() => new Set(favoritesInScope ? favorites.ids : []), [favoritesInScope, favorites.ids]);
  useEffect(() => {
    setFavorites({ scope: props.scopeKey, ids: readAgentFavorites(preferenceStorage, props.scopeKey), showOnly: false, notice: '' });
  }, [props.scopeKey, preferenceStorage]);
  const [agentUsage, setAgentUsage] = useState<AgentRecency>(() =>
    readAgentRecency(preferenceStorage, recencyScope),
  );
  const usageRef = useRef({ scope: recencyScope, values: agentUsage });
  const [pinState, setPinState] = useState(() => ({ scope: props.scopeKey, ids: readConversationPins(preferenceStorage, props.scopeKey) }));
  const [pinError, setPinError] = useState('');
  const pins = pinState.scope === props.scopeKey ? pinState.ids : [];
  useEffect(() => {
    setPinState({ scope: props.scopeKey, ids: readConversationPins(preferenceStorage, props.scopeKey) });
    setPinError('');
  }, [props.scopeKey, preferenceStorage]);
  const [agentLimit, setAgentLimit] = useState(NAVIGATION_PAGE_SIZE),
    [chatLimit, setChatLimit] = useState(NAVIGATION_PAGE_SIZE);
  useEffect(() => {
    let values =
      usageRef.current.scope === recencyScope
        ? usageRef.current.values
        : readAgentRecency(preferenceStorage, recencyScope);
    if (selected && !props.suspended && (!activeId || activeAgent))
      values = { ...values, [selected]: Date.now() };
    usageRef.current = { scope: recencyScope, values };
    setAgentUsage(values);
    if (selected && !props.suspended) writeAgentRecency(preferenceStorage, recencyScope, values);
  }, [selected, activeId, activeAgent, recencyScope, props.suspended]);
  useEffect(() => {
    setAgentLimit(NAVIGATION_PAGE_SIZE);
  }, [agentQuery, showFavorites]);
  useEffect(() => {
    setChatLimit(NAVIGATION_PAGE_SIZE);
  }, [selected, allChats, chatQuery]);
  useEffect(() => {
    if (activeId) setAllChats(!activeAgent);
  }, [activeId, activeAgent]);

  useEffect(() => {
    let current = true;
    if (!props.connected || props.suspended) return;
    setAgentLoading(true);
    setAgentError('');
    const timer = setTimeout(
      () => {
        void window.electron
          .listLettaAgents(agentQuery.trim(), undefined, false)
          .then((items) => {
            if (current) {
              if (!Array.isArray(items)) throw Error('Invalid agent response');
              setAgents(items);
              setAgentsLoaded(true);
              setCatalogScope(props.scopeKey);
              for (const item of items)
                if (item && typeof item.id === 'string') knownAgents.current.set(item.id, item);
            }
          })
          .catch(() => {
            if (current)
              setAgentError('Could not load agents.');
          })
          .finally(() => {
            if (current) setAgentLoading(false);
          });
      },
      agentQuery ? 250 : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [props.connected, props.suspended, props.scopeKey, agentQuery, revision]);
  useEffect(() => {
    let current = true;
    setChatError('');
    if (!selected || allChats || !props.connected || props.suspended) {
      setChatLoading(false);
      return;
    }
    setChatLoading(true);
    void window.electron
      .listLettaConversations(selected)
      .then((items) => {
        if (current) {
          setRemote(items ?? []);
          setRemoteAgentId(selected);
        }
      })
      .catch(() => {
        if (current)
          setChatError('Could not load all conversations. Cached chats remain available.');
      })
      .finally(() => {
        if (current) setChatLoading(false);
      });
    return () => {
      current = false;
    };
  }, [selected, allChats, props.connected, props.suspended, props.scopeKey, revision]);
  useEffect(() => {
    setChatQuery('');
  }, [selected, allChats]);
  const available = useMemo(
    () =>
      navigationAgents(
        agentsLoaded ? agents : [],
        local,
        usageRef.current.scope === recencyScope ? agentUsage : {},
        selected,
      ),
    [agents, local, agentUsage, selected, recencyScope, agentsLoaded],
  );
  const catalogIds = useMemo(() => new Set(agents.map(item => item.id)), [agents]);
  const catalogIsCurrent = props.connected && !props.suspended && catalogScope === props.scopeKey;
  const filteredAgents = available.filter(
    (a) =>
      (!showFavorites || (catalogIsCurrent && catalogIds.has(a.id) && favoriteIds.has(a.id))) &&
      (!agentQuery.trim() || `${a.name} ${a.id} ${a.description ?? ''}`
        .toLowerCase()
        .includes(agentQuery.trim().toLowerCase())),
  );
  const chats = useMemo(
    () =>
      mergeNavigationChats(
        allChats || remoteAgentId !== selected ? [] : remote,
        local,
        allChats ? undefined : selected || undefined,
      ).map(chat => ({ ...chat, title: readConversationName(props.scopeKey, chat.id) ?? chat.title })),
    [allChats, remote, remoteAgentId, local, selected, props.scopeKey],
  );
  const matching = chats.filter(
    (c) =>
      !chatQuery.trim() ||
      `${c.title} ${c.id}`.toLowerCase().includes(chatQuery.trim().toLowerCase()),
  );
  const matchingById = new Map(matching.map(chat => [chat.id, chat]));
  const pinnedChats = pins.flatMap(id => {
    const chat = matchingById.get(id);
    return chat ? [chat] : [];
  });
  const visible = matching.filter(chat => !pins.includes(chat.id));
  const togglePin = (id: string) => {
    if (props.suspended || !props.scopeKey || props.scopeKey === ':' || !chats.some(chat => chat.id === id)) return;
    const next = pins.includes(id) ? pins.filter(pin => pin !== id) : [id, ...pins];
    if (next.length > MAX_PINNED_CONVERSATIONS) {
      setPinError(`Unpin a conversation before adding another (${MAX_PINNED_CONVERSATIONS} maximum).`);
      return;
    }
    setPinError('');
    setPinState({ scope: props.scopeKey, ids: next });
    writeConversationPins(preferenceStorage, props.scopeKey, next);
  };
  const agent = available.find((a) => a.id === selected) ?? knownAgents.current.get(selected),
    title = allChats
      ? 'All conversations'
      : agent?.name || (selected ? 'Selected agent' : 'Choose an agent');
  const canUseFavorites = hasFavoriteScope(props.scopeKey) && favoritesInScope;
  const canFavoriteAgent = canUseFavorites && !allChats && catalogIsCurrent && catalogIds.has(selected);
  const selectedIsFavorite = favoriteIds.has(selected);
  const toggleFavorite = () => {
    if (!canFavoriteAgent || navigationDisabled) return;
    if (!selectedIsFavorite && favorites.ids.length >= MAX_FAVORITE_AGENTS) {
      setFavorites({ ...favorites, notice: `Remove a favorite before adding more (limit: ${MAX_FAVORITE_AGENTS}).` });
      return;
    }
    const ids = selectedIsFavorite ? favorites.ids.filter(id => id !== selected) : [...favorites.ids, selected];
    const saved = writeAgentFavorites(preferenceStorage, props.scopeKey, ids);
    setFavorites({ ...favorites, ids, notice: saved ? '' : 'Favorites could not be saved on this computer.' });
  };
  const setShowFavorites = (showOnly: boolean) => {
    if (!canUseFavorites || navigationDisabled) return;
    setAgentQuery('');
    setAgentLimit(NAVIGATION_PAGE_SIZE);
    setFavorites({ ...favorites, showOnly });
  };
  useEffect(() => {
    props.onSelectedAgentChange(selected, agent?.name);
  }, [selected, agent?.name, props.onSelectedAgentChange]);
  const selectAgent = (id: string) => {
    if (navigationDisabled) return;
    setAllChats(false);
    setAgent(id);
    useAppStore.getState().setActiveSessionId(null, false);
    props.onShowChat();
  };
  const openChat = (id: string) => {
    if (navigationDisabled) return;
    const item = chats.find((c) => c.id === id);
    if (!item) return;
    useAppStore.getState().openExistingConversation({
      id: item.id,
      title: item.title,
      agentId: item.agentId,
      model: item.model,
      lettaConnectionId: item.lettaConnectionId,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    });
    props.onShowChat();
  };
  const action = (name: string, icon: string, onClick: () => void, disabled = false) => (
    <button
      type='button'
      className='agent-nav-action'
      onClick={onClick}
      disabled={disabled || navigationDisabled}
    >
      <Icon name={icon} />
      <span>{name}</span>
    </button>
  );
  return (
    <div className='agentWorkspaceShell'>
      <nav className='agentRail' aria-label='Agents'>
        <button
          type='button'
          className='agentRailHome'
          aria-label='All conversations'
          aria-pressed={allChats}
          title='All conversations'
          onClick={() => setAllChats(true)}
          disabled={navigationDisabled}
        >
          <Icon name='chats' />
        </button>
        <button
          type='button'
          className='agentRailSearch'
          aria-label='Find agents'
          title='Find agents'
          onClick={() => {
            if (searchOpen) setAgentQuery('');
            setSearchOpen((v) => !v);
          }}
        >
          <Icon name='search' />
        </button>
        {canUseFavorites && <button
          type='button'
          className='agentRailFavorites'
          aria-label='Favorite agents'
          aria-pressed={showFavorites}
          title={showFavorites ? 'Show all agents' : 'Show favorite agents'}
          onClick={() => setShowFavorites(!showFavorites)}
          disabled={navigationDisabled}
        >
          <Icon name='star' />
        </button>}
        <div className='agentRailList'>
          {filteredAgents.slice(0, agentLimit).map((a) => (
            <button
              type='button'
              key={a.id}
              className='agentRailItem'
              aria-label={`Select agent ${a.name}`}
              aria-pressed={!allChats && selected === a.id}
              title={a.name}
              onClick={() => selectAgent(a.id)}
              disabled={navigationDisabled}
            >
              <AgentThumbnail key={JSON.stringify([props.scopeKey, a.id])} agentId={a.id} name={a.name}
                load={!props.suspended && props.connected && catalogScope === props.scopeKey && catalogIds.has(a.id)} revision={revision} />
            </button>
          ))}
          {filteredAgents.length > agentLimit ? (
            <button
              type='button'
              className='agentRailLoadMore'
              aria-label='Load more agents'
              title={`Load next ${Math.min(NAVIGATION_PAGE_SIZE, filteredAgents.length - agentLimit)} agents (${filteredAgents.length - agentLimit} remaining)`}
              onClick={() => setAgentLimit((n) => n + NAVIGATION_PAGE_SIZE)}
            >
              <span aria-hidden='true'>
                +{Math.min(NAVIGATION_PAGE_SIZE, filteredAgents.length - agentLimit)}
              </span>
            </button>
          ) : null}
        </div>
        <button
          type='button'
          className='agentRailSettings'
          aria-label='Settings'
          title='Settings'
          disabled={navigationDisabled}
          onClick={props.onOpenSettings}
        >
          <Icon name='settings' />
        </button>
      </nav>
      <aside className='agentConversationPanel' aria-label='Conversations'>
        <div className='agentPanelHeader'>
          <h2 title={title}>{title}</h2>
          {canFavoriteAgent && <button
            type='button'
            className='agentFavoriteToggle'
            aria-label={`Favorite ${agent?.name ?? 'selected agent'}`}
            aria-pressed={selectedIsFavorite}
            title={selectedIsFavorite ? 'Remove from favorites' : 'Add to favorites'}
            onClick={toggleFavorite}
            disabled={navigationDisabled}
          >
            <Icon name='star' />
          </button>}
          <button
            type='button'
            aria-label='Agent and workspace settings'
            disabled={navigationDisabled}
            onClick={props.onOpenSettings}
          >
            ···
          </button>
        </div>
        {searchOpen ? (
          <label className='agentNavSearch'>
            <span className='sr-only'>Search agents</span>
            <input
              autoFocus
              type='search'
              placeholder='Find an agent…'
              value={agentQuery}
              onChange={(e) => setAgentQuery(e.target.value)}
            />
          </label>
        ) : null}
        <div className='agentNavFeedback'>
          {agentLoading ? (
            <span role='status'>Loading agents…</span>
          ) : agentError ? (
            <span role='alert'>
              {agentError} <button onClick={() => setRevision((v) => v + 1)}>Retry</button>
            </span>
          ) : showFavorites && !filteredAgents.length ? (
            <span role='status'>
              {!catalogIsCurrent ? 'Connect to view favorite agents. ' : agentQuery.trim() ? 'No matching favorites. ' : favoriteIds.size ? 'No saved favorites are available in this catalog. ' : 'No favorite agents yet. '}
              <button type='button' onClick={() => setShowFavorites(false)} disabled={navigationDisabled}>Browse all agents</button>
            </span>
          ) : !available.length ? (
            <span>No agents available.</span>
          ) : null}
          {favoritesInScope && favorites.notice && <span role='alert'>{favorites.notice}</span>}
        </div>
        <nav className='agentActions' aria-label='Workspace navigation'>
          {action('Dashboards', 'dashboard', () => props.onOpenDashboard?.())}
          {action('Schedules', 'schedules', props.onOpenSchedules)}
          {action('Remote Access', 'remote', props.onOpenRemote)}
          {action('Emails', 'emails', props.onOpenEmails)}
          <button
            type='button'
            className='agent-nav-action agentNewChat'
            onClick={() => {
              setAllChats(false);
              if (selected) setAgent(selected);
              props.onNewChat(selected || undefined);
            }}
            disabled={!props.connected || navigationDisabled}
          >
            <Icon name='plus' />
            <span>New chat</span>
          </button>
        </nav>
        <div className='agentChatHeading'>
          <span>Chats</span>
          <span>{chats.length}</span>
          <button
            type='button'
            aria-label='Refresh agents and conversations'
            onClick={() => setRevision((v) => v + 1)}
            disabled={navigationDisabled}
          >
            ↻
          </button>
        </div>
        <label className='agentNavSearch'>
          <span className='sr-only'>Search conversations</span>
          <input
            type='search'
            placeholder='Search conversations…'
            value={chatQuery}
            onChange={(e) => setChatQuery(e.target.value)}
          />
        </label>
        <div className='agentChatList'>
          {chatLoading ? (
            <p role='status' className='agentNavFeedback'>
              Loading conversations…
            </p>
          ) : null}
          {chatError ? (
            <p role='alert' className='agentNavFeedback'>
              {chatError} <button onClick={() => setRevision((v) => v + 1)}>Retry</button>
            </p>
          ) : null}
          {pinError && <p role='alert' className='agentNavFeedback'>{pinError}</p>}
          <ConversationList
            sessions={[...pinnedChats, ...visible.slice(0, chatLimit)]}
            activeSessionId={activeId}
            onSelectSession={openChat}
            onDeleteSession={props.onDeleteSession}
            onResumeSession={props.onResumeSession}
            onRenameSession={(id, text) => useAppStore.getState().renameSession(id, text, props.scopeKey)}
            canManageSession={(chat) => Boolean(useAppStore.getState().sessions[chat.id])}
            isPinned={id => pins.includes(id)}
            onTogglePin={props.scopeKey && props.scopeKey !== ':' && !props.suspended ? togglePin : undefined}
            maxVisible={Number.MAX_SAFE_INTEGER}
            emptyMessage={
              selected || allChats
                ? 'No conversations found.'
                : 'Choose an agent to browse its conversations.'
            }
          />
          {visible.length > chatLimit ? (
            <button
              type='button'
              className='agentLoadMoreChats'
              onClick={() => setChatLimit((n) => n + NAVIGATION_PAGE_SIZE)}
            >
              Load more conversations <span>({visible.length - chatLimit} remaining)</span>
            </button>
          ) : null}
        </div>
        <div className='agentAccountFooter'>{props.footer}</div>
      </aside>
    </div>
  );
}
