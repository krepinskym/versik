import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';

type SessionState = { session: Session | null; loading: boolean; recovery: boolean; signal?: AbortSignal };
type SessionContextValue = SessionState & { finishRecovery: () => void; signOut: () => Promise<boolean> };
const initialState: SessionState = { session: null, loading: true, recovery: false, signal: undefined };
const SessionContext = createContext<SessionContextValue>({ ...initialState, finishRecovery: () => {}, signOut: async () => false });

export function SessionProvider({children}: {children: ReactNode}) {
  const [state, setState] = useState<SessionState>(initialState);
  const identity = useRef<{ session: Session; controller: AbortController } | null>(null);
  const signingOut = useRef(false);

  useEffect(() => {
    let active = true;
    let eventVersion = 0;
    const applySession = (session: Session | null, recovery: boolean) => {
      if (!active || signingOut.current) return;
      if (identity.current?.session.user.id !== session?.user.id) {
        identity.current?.controller.abort();
        identity.current = session ? { session, controller: new AbortController() } : null;
      } else if (identity.current && session) {
        identity.current.session = session;
      }
      setState({session, signal: identity.current?.controller.signal, loading: false, recovery});
    };
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      eventVersion += 1;
      applySession(session, Boolean(session && event === 'PASSWORD_RECOVERY'));
    });

    void supabase.auth.getSession().then(({data: result, error}) => {
      if (!active || error) return;
      // INITIAL_SESSION normally arrives through the listener. This fallback closes
      // the refresh race when the listener and the first render finish out of order.
      if (eventVersion === 0) applySession(result.session, false);
    }).catch(() => {
      if (active && eventVersion === 0) applySession(null, false);
    });

    return () => {
      active = false;
      identity.current?.controller.abort();
      identity.current = null;
      data.subscription.unsubscribe();
    };
  }, []);

  const signOut = useCallback(async () => {
    if (signingOut.current) return false;
    signingOut.current = true;
    identity.current?.controller.abort();
    identity.current = null;
    setState({session: null, signal: undefined, loading: true, recovery: false});
    try {
      const {error} = await supabase.auth.signOut({scope: 'local'});
      if (!error) {
        signingOut.current = false;
        setState({session: null, signal: undefined, loading: false, recovery: false});
        return true;
      }
    } catch {
      // Re-read the active session below instead of leaving the app in a half-signed-out state.
    }
    try {
      const {data, error} = await supabase.auth.getSession();
      const session = error ? null : data.session;
      if (session) identity.current = { session, controller: new AbortController() };
      setState({session, signal: identity.current?.controller.signal, loading: false, recovery: false});
    } catch {
      setState({session: null, signal: undefined, loading: false, recovery: false});
    } finally {
      signingOut.current = false;
    }
    return false;
  }, []);

  return <SessionContext.Provider value={{...state, signOut, finishRecovery: () => setState(s => ({...s, recovery: false}))}}>{children}</SessionContext.Provider>;
}
export const useSession = () => useContext(SessionContext);
