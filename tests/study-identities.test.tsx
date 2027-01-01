import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Session } from '@supabase/supabase-js';
import { SessionProvider, StudyProvider, useSession, useStudy } from '@/context/StudyContext';
import { DEFAULT_VERSES } from '@/data/defaultVerses';
import { guestBase, readGuestStudy, studyKey } from '@/services/guestStudy';
import { registerStudyAccount } from '@/services/studyRegistration';
import { emptySnapshot, mastery, modes, project, type Event, type Snapshot } from '@/lib/versik';

const api = vi.hoisted(() => ({ signUp: vi.fn(), signOut: vi.fn(), getSession: vi.fn(), subscribe: vi.fn(), rpc: vi.fn(), from: vi.fn(), readCache: vi.fn(), mergeCache: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {auth: { signUp: api.signUp, signOut: api.signOut, getSession: api.getSession, onAuthStateChange: api.subscribe }, rpc: api.rpc, from: api.from} }));
vi.mock('@/services/studyCache', async importOriginal => ({ ...await importOriginal<typeof import('@/services/studyCache')>(), readStudyCache: api.readCache, mergeStudyCache: api.mergeCache }));

const A = '1ee00000-0000-4000-8000-000000000001';
const B = '1ee00000-0000-4000-8000-000000000002';
const first = guestBase().verses[0];
const custom = { ...first, id: 'vlastni', reference: 'Vlastní verš' };
let current: Session | null;
let authEvent: (event: string, session: Session | null) => void;
let study: ReturnType<typeof useStudy>;
let remote: Map<string, Event[]>;
let intents: Map<string, string>;
let upload: (rows: (Event & {user_id: string})[], signal: AbortSignal) => Promise<{error: Error | null}>;

function Probe() {
  study = useStudy();
  const {signOut} = useSession();
  return <><output data-testid="library">{study.waiting ? 'loading' : study.data.verses.map(v => v.reference).join(', ')}</output><button onClick={() => void signOut()}>Odhlásit</button></>;
}
function WorkspaceProbe() {
  const {session, loading, signal} = useSession();
  return loading ? <span>Načítání relace</span> : <StudyProvider key={session?.user.id ?? 'guest'} userId={session?.user.id} ownerSignal={signal}><Probe/></StudyProvider>;
}
const open = () => render(<SessionProvider><WorkspaceProbe/></SessionProvider>);
const login = (id: string) => act(() => { current = { user: { id } } as Session; authEvent('SIGNED_IN', current); });
const library = () => screen.getByTestId('library').textContent;
const cloudLibrary = (owner: string, snapshot: Snapshot) => remote.set(owner, [{id: owner, occurred_at: '2025-01-01T00:00:00.000Z', kind: 'restore', payload: snapshot}]);

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  current = null; remote = new Map(); intents = new Map();
  upload = async () => ({error: null});
  api.subscribe.mockImplementation(callback => { authEvent = callback; callback('INITIAL_SESSION', current); return {data: {subscription: {unsubscribe: vi.fn()}}}; });
  api.getSession.mockResolvedValue({data: {session: current}, error: null});
  api.signOut.mockImplementation(async () => { current = null; authEvent('SIGNED_OUT', null); return {error: null}; });
  api.signUp.mockResolvedValue({data: {session: null}, error: null});
  api.readCache.mockResolvedValue({base: emptySnapshot(), remote: [], initialized: false});
  api.mergeCache.mockImplementation(async (_key, base, events) => ({base, remote: events, initialized: true}));
  api.rpc.mockImplementation((name: string, args: {p_user_id: string; p_snapshot: Snapshot}) => ({abortSignal: async () => {
    if (name === 'pending_study_registration') return {data: intents.get(args.p_user_id) ?? null, error: null};
    if (current?.user.id !== args.p_user_id || !intents.has(args.p_user_id)) return {data: false, error: new Error('Unauthorized')};
    cloudLibrary(args.p_user_id, args.p_snapshot);
    intents.delete(args.p_user_id);
    return {data: true, error: null};
  }}));
  api.from.mockImplementation((table: string) => {
    let owner = '';
    const query = {
      select: () => query, eq: (_column: string, value: string) => { owner = value; return query; },
      order: () => query, range: () => query, limit: () => query,
      abortSignal: () => table === 'profiles' ? {maybeSingle: async () => ({data: null, error: null})} : Promise.resolve({data: table === 'versik_events' ? remote.get(owner) ?? [] : [], error: null}),
      upsert: (rows: (Event & {user_id: string})[]) => ({abortSignal: (signal: AbortSignal) => upload(rows, signal)}),
    };
    return query;
  });
});
afterEach(cleanup);

