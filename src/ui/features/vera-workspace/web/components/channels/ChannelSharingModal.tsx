import { useCallback, useEffect, useMemo, useState } from 'react';
import { useWorkspaceApi } from '../../api';
import type { Channel, ChannelShare, OrganizationUser } from '../../types';
import { FormValidationSummary } from '../FormValidationSummary';

type ChannelSharingModalProps = {
  channel: Channel;
  onClose: () => void;
  onChanged: () => Promise<void> | void;
};

export function ChannelSharingModal({ channel, onClose, onChanged }: ChannelSharingModalProps) {
  const { api } = useWorkspaceApi();
  const [shares, setShares] = useState<ChannelShare[]>([]);
  const [users, setUsers] = useState<OrganizationUser[]>([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  const sharedUserIds = useMemo(
    () => new Set(shares.filter((share) => share.isActive).map((share) => share.sharedWithUserId)),
    [shares],
  );

  const availableUsers = useMemo(
    () => users.filter((user) => user.isActive !== false && user.id !== channel.createdByUserId && !sharedUserIds.has(user.id)),
    [channel.createdByUserId, sharedUserIds, users],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [shareList, userList] = await Promise.all([
        api<ChannelShare[]>(`/channels/${channel.id}/shares`),
        api<OrganizationUser[]>('/users/organization'),
      ]);
      setShares(shareList);
      setUsers(userList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load sharing settings');
    } finally {
      setLoading(false);
    }
  }, [channel.id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function shareChannel() {
    const errors: string[] = [];
    if (!selectedUserId) errors.push('Select a user to share this channel with.');
    else if (!availableUsers.some((user) => user.id === selectedUserId)) errors.push('Select an available active user.');
    setValidationErrors(errors);
    if (errors.length) return;

    setSaving(true);
    setError(null);
    try {
      await api<ChannelShare>(`/channels/${channel.id}/shares`, {
        method: 'POST',
        body: JSON.stringify({ userId: selectedUserId, permission: 'read' }),
      });
      setSelectedUserId('');
      await load();
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to share channel');
    } finally {
      setSaving(false);
    }
  }

  async function revokeShare(shareId: string) {
    if (!confirm('Revoke access for this user?')) return;
    setSaving(true);
    setError(null);
    try {
      await api<ChannelShare>(`/channels/${channel.id}/shares/${shareId}`, { method: 'DELETE' });
      await load();
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke channel access');
    } finally {
      setSaving(false);
    }
  }

  const activeShares = shares.filter((share) => share.isActive);

  return (
    <div className="modalBackdrop">
      <div className="channelModal compactModal">
        <div className="modalHeader">
          <div>
            <p className="eyebrow">Channel sharing</p>
            <h2>Share {channel.name}</h2>
          </div>
          <button className="ghostButton" onClick={onClose}>×</button>
        </div>

        {error ? <div className="errorBox">{error}</div> : null}

        <div className="modalBody">
          <FormValidationSummary errors={validationErrors} title="Fix the sharing details" />
          {loading ? (
            <p className="muted">Loading sharing settings...</p>
          ) : (
            <div className="formStack">
            <label>
              Add read access
              <div className="inlineControls">
                <select value={selectedUserId} required aria-invalid={validationErrors.length > 0 && !selectedUserId} onChange={(event) => { setSelectedUserId(event.target.value); setValidationErrors([]); }}>
                  <option value="">Select a user...</option>
                  {availableUsers.map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.email || [user.firstName, user.lastName].filter(Boolean).join(' ') || user.id}
                    </option>
                  ))}
                </select>
                <button className="primarySmall" onClick={shareChannel} disabled={saving}>Share</button>
              </div>
              <small>Shared users can read this channel. For a private WhatsApp account, a shared user whose Vera profile matches the sender can also message its agent and receive replies. Credentials remain owned by the channel owner.</small>
            </label>

            <section>
              <h3>Current shares</h3>
              {!activeShares.length ? <p className="muted">Not shared with anyone yet.</p> : null}
              {activeShares.map((share) => (
                <article className="existingChannel slimChannel" key={share.id}>
                  <div className="channelInfo">
                    <h4>{share.sharedWithUserEmail || share.sharedWithUserId}</h4>
                    <p>{share.permission} access</p>
                  </div>
                  <button className="dangerButton" onClick={() => revokeShare(share.id)} disabled={saving}>Revoke</button>
                </article>
              ))}
            </section>
            </div>
          )}
        </div>

        <div className="modalFooter">
          <button className="secondaryButton" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
