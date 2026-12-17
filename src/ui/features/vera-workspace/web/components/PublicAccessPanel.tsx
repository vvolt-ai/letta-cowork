import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { useWorkspaceApi } from '../api';
import type { LettaAgent } from '../types'
import { SearchableMultiSelect } from './SearchableMultiSelect'
import { SearchableAgentSelect } from './SearchableAgentSelect'
export type PublicAccessKind = 'channels' | 'mcp' | 'secrets'
export type PublicAccessPolicy = {
  enabled: boolean
  developmentToolsEnabled?: boolean
  useConnectorConfiguration?: boolean
  agentId?: string
  contextApproved?: boolean
  capabilitiesReviewed?: boolean
  channelIds?: string[]
  connectorIds?: string[]
  toolNames?: string[]
  credentialSecretId?: string
  credentialPrefix?: '' | 'Bearer '
  argumentPolicy?: Record<string, { allowedKeys: string[]; fixed: Record<string, unknown> }>
}
type Resource = {
  id: string
  name: string
  authMode?: string
  needsReview?: boolean
  policy: PublicAccessPolicy
  tools?: { name: string }[]
}
type Inventory = Record<PublicAccessKind, Resource[]>
export interface PublicAccessFormHandle {
  validate: (creating?: boolean) => string[]
  beforeResourceSave: (resourceId?: string) => Promise<void>
  save: (resourceId: string) => Promise<void>
}
type Props = { kind: PublicAccessKind; resourceId?: string; agents?: LettaAgent[]; authMode?: string; disabled?: boolean }
/** Inline metadata-only fields; the enclosing resource form owns the only Save action. */
export const PublicAccessFields = forwardRef<PublicAccessFormHandle, Props>(function PublicAccessFields(
  { kind, resourceId, agents = [], authMode, disabled = false },
  ref,
) {
  const { api } = useWorkspaceApi();
  const [inventory, setInventory] = useState<Inventory>(),
    [policy, setPolicyState] = useState<PublicAccessPolicy>({ enabled: false }),
    [loading, setLoading] = useState(true),
    [message, setMessage] = useState('')
  const dirty = useRef(false),
    alive = useRef(true),
    epoch = useRef(0)
  const selected = inventory?.[kind].find(row => row.id === resourceId)
  const setPolicy: Dispatch<SetStateAction<PublicAccessPolicy>> = change => {
    dirty.current = true
    setPolicyState(change)
  }
  const load = async () => {
    const request = ++epoch.current
    setLoading(true)
    setMessage('')
    try {
      const data = await api<Inventory>('/public-access')
      if (!data || !(['channels', 'mcp', 'secrets'] as const).every(key => Array.isArray(data[key])))
        throw new Error('Public-access settings are unavailable. Existing grants will remain unchanged.')
      if (!alive.current || request !== epoch.current) return
      setInventory(data)
      const row = data[kind].find(item => item.id === resourceId)
      if (!dirty.current) {
        setPolicyState(
          row?.needsReview
            ? { ...row.policy, ...(kind === 'channels' ? { contextApproved: false } : { capabilitiesReviewed: false }) }
            : (row?.policy ?? { enabled: false }),
        )
      }
    } catch (error) {
      if (alive.current && request === epoch.current)
        setMessage(error instanceof Error ? error.message : 'Public access could not be loaded. Existing grants will not be changed.')
    } finally {
      if (alive.current && request === epoch.current) setLoading(false)
    }
  }
  useEffect(() => {
    alive.current = true
    void load()
    return () => {
      alive.current = false
      epoch.current++
    }
  }, [kind, resourceId])
  const payload = (): PublicAccessPolicy =>
    kind === 'mcp' ? { enabled: policy.enabled, channelIds: policy.channelIds ?? [], useConnectorConfiguration: true } : { ...policy }
  const validate = (_creating = false) => {
    if (!dirty.current) return []
    if (!inventory) return ['Wait for public-access settings to load, or leave them unchanged.']
    if (!policy.enabled) return []
    const errors: string[] = []
    if (kind === 'channels' && (!policy.agentId || !policy.contextApproved))
      errors.push('Select and approve the public-facing agent context.')
    if (kind !== 'channels' && !policy.channelIds?.length) errors.push('Select the public channels allowed to use this resource.')
    if (kind === 'secrets' && !policy.connectorIds?.length) errors.push('Bind the public credential to explicit MCP connectors.')
    if (kind === 'mcp') {
      if ((authMode ?? selected?.authMode) === 'oauth') errors.push('Personal OAuth cannot be used publicly.')
    }
    return errors
  }
  const put = async (id: string, value: PublicAccessPolicy) =>
    api<{ policy: PublicAccessPolicy }>(
      `/public-access/${kind}/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(value) },
      false,
    )
  useImperativeHandle(ref, () => ({
    validate,
    beforeResourceSave: async id => {
      // Revoke the old grant before changing values/configuration or narrowing bindings.
      // If the resource save fails, it stays safely disabled; desired edits remain pending.
      if (id && dirty.current) {
        await put(id, { enabled: false })
        if (!policy.enabled) dirty.current = false
      }
    },
    save: async id => {
      if (!dirty.current) return
      const errors = validate(false)
      if (errors.length) throw Error(`Resource saved; public access was not enabled. ${errors.join(' ')}`)
      try {
        const result = await put(id, payload())
        if (alive.current) {
          epoch.current++
          dirty.current = false
          setLoading(false)
          setPolicyState(result.policy)
          setMessage('')
        }
      } catch (error) {
        throw Error(
          `Resource saved, but public-access settings were not saved. Retry updates this existing resource. ${error instanceof Error ? error.message : ''}`,
        )
      }
    },
  }))
  const multiple = (label: string, rows: { id: string; name: string }[], values: string[], change: (ids: string[]) => void) => (
    <div className="agentAccessField">
      <strong>{label}</strong>
      <SearchableMultiSelect
        ariaLabel={label}
        options={rows.map(row => ({ value: row.id, label: row.name }))}
        value={values}
        onChange={change}
        placeholder={`Select ${label.toLowerCase()}…`}
        searchPlaceholder={`Search ${label.toLowerCase()}…`}
        disabled={disabled || loading || !inventory || Boolean(resourceId && !selected)}
      />
    </div>
  )
  return (
    <fieldset className="inlinePublicAccess" disabled={disabled || loading || !inventory || Boolean(resourceId && !selected)}>
      <legend>Public access</legend>
      {message ? <p role="status">{message}</p> : null}
      {loading ? <p role="status">Loading public-access settings…</p> : null}
      <label className="checkboxLabel">
        <input type="checkbox" checked={policy.enabled} onChange={event => setPolicy(p => ({ ...p, enabled: event.target.checked }))} />
        {kind === 'channels' ? 'Allow public access to this channel' : 'Allow use by public-channel agents'}
      </label>
      <small>Off by default. Only an organization owner/admin can change this; existing permissions remain enforced.</small>
      {policy.enabled ? (
        <>
          <div className="helpBox">
            Public users may see the approved agent context and tool output. Secrets remain server-side; this does not grant a human
            identity or private tools.
          </div>
          {selected?.needsReview ? (
            <p role="alert">Configuration changed. Review and acknowledge the public scope again before saving.</p>
          ) : null}
          {kind === 'channels' ? (
            <>
              <div className="agentAccessField">
                <strong>Public-facing agent</strong>
                <SearchableAgentSelect
                  ariaLabel="Public-facing agent"
                  agents={agents}
                  value={policy.agentId ?? ''}
                  onChange={agentId => setPolicy(p => ({ ...p, agentId, contextApproved: false }))}
                  placeholder="Choose an approved public agent"
                  disabled={disabled || loading || !inventory}
                />
              </div>
              <label>
                Public agent ID
                <input
                  aria-label="Public agent ID"
                  value={policy.agentId ?? ''}
                  onChange={event => setPolicy(p => ({ ...p, agentId: event.target.value.trim(), contextApproved: false }))}
                />
              </label>
              <label className="checkboxLabel">
                <input
                  type="checkbox"
                  checked={policy.contextApproved === true}
                  onChange={event => setPolicy(p => ({ ...p, contextApproved: event.target.checked }))}
                />
                I approve this public-facing agent's context and memory for this audience.
              </label>
              <label className="checkboxLabel">
                <input
                  type="checkbox"
                  checked={policy.developmentToolsEnabled === true}
                  onChange={event => setPolicy(p => ({ ...p, developmentToolsEnabled: event.target.checked }))}
                />
                Allow sandboxed default development tools (no remote access)
              </label>
              <small>
                Bash, local Git, file editing and document utilities run only in an isolated public workspace. No host files, private
                repositories, credentials or network access. Requires the hardened public sandbox runtime; there is no host fallback.
              </small>
              <small>
                Use a dedicated public agent. The selected Letta account, or the default organization account, is used. Pairing, allowlists
                and reply rules still apply.
              </small>
            </>
          ) : null}
          {kind !== 'channels'
            ? multiple('Allowed public channels', inventory?.channels ?? [], policy.channelIds ?? [], channelIds =>
                setPolicy(p => ({ ...p, channelIds })),
              )
            : null}
          {kind === 'secrets' ? (
            <>
              {multiple('Approved MCP connectors', inventory?.mcp ?? [], policy.connectorIds ?? [], connectorIds =>
                setPolicy(p => ({ ...p, connectorIds })),
              )}
              <small>Only broker use is granted. The value is never made readable or injected into public worker environments.</small>
            </>
          ) : null}
          {kind === 'mcp' ? (
            <>
              {(authMode ?? selected?.authMode) === 'oauth' ? <p role="alert">Personal OAuth is not supported for public use.</p> : null}
              <small>
                Uses this connector's existing saved authentication and discovered tool schemas server-side. No extra secret binding,
                credential copy or argument-policy JSON is required. Currently enabled public-safe read tools are shared with the selected
                channels; remote access and email delivery remain blocked. Newly discovered tools require an explicit sharing save.
              </small>
              <small>
                Sharing exposes the approved tools' data to this public audience. Ensure this connector's document corpus and provider
                permissions are appropriate. Secret values are never returned or injected into public worker environments.
              </small>
            </>
          ) : null}
        </>
      ) : null}
    </fieldset>
  )
})
