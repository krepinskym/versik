import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';

const SessionContext = createContext<{
  session: Session | null; loading: boolean; recovery: boolean; signal?: AbortSignal;
  finishRecovery: () => void; signOut: () => Promise<boolean>;
}>({ session: null, loading: true, recovery: false, finishRecovery: () => {}, signOut: async () => false });

export function SessionProvider({children}: {children: ReactNode}) {
  const [state, setState] = useState({session: null as Session | null, loading: true, recovery: false, signal: undefined as AbortSignal | undefined});
  const identity = useRef<{ session: Session; controller: AbortController } | null>(null);
  const signingOut = useRef(false);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (signingOut.current) return;
      if (identity.current?.session.user.id !== session?.user.id) {
        identity.current?.controller.abort();
        identity.current = session ? { session, controller: new AbortController() } : null;
      } else if (identity.current && session) identity.current.session = session;
      const signal = identity.current?.controller.signal;
      setState(s => ({session, signal, loading: false, recovery: Boolean(session && (s.recovery || event === 'PASSWORD_RECOVERY'))}));
    });
    return () => {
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
    } catch { /* Recheck the active identity after a failed sign-out. */ }
    try {
      const {data, error} = await supabase.auth.getSession();
      const session = error ? null : data.session;
      if (session) identity.current = { session, controller: new AbortController() };
      setState({session, signal: identity.current?.controller.signal, loading: false, recovery: false});
    } catch {
      setState({session: null, signal: undefined, loading: false, recovery: false});
    } finally { signingOut.current = false; }
    return false;
  }, []);

  return <SessionContext.Provider value={{...state, signOut, finishRecovery: () => setState(s => ({...s, recovery: false}))}}>{children}</SessionContext.Provider>;
}
export const useSession = () => useContext(SessionContext);
