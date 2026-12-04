import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { emailIdentityKey } from '../../../emailIdentity';

import type { EmailBindingResult } from '../../../../../../electron/api/endpoints/email-binding';
import type { ZohoEmail } from '../../../../../types';

type BindingState = EmailBindingResult | { status: 'loading' };

/** An exact-source read, isolated from the old folder/list snapshot. */
export function useEmailBinding(
  open: boolean,
  email: ZohoEmail | null,
  refresh: unknown,
  updates: unknown,
) {
  const key = open && email ? emailIdentityKey(email) : null;
  const token = useMemo(() => ({ key, refresh, updates }), [key, refresh, updates]);
  const currentToken = useRef<object | null>(null);
  useLayoutEffect(() => {
    currentToken.current = token;
    return () => {
      currentToken.current = null;
    };
  }, [token]);
  const isCurrent = () => currentToken.current === token;
  const [state, setState] = useState<{ token: object; result: BindingState } | null>(null);
  const accountId = email?.accountId;
  const folderId = email?.folderId;
  const messageId = email?.messageId;
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    void Promise.resolve()
      .then(() => {
        if (typeof window.electron.getEmailConversationBinding !== 'function') {
          return {
            status: 'error',
            message: 'Restart Cowork to load the updated email conversation lookup.',
          } as EmailBindingResult;
        }
        return window.electron.getEmailConversationBinding(
          accountId ?? '',
          folderId ?? '',
          messageId ?? '',
        );
      })
      .catch((): EmailBindingResult => ({
        status: 'error',
        message: 'Could not check the saved email conversation. Refresh to retry.',
      }))
      .then((result) => {
        if (!cancelled && currentToken.current === token) setState({ token, result });
      });
    return () => {
      cancelled = true;
    };
  }, [key, accountId, folderId, messageId, refresh, updates, token]);
  return {
    result: key && state?.token === token ? state.result : ({ status: 'loading' } as BindingState),
    isCurrent,
    token,
  };
}
