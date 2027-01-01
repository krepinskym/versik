import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { emptyCache, mergeStudyCache, parseEvents, readStudyCache } from '@/services/studyCache';
import { guestBase, loadGuestStudy, pendingStudyEvents, studyKey } from '@/services/guestStudy';
import { transferStudyRegistration } from '@/services/studyRegistration';
import { dayKey, emptySnapshot, eventSchema, metrics, project, snapshotSchema, verseSchema, type Change, type Event, type Snapshot } from '@/lib/versik';

export { SessionProvider, useSession } from '@/context/StudySession';

const requestSignal = (signal: AbortSignal) => AbortSignal.any([signal, AbortSignal.timeout(15_000)]);

async function legacy(userId: string, signal: AbortSignal): Promise<Snapshot> {
  const base = emptySnapshot();
  const {data: p, error} = await supabase.from('profiles').select('xp,hearts,max_streak,last_heart_refill_at,daily_activity,game_mode_stats,display_name,updated_at').eq('id', userId).abortSignal(requestSignal(signal)).maybeSingle();
  signal.throwIfAborted();
  if (error) throw error;
  if (p) {
    base.settings.name = p.display_name?.slice(0, 48) ?? '';
    base.prior = { xp: p.xp ?? 0, hearts: Math.max(0, Math.min(5, p.hearts ?? 5)), best: p.max_streak ?? 0, refill: p.last_heart_refill_at ?? (p.hearts < 5 ? p.updated_at : null), modes: p.game_mode_stats ?? {}, days: Object.fromEntries(Object.entries(p.daily_activity ?? {}).map(([d, a]: [string, {xpEarned?: number; practicesCount?: number; correctCount?: number; mistakesCount?: number}]) => [d, { xp: a.xpEarned ?? 0, exercises: a.practicesCount ?? 0, correct: a.correctCount ?? 0, mistakes: a.mistakesCount ?? 0 }])) };
  }
  for (let from = 0; ; from += 500) {
    const {data, error} = await supabase.from('user_verses').select('id,local_id,reference,text,translation,category,created_at,last_practiced_at,correct_count,mistakes_count').eq('user_id', userId).order('id').range(from, from + 499).abortSignal(requestSignal(signal));
    signal.throwIfAborted();
    if (error) throw error;
    for (const v of data) {
      const parsed = verseSchema.safeParse({ id: v.local_id || v.id, reference: v.reference, text: v.text, translation: v.translation || 'ČEP', category: v.category || 'Obecné', createdAt: v.created_at ?? '2000-01-01T00:00:00Z', lastPracticedAt: v.last_practiced_at ?? null, correctCount: v.correct_count ?? 0, mistakesCount: v.mistakes_count ?? 0 });
      if (parsed.success) base.verses.push(parsed.data);
    }
    if (data.length < 500) break;
  }
  return snapshotSchema.parse(base);
}

