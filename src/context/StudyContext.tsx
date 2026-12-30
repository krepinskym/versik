import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { emptyCache, mergeStudyCache, parseEvents, readStudyCache } from '@/services/studyCache';
import { dayKey, emptySnapshot, eventSchema, metrics, project, snapshotSchema, verseSchema, type Change, type Event, type Snapshot } from '@/lib/versik';

const SessionContext = createContext<{session: Session | null; loading: boolean; recovery: boolean; finishRecovery: () => void}>({ session: null, loading: true, recovery: false, finishRecovery: () => {} });
export function SessionProvider({children}: {children: ReactNode}) {
  const [state, setState] = useState({session: null as Session | null, loading: true, recovery: false});
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      setState(s => ({session, loading: false, recovery: Boolean(session && (s.recovery || event === 'PASSWORD_RECOVERY'))}));
    });
    return () => data.subscription.unsubscribe();
  }, []);
  return <SessionContext.Provider value={{...state, finishRecovery: () => setState(s => ({...s, recovery: false}))}}>{children}</SessionContext.Provider>;
}
export const useSession = () => useContext(SessionContext);

const read = (key: string): unknown => { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; } };
function pending(key: string) {
  const found: Event[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(`${key}event:`)) { const e = eventSchema.safeParse(read(k)); if (e.success) found.push(e.data); }
    }
  } catch { /* Storage access can be blocked by the browser. */ }
  return found;
}
async function legacy(userId: string): Promise<Snapshot> {
  const base = emptySnapshot();
  const {data: p, error} = await supabase.from('profiles').select('xp,hearts,max_streak,last_heart_refill_at,daily_activity,game_mode_stats,display_name,updated_at').eq('id', userId).abortSignal(AbortSignal.timeout(15_000)).maybeSingle();
  if (error) throw error;
  if (p) {
    base.settings.name = p.display_name?.slice(0, 48) ?? '';
    base.prior = { xp: p.xp ?? 0, hearts: Math.max(0, Math.min(5, p.hearts ?? 5)), best: p.max_streak ?? 0, refill: p.last_heart_refill_at ?? (p.hearts < 5 ? p.updated_at : null), modes: p.game_mode_stats ?? {}, days: Object.fromEntries(Object.entries(p.daily_activity ?? {}).map(([d, a]: [string, {xpEarned?: number; practicesCount?: number; correctCount?: number; mistakesCount?: number}]) => [d, { xp: a.xpEarned ?? 0, exercises: a.practicesCount ?? 0, correct: a.correctCount ?? 0, mistakes: a.mistakesCount ?? 0 }])) };
  }
  for (let from = 0; ; from += 500) {
    const {data, error} = await supabase.from('user_verses').select('id,local_id,reference,text,translation,category,created_at,last_practiced_at,correct_count,mistakes_count').eq('user_id', userId).order('id').range(from, from + 499).abortSignal(AbortSignal.timeout(15_000));
    if (error) throw error;
    for (const v of data) {
      const parsed = verseSchema.safeParse({ id: v.local_id || v.id, reference: v.reference, text: v.text, translation: v.translation || 'ČEP', category: v.category || 'Obecné', createdAt: v.created_at ?? '2000-01-01T00:00:00Z', lastPracticedAt: v.last_practiced_at ?? null, correctCount: v.correct_count ?? 0, mistakesCount: v.mistakes_count ?? 0 });
      if (parsed.success) base.verses.push(parsed.data);
    }
    if (data.length < 500) break;
  }
  return snapshotSchema.parse(base);
}