it('A–C: new guests see six verses and keep edits, additions and deletions across remounts', () => {
  const firstMount = open();
  expect(study.data.verses.map(v => v.id)).toEqual(DEFAULT_VERSES.map(v => v.id));
  act(() => { expect(study.commit({kind:'save', payload:{verses:[{...first, reference:'Upravený odkaz'}], onlyExisting:true}})).toBe(true); });
  firstMount.unmount();
  const secondMount = open();
  expect(library()).toContain('Upravený odkaz');
  act(() => {
    study.commit({kind:'save', payload:{verses:[custom]}});
    study.commit({kind:'delete', payload:{id:DEFAULT_VERSES[1].id}});
  });
  secondMount.unmount();
  open();
  expect(study.data.verses).toHaveLength(6);
  expect(library()).toContain(custom.reference);
  expect(library()).not.toContain(DEFAULT_VERSES[1].reference);
  expect(api.from).not.toHaveBeenCalled();
});

it('D, E, I: transfers the exact signup snapshot after reload, including all four modes, despite retries and a lost response', async () => {
  const guest = open();
  act(() => {
    study.commit({kind:'save', payload:{verses:[{...first, text:'Upravený text', reference:'Upravený odkaz', translation:'B21', category:'Víra'},custom]}});
    study.commit({kind:'delete', payload:{id:DEFAULT_VERSES[1].id}});
    study.commit({kind:'settings', payload:{name:'Host před registrací', theme:'dark'}});
    for (const mode of modes) study.commit({kind:'answer', payload:{verseId:first.id, mode, score:100, day:'2025-01-01', lesson:'test'}});
  });
  const expected = readGuestStudy();
  await registerStudyAccount('a@example.com','secret1','https://versik.vercel.app/auth/callback');
  const originalHash = api.signUp.mock.calls[0][0].options.data.study_signup_hash;
  intents.set(A, originalHash);
  act(() => { study.commit({kind:'delete', payload:{id:custom.id}}); });
  await registerStudyAccount('a@example.com','secret1','https://versik.vercel.app/auth/callback');
  expect(api.signUp.mock.calls[1][0].options.data.study_signup_hash).not.toBe(originalHash);
  guest.unmount();
  api.rpc.mockImplementationOnce(() => ({abortSignal: async () => ({ data: originalHash, error: null })}));
  api.rpc.mockImplementationOnce((_name, args) => ({abortSignal: async () => {
    cloudLibrary(A, args.p_snapshot); intents.delete(A);
    return {data: null, error: new Error('Response interrupted after commit')};
  }}));
  const interrupted = open();
  login(A);
  await waitFor(() => expect(study.sync).toBe('error'));
  interrupted.unmount();
  open();
  await waitFor(() => expect(study.sync).toBe('ready'));
  expect(study.data).toEqual(expected);
  expect(mastery(study.data.verses[0])).toBe(3);
  expect(study.stats.exercises).toBe(4);
  expect(new Set(study.data.verses.map(v => v.id)).size).toBe(study.data.verses.length);
  expect(remote.get(A)).toHaveLength(1);
  expect(api.rpc.mock.calls.filter(([name]) => name === 'complete_study_registration')).toHaveLength(1);
});

it('F–H: logout cancels A, restores the guest library and on login B sees only B without importing the guest', async () => {
  cloudLibrary(A, {...emptySnapshot(), verses:[{...custom, reference:'Soukromý A'}]});
  cloudLibrary(B, {...emptySnapshot(), verses:[{...custom, reference:'Soukromý B'}]});
  open();
  act(() => { study.commit({kind:'save', payload:{verses:[custom]}}); });
  login(A);
  await waitFor(() => expect(library()).toBe('Soukromý A'));
  const staleCommit = study.commit;
  let release!: (result: {error: null}) => void;
  let outgoing: AbortSignal | undefined;
  upload = vi.fn((_rows, signal) => { outgoing = signal; return new Promise(resolve => { release = resolve; }); });
  act(() => { staleCommit({kind:'settings', payload:{name:'Pouze A'}}); });
  await waitFor(() => expect(outgoing).toBeDefined());
  fireEvent.click(screen.getByRole('button', {name:'Odhlásit'}));
  expect(outgoing!.aborted).toBe(true);
  await waitFor(() => expect(library()).toContain(custom.reference));
  expect(library()).not.toContain('Soukromý A');
  expect(staleCommit({kind:'delete', payload:{id:custom.id}})).toBe(false);
  login(B);
  await waitFor(() => expect(library()).toBe('Soukromý B'));
  await act(async () => { release({error:null}); });
  expect(library()).toBe('Soukromý B');
  expect(upload).toHaveBeenCalledTimes(1);
  expect(api.rpc.mock.calls.some(([name]) => name === 'complete_study_registration')).toBe(false);
  expect(project(emptySnapshot(), remote.get(B)!).verses[0].reference).toBe('Soukromý B');
  expect(readGuestStudy().verses.some(v => v.id === custom.id)).toBe(true);
  expect(Object.keys(localStorage).some(key => key.startsWith(`${studyKey(A)}event:`))).toBe(true);
});

it('keeps an entirely deleted guest library empty after reloading', () => {
  const guest = open();
  act(() => { for (const v of DEFAULT_VERSES) study.commit({kind:'delete', payload:{id:v.id}}); });
  guest.unmount();
  open();
  expect(study.data.verses).toEqual([]);
});
