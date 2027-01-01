import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Session } from '@supabase/supabase-js';
import { SessionProvider, StudyProvider, useSession, useStudy } from '@/context/StudyContext';
import { DEFAULT_VERSES } from '@/data/defaultVerses';

const api = vi.hoisted(() => ({subscribe: vi.fn(), getSession: vi.fn(), signOut: vi.fn(), from: vi.fn(), rpc: vi.fn(), readCache: vi.fn(), mergeCache: vi.fn()}));
vi.mock('@/integrations/supabase/client', () => ({supabase: {auth: {...api, onAuthStateChange: api.subscribe}, from: api.from, rpc: api.rpc}}));
vi.mock('@/services/studyCache', async importOriginal => ({...await importOriginal<typeof import('@/services/studyCache')>(), readStudyCache: api.readCache, mergeStudyCache: api.mergeCache}));

let current: Session | null = null;
let authEvent: (event: string, session: Session | null) => void;
let study: ReturnType<typeof useStudy>;

function Probe() {
  study = useStudy();
  const {signOut} = useSession();
  return <><output data-testid="library">{study.data.verses.map(v => v.reference).join('|')}</output><button onClick={() => void signOut()}>Odhlásit</button></>;
}
function AppProbe() {
  const {session, loading, signal} = useSession();
  return loading ? <span>Načítání</span> : <StudyProvider key={session?.user.id ?? 'guest'} userId={session?.user.id} ownerSignal={signal}><Probe/></StudyProvider>;
}

beforeEach(() => {
  cleanup(); localStorage.clear(); current = null;
  api.subscribe.mockImplementation(callback => { authEvent = callback; callback('INITIAL_SESSION', current); return {data: {subscription: {unsubscribe: vi.fn()}}}; });
  api.getSession.mockResolvedValue({data: {session: current}, error: null});
  api.signOut.mockImplementation(async () => { current = null; authEvent('SIGNED_OUT', null); return {error: null}; });
  api.from.mockImplementation(() => { const query = {select: () => query, eq: () => query, order: () => query, range: () => query, limit: () => query, abortSignal: () => ({maybeSingle: async () => ({data: null, error: null})})}; return query; });
  api.rpc.mockImplementation(() => ({abortSignal: async () => ({data: null, error: null})}));
  api.readCache.mockResolvedValue({base: {verses: [], answers: [], settings: {name: '', sound: false, motion: true, theme: 'system', goal: 30}, prior: {xp: 0, best: 0, hearts: 5, refill: null, heartPracticeCorrect: 0, days: {}, modes: {}}}, remote: [], initialized: true});
  api.mergeCache.mockImplementation(async (_key: string, base: unknown, remote: unknown[]) => ({base, remote, initialized: true}));
});
afterEach(cleanup);

it('keeps the host library functional after logout, F5-style remount, and repeated refreshes', async () => {
  const first = render(<SessionProvider><AppProbe/></SessionProvider>);
  await waitFor(() => expect(screen.getByTestId('library')).toBeInTheDocument());
  await waitFor(() => expect(study.commit({kind: 'save', payload: {verses: [{...DEFAULT_VERSES[0], reference: 'Host po odhlášení', createdAt: '2000-01-01T00:00:00.000Z', lastPracticedAt: null}], onlyExisting: true}}, '11111111-1111-4111-8111-111111111111')).toBe(true));
  act(() => { current = {user: {id: 'account-a'}} as Session; authEvent('SIGNED_IN', current); });
  await waitFor(() => expect(screen.getByTestId('library')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', {name: 'Odhlásit'}));
  await waitFor(() => expect(screen.getByTestId('library')).toHaveTextContent('Host po odhlášení'));
  first.unmount();
  for (let refresh = 0; refresh < 3; refresh += 1) {
    render(<SessionProvider><AppProbe/></SessionProvider>);
    await waitFor(() => expect(screen.getByTestId('library')).toHaveTextContent('Host po odhlášení'));
    cleanup();
  }
});