type Study = { data: Snapshot; stats: ReturnType<typeof metrics>; sync: 'guest' | 'busy' | 'ready' | 'offline' | 'error' | 'transfer'; commit: (change: Change, id?: string) => boolean; now: number; waiting: boolean };
const StudyContext = createContext<Study | null>(null);
export function StudyProvider({userId, ownerSignal, children}: {userId?: string; ownerSignal?: AbortSignal; children: ReactNode}) {
  const key = studyKey(userId);
  const [initial] = useState(() => {
    if (userId) {
      try { return { cache: emptyCache(), queue: pendingStudyEvents(key) }; }
      catch { return { cache: emptyCache(), queue: [] }; }
    }
    try {
      const {base, events} = loadGuestStudy();
      return { cache: {...emptyCache(), base, initialized: true}, queue: events };
    } catch { return { cache: {...emptyCache(), base: guestBase(), initialized: true}, queue: [] }; }
  });
  const [cache, setCache] = useState(initial.cache);
  const [queue, setQueue] = useState(initial.queue);
  const [sync, setSync] = useState<Study['sync']>(userId ? 'busy' : 'guest');
  const [now, setNow] = useState(Date.now);
  const cacheRef = useRef(cache);
  const wake = useRef<() => void>(() => {});
  const clock = useRef(0);
  const writable = useRef(!userId);
  const mounted = useRef(false);
  const commit = useCallback((change: Change, id = crypto.randomUUID()): boolean => {
    if (!mounted.current || ownerSignal?.aborted || !writable.current) return false;
    try {
      const existing = localStorage.getItem(`${key}event:${id}`);
      if (existing || cacheRef.current.remote.some(e => e.id === id)) return true;
      clock.current = [...cacheRef.current.remote, ...queue].reduce((time, e) => Math.max(time, Date.parse(e.occurred_at) + 1), Math.max(Date.now(), clock.current + 1));
      const event = eventSchema.parse({ ...change, id, occurred_at: new Date(clock.current).toISOString() });
      localStorage.setItem(`${key}event:${id}`, JSON.stringify(event));
      setQueue(q => [...q, event]); setNow(Date.now()); wake.current(); return true;
    } catch { return false; }
  }, [key, ownerSignal, queue]);
  useEffect(() => {
    mounted.current = true;
    const timer = window.setInterval(() => setNow(Date.now()), 10_000);
    const storage = (e: StorageEvent) => {
      if (ownerSignal?.aborted || !e.key?.startsWith(`${key}event:`)) return;
      try {
        const events = pendingStudyEvents(key);
        setQueue(previous => [...new Map([...previous, ...events].map(item => [item.id, item])).values()]);
        if (userId) wake.current();
      } catch { /* Keep the visible library when storage is temporarily inaccessible. */ }
    };
    window.addEventListener('storage', storage);
    return () => { mounted.current = false; clearInterval(timer); window.removeEventListener('storage', storage); };
  }, [key, ownerSignal, userId]);
  useEffect(() => {
    if (!userId || !ownerSignal) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([ownerSignal, controller.signal]);
    let hydrated = false, running = false, rerun = false, registrationChecked = false;
    async function syncNow() {
      if (signal.aborted || !hydrated) return;
      if (running) { rerun = true; return; }
      if (!navigator.onLine) { setSync('offline'); return; }
      running = true;
      setSync('busy');
      try {
        if (!registrationChecked) {
          const registration = await transferStudyRegistration(userId!, signal);
          signal.throwIfAborted();
          if (registration === 'missing') { writable.current = false; setSync('transfer'); return; }
          registrationChecked = true;
        }
        const changes = pendingStudyEvents(key);
        for (let i = 0; i < changes.length; i += 25) {
          signal.throwIfAborted();
          const {error} = await supabase.from('versik_events').upsert(changes.slice(i, i + 25).map(e => ({...e, user_id: userId})), {onConflict: 'user_id,id', ignoreDuplicates: true}).abortSignal(requestSignal(signal));
          signal.throwIfAborted();
          if (error) throw error;
        }
        const base = cacheRef.current.initialized ? cacheRef.current.base : await legacy(userId!, signal);
        const remote: Event[] = [];
        let cursor: string | undefined;
        while (!signal.aborted) {
          let query = supabase.from('versik_events').select('id,occurred_at,kind,payload').eq('user_id', userId!).order('id').limit(250);
          if (cursor) query = query.gt('id', cursor);
          const {data, error} = await query.abortSignal(requestSignal(signal));
          signal.throwIfAborted();
          if (error) throw error;
          remote.push(...parseEvents(data));
          if (data.length < 250) break;
          cursor = data.at(-1)?.id;
        }
        signal.throwIfAborted();
        const next = await mergeStudyCache(key, base, remote, signal);
        signal.throwIfAborted();
        const synced = new Set(next.remote.map(e => e.id));
        for (const e of pendingStudyEvents(key)) if (synced.has(e.id)) localStorage.removeItem(`${key}event:${e.id}`);
        cacheRef.current = next; writable.current = true; setCache(next);
        setQueue(pendingStudyEvents(key)); setSync('ready');
      } catch { if (!signal.aborted) setSync(navigator.onLine ? 'error' : 'offline'); }
      finally { running = false; if (!signal.aborted && rerun) { rerun = false; void syncNow(); } }
    }
    wake.current = syncNow;
    const offline = () => { if (!signal.aborted) setSync('offline'); };
    const timer = window.setInterval(syncNow, 30_000);
    window.addEventListener('online', syncNow); window.addEventListener('offline', offline); window.addEventListener('focus', syncNow);
    void readStudyCache(key).then(next => {
      if (!signal.aborted) { cacheRef.current = next; writable.current = next.initialized; setCache(next); }
    }).catch(() => {}).finally(() => {
      if (!signal.aborted) { hydrated = true; void syncNow(); }
    });
    return () => { controller.abort(); wake.current = () => {}; clearInterval(timer); window.removeEventListener('online', syncNow); window.removeEventListener('offline', offline); window.removeEventListener('focus', syncNow); };
  }, [key, ownerSignal, userId]);
  const data = useMemo(() => project(cache.base, [...cache.remote, ...queue]), [cache, queue]);
  const temporal = useMemo(() => metrics(data, now), [data, now]);
  return <StudyContext.Provider value={{data, stats: temporal, sync, commit, now, waiting: !cache.initialized || sync === 'transfer'}}>{children}</StudyContext.Provider>;
}
export function useStudy() { const ctx = useContext(StudyContext); if (!ctx) throw new Error('StudyProvider'); return ctx; }
export const answerDay = () => dayKey();