type Study = { data: Snapshot; stats: ReturnType<typeof metrics>; sync: 'guest' | 'busy' | 'ready' | 'offline' | 'error'; commit: (change: Change, id?: string) => boolean; now: number; waiting: boolean };
const StudyContext = createContext<Study | null>(null);
export function StudyProvider({userId, children}: {userId?: string; children: ReactNode}) {
  const key = `versik:v3:${userId ?? 'guest'}:`;
  const [cache, setCache] = useState(emptyCache);
  const [queue, setQueue] = useState(() => pending(key));
  const [loadingCache, setLoadingCache] = useState(Boolean(userId));
  const [sync, setSync] = useState<Study['sync']>(userId ? 'busy' : 'guest');
  const [now, setNow] = useState(Date.now);
  const cacheRef = useRef(cache);
  const wake = useRef<() => void>(() => {});
  const clock = useRef(0);
  const commit = useCallback((change: Change, id = crypto.randomUUID()): boolean => {
    try {
      const existing = localStorage.getItem(`${key}event:${id}`);
      if (existing || cacheRef.current.remote.some(e => e.id === id)) return true;
      clock.current = Math.max(Date.now(), clock.current + 1);
      const event = eventSchema.parse({ ...change, id, occurred_at: new Date(clock.current).toISOString() });
      localStorage.setItem(`${key}event:${id}`, JSON.stringify(event));
      setQueue(q => [...q, event]); setNow(Date.now()); wake.current(); return true;
    } catch { return false; }
  }, [key]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 10_000);
    const storage = (e: StorageEvent) => {
      if (!e.key?.startsWith(key)) return;
      setQueue(events => [...new Map([...events, ...pending(key)].map(e => [e.id, e])).values()]);
      if (userId) wake.current();
    };
    window.addEventListener('storage', storage);
    return () => { clearInterval(timer); window.removeEventListener('storage', storage); };
  }, [key, userId]);
  useEffect(() => {
    if (!userId) return;
    let active = true, hydrated = false, running = false, rerun = false;
    async function syncNow() {
      if (!active || !hydrated) return;
      if (running) { rerun = true; return; }
      if (!navigator.onLine) { setSync('offline'); return; }
      running = true;
      setSync('busy');
      try {
        const changes = pending(key);
        for (let i = 0; i < changes.length; i += 25) {
          if (!active) return;
          const {error} = await supabase.from('versik_events').upsert(changes.slice(i, i + 25).map(e => ({...e, user_id: userId})), {onConflict: 'user_id,id', ignoreDuplicates: true}).abortSignal(AbortSignal.timeout(15_000));
          if (error) throw error;
        }
        const base = cacheRef.current.initialized ? cacheRef.current.base : await legacy(userId!);
        const remote: Event[] = [];
        let cursor: string | undefined;
        while (active) {
          let query = supabase.from('versik_events').select('id,occurred_at,kind,payload').eq('user_id', userId!).order('id').limit(250);
          if (cursor) query = query.gt('id', cursor);
          const {data, error} = await query.abortSignal(AbortSignal.timeout(15_000));
          if (error) throw error;
          remote.push(...parseEvents(data));
          if (data.length < 250) break;
          cursor = data.at(-1)?.id;
        }
        if (!active) return;
        const next = await mergeStudyCache(key, base, remote);
        if (!active) return;
        cacheRef.current = next; setCache(next);
        const synced = new Set(next.remote.map(e => e.id));
        for (const e of pending(key)) if (synced.has(e.id)) localStorage.removeItem(`${key}event:${e.id}`);
        setQueue(pending(key)); setSync('ready');
      } catch { if (active) setSync(navigator.onLine ? 'error' : 'offline'); }
      finally { running = false; if (active && rerun) { rerun = false; void syncNow(); } }
    }
    wake.current = syncNow;
    const offline = () => setSync('offline');
    const timer = window.setInterval(syncNow, 30_000);
    window.addEventListener('online', syncNow); window.addEventListener('offline', offline); window.addEventListener('focus', syncNow);
    void readStudyCache(key).then(next => { if (active) { cacheRef.current = next; setCache(next); } }).catch(() => {}).finally(() => {
      if (active) { hydrated = true; setLoadingCache(false); void syncNow(); }
    });
    return () => { active = false; wake.current = () => {}; clearInterval(timer); window.removeEventListener('online', syncNow); window.removeEventListener('offline', offline); window.removeEventListener('focus', syncNow); };
  }, [key, userId]);
  const data = useMemo(() => project(cache.base, [...cache.remote, ...queue]), [cache, queue]);
  const temporal = useMemo(() => metrics(data, now), [data, now]);
  return <StudyContext.Provider value={{data, stats: temporal, sync, commit, now, waiting: loadingCache || Boolean(userId && !cache.initialized && sync === 'busy')}}>{children}</StudyContext.Provider>;
}
export function useStudy() { const ctx = useContext(StudyContext); if (!ctx) throw new Error('StudyProvider'); return ctx; }
export const answerDay = () => dayKey();
