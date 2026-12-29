import { useEffect, useMemo, useRef, useState } from 'react';
import { useWorkspaceApi } from '../api';
import type { LettaAgent } from '../types';
import { extractAgentList } from '../utils';

type SearchableAgentSelectProps = {
  agents: LettaAgent[];
  value: string;
  onChange: (agentId: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  required?: boolean;
  invalid?: boolean;
  disabled?: boolean;
  getAgentLabel?: (agent: LettaAgent) => string;
  connectionId?: string;
  ariaLabel?: string;
  searchMode?: 'remote' | 'local';
};

export function SearchableAgentSelect({
  agents,
  value,
  onChange,
  placeholder = 'Select an agent',
  searchPlaceholder = 'Search agents by name…',
  required = false,
  invalid = false,
  disabled = false,
  getAgentLabel = (agent) => agent.name || agent.id,
  connectionId,
  ariaLabel,
  searchMode = 'remote',
}: SearchableAgentSelectProps) {
  const { api } = useWorkspaceApi();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [openAbove, setOpenAbove] = useState(false);
  const [query, setQuery] = useState('');
  const [serverAgents, setServerAgents] = useState<LettaAgent[] | null>(null);
  const [searching, setSearching] = useState(false);

  const locallyFilteredAgents = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    if (!normalizedQuery) return agents;
    return agents.filter((agent) =>
      [agent.name, agent.id].some((field) => field?.toLocaleLowerCase().includes(normalizedQuery)),
    );
  }, [agents, query]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.composedPath()[0] as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setServerAgents(null);
      setSearching(false);
      return;
    }

    const normalizedQuery = query.trim();
    if (searchMode === 'local' || !normalizedQuery) {
      setServerAgents(null);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setServerAgents(null);
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const response = await api<unknown>(
          `/letta/agents?all=true&limit=100&queryText=${encodeURIComponent(normalizedQuery)}${connectionId ? `&connectionId=${encodeURIComponent(connectionId)}` : ''}`,
        );
        if (!cancelled) setServerAgents(extractAgentList(response));
      } catch {
        // Keep locally filtered results available if remote search fails.
        if (!cancelled) setServerAgents(null);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [connectionId, open, query, searchMode]);

  const matchingAgents = searchMode === 'remote' && query.trim() && serverAgents !== null ? serverAgents : locallyFilteredAgents;
  const selectedAgent = agents.find((agent) => agent.id === value)
    ?? (searchMode === 'remote' ? serverAgents?.find((agent) => agent.id === value) : undefined);

  function toggleOpen() {
    if (disabled) return;
    if (!open) {
      const rect = rootRef.current?.getBoundingClientRect();
      if (rect) {
        const spaceBelow = window.innerHeight - rect.bottom;
        setOpenAbove(spaceBelow < 300 && rect.top > spaceBelow);
      }
    }
    setOpen((current) => !current);
  }

  function chooseAgent(agent: LettaAgent) {
    onChange(agent.id);
    setOpen(false);
  }

  return (
    <div className="searchableAgentSelect" ref={rootRef}>
      <button
        type="button"
        className="searchableAgentSelectTrigger"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-required={required}
        aria-invalid={invalid}
        disabled={disabled}
        onClick={toggleOpen}
      >
        <span>{selectedAgent ? getAgentLabel(selectedAgent) : value || placeholder}</span>
        <span className={`searchableAgentSelectChevron${open ? ' open' : ''}`} aria-hidden="true">⌄</span>
      </button>

      {open && !disabled ? (
        <div className={`searchableAgentSelectMenu${openAbove ? ' openAbove' : ''}`}>
          <div className="searchableAgentSelectSearch">
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); rootRef.current?.querySelector('button')?.focus(); }
              }}
              placeholder={searchPlaceholder}
              aria-label="Search agents"
              autoFocus
            />
          </div>
          <div className="searchableAgentSelectResults" role="listbox" aria-label="Agents">
            {matchingAgents.length ? matchingAgents.map((agent) => (
              <button
                type="button"
                role="option"
                aria-selected={agent.id === value}
                className={`searchableAgentSelectOption${agent.id === value ? ' selected' : ''}`}
                key={agent.id}
                onClick={() => chooseAgent(agent)}
              >
                <strong>{getAgentLabel(agent)}</strong>
                <span>{agent.id}</span>
              </button>
            )) : (
              <div className="searchableAgentSelectEmpty">
                {searching ? 'Searching all agents…' : 'No matching agents'}
              </div>
            )}
          </div>
          {query.trim() && matchingAgents.length ? (
            <div className="searchableAgentSelectStatus">
              {searching
                ? 'Searching all agents…'
                : `${matchingAgents.length} matching agent${matchingAgents.length === 1 ? '' : 's'}`}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
