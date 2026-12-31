import { z } from 'zod';

export const categories = ['Obecné', 'Víra', 'Láska', 'Naděje', 'Modlitba', 'Odpuštění', 'Moudrost', 'Povzbuzení'];
export const modes = ['order', 'blanks', 'quiz', 'vanishing'] as const;
export type Mode = typeof modes[number];
export const modeNames: Record<Mode, string> = { order: 'Skládání verše', blanks: 'Chybějící slova', quiz: 'Výběr odpovědi', vanishing: 'Mizící verš' };
const stamp = z.string().datetime({ offset: true });
const count = z.number().int().nonnegative().max(10_000_000);
const key = z.string().trim().min(1).max(150);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s => { const d = new Date(`${s}T12:00:00Z`); return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s; });
export const verseSchema = z.object({ id: key, reference: z.string().trim().min(1).max(150), text: z.string().trim().min(1).max(6000), translation: z.string().trim().min(1).max(80), category: z.string().trim().min(1).max(80), createdAt: stamp, lastPracticedAt: stamp.nullable(), correctCount: count, mistakesCount: count });
export type Verse = z.infer<typeof verseSchema>;
export const settingsSchema = z.object({ name: z.string().trim().max(48), sound: z.boolean(), motion: z.boolean(), theme: z.enum(['light', 'dark', 'system']), goal: z.number().int().min(10).max(100) });
export const defaultSettings = { name: '', sound: false, motion: true, theme: 'system', goal: 30 } as const;
const answerSchema = z.object({ verseId: key, mode: z.enum(modes), score: z.number().int().min(0).max(100), day, lesson: key, freePractice: z.boolean().optional() });
const totals = z.object({ xp: count, correct: count, mistakes: count, exercises: count });
export const snapshotSchema = z.object({ verses: z.array(verseSchema), settings: settingsSchema, answers: z.array(answerSchema.extend({ id: key, at: stamp })), prior: z.object({ xp: count, best: count, hearts: z.number().int().min(0).max(5), refill: stamp.nullable(), heartPracticeCorrect: z.number().int().min(0).max(4).default(0), days: z.record(day, totals), modes: z.record(z.enum(modes), count) }) });
export type Snapshot = z.infer<typeof snapshotSchema>;
const eventBase = z.object({ id: z.string().uuid(), occurred_at: stamp });
export const eventSchema = z.discriminatedUnion('kind', [
  eventBase.extend({ kind: z.literal('save'), payload: z.object({ verses: z.array(verseSchema), onlyNew: z.boolean().optional(), onlyExisting: z.boolean().optional() }) }),
  eventBase.extend({ kind: z.literal('delete'), payload: z.object({ id: key }) }),
  eventBase.extend({ kind: z.literal('answer'), payload: answerSchema }),
  eventBase.extend({ kind: z.literal('settings'), payload: settingsSchema.partial() }),
  eventBase.extend({ kind: z.literal('restore'), payload: snapshotSchema }),
]);
export type Event = z.infer<typeof eventSchema>;
export type Change = Event extends infer E ? E extends Event ? Omit<E, 'id' | 'occurred_at'> : never : never;
export const emptySnapshot = (): Snapshot => ({ verses: [], answers: [], settings: { ...defaultSettings }, prior: { xp: 0, best: 0, hearts: 5, refill: null, heartPracticeCorrect: 0, days: {}, modes: {} } });
export function project(base: Snapshot, events: Event[]): Snapshot {
  let { verses, answers, settings, prior } = base;
  let library = new Map(verses.map(v => [v.id, v]));
  let history = new Map(answers.map(a => [a.id, a]));
  for (const e of [...new Map(events.map(e => [e.id, e])).values()].sort((a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at) || a.id.localeCompare(b.id))) {
    if (e.kind === 'restore') {
      ({ verses, answers, settings, prior } = e.payload);
      library = new Map(verses.map(v => [v.id, v]));
      history = new Map(answers.map(a => [a.id, a]));
    } else if (e.kind === 'save') {
      for (const v of e.payload.verses) {
        const old = library.get(v.id);
        if (e.payload.onlyExisting && !old) continue;
        if (e.payload.onlyNew && (old || [...library.values()].some(x => x.reference === v.reference && x.text === v.text && x.translation === v.translation))) continue;
        library.set(v.id, old ? { ...v, correctCount: old.correctCount, mistakesCount: old.mistakesCount, lastPracticedAt: old.lastPracticedAt, createdAt: old.createdAt } : v);
      }
    } else if (e.kind === 'delete') library.delete(e.payload.id);
    else if (e.kind === 'settings') settings = { ...settings, ...e.payload };
    else if (!history.has(e.id)) {
      history.set(e.id, { ...e.payload, id: e.id, at: e.occurred_at });
      const v = library.get(e.payload.verseId);
      if (v && !e.payload.freePractice) library.set(v.id, { ...v, correctCount: v.correctCount + Number(e.payload.score === 100), mistakesCount: v.mistakesCount + Number(e.payload.score !== 100), lastPracticedAt: e.occurred_at });
    }
  }
  return { verses: [...library.values()], answers: [...history.values()], settings, prior };
}

export function mastery(v: Verse) {
  const effective = Math.max(0, v.correctCount - Math.max(0, v.mistakesCount - v.correctCount - 1));
  return 1 + [2, 4, 7, 10].filter(n => effective >= n).length;
}
export const dayKey = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
export const previousDay = (date: string, back = 1) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - back); return d.toISOString().slice(0, 10); };
const interval = 30 * 60 * 1000;
export function metrics(s: Snapshot, now: number) {
  const days = Object.fromEntries(Object.entries(s.prior.days).map(([k, v]) => [k, { ...v }]));
  const byMode = Object.fromEntries(modes.map(m => [m, { total: 0, correct: 0 }])) as Record<Mode, {total: number; correct: number}>;
  let xp = s.prior.xp, hearts = s.prior.hearts, heartProgress = s.prior.heartPracticeCorrect ?? 0, next = s.prior.refill ? Date.parse(s.prior.refill) + interval : 0;
  const refill = (time: number) => { if (next && time >= next) { const n = 1 + Math.floor((time - next) / interval); hearts = Math.min(5, hearts + n); next = hearts === 5 ? 0 : next + interval * n; if (hearts === 5) heartProgress = 0; } };
  for (const a of [...s.answers].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const t = Date.parse(a.at), good = a.score === 100;
    refill(t);
    if (!good && hearts && !a.freePractice) { hearts--; if (!next) next = t + interval; }
    if (good && hearts < 5) { heartProgress++; if (heartProgress >= 5) { hearts++; heartProgress = 0; if (hearts === 5) next = 0; } }
    if (a.freePractice) continue;
    xp += good ? 10 : 0;
    const d = days[a.day] ??= { xp: 0, exercises: 0, correct: 0, mistakes: 0 };
    d.exercises++; d.xp += good ? 10 : 0; d.correct += Number(good); d.mistakes += Number(!good);
    byMode[a.mode].total++; byMode[a.mode].correct += Number(good);
  }
  refill(now);
  const active = Object.keys(days).filter(d => days[d].exercises > 0).sort();
  const today = dayKey(new Date(now));
  let best = s.prior.best, run = 0, last = '';
  for (const d of active) { run = last === previousDay(d) ? run + 1 : 1; best = Math.max(best, run); last = d; }
  const streak = last === today || last === previousDay(today) ? run : 0;
  const total = Object.values(days).reduce((r, d) => ({ exercises: r.exercises + d.exercises, correct: r.correct + d.correct, mistakes: r.mistakes + d.mistakes }), { exercises: 0, correct: 0, mistakes: 0 });
  return { xp, days, today, todayXp: days[today]?.xp ?? 0, hearts, next, heartProgress, heartProgressTarget: 5, best, streak, byMode, ...total, learned: s.verses.filter(v => mastery(v) === 5).length };
}

export function recommendations(verses: Verse[], now = Date.now()) {
  return [...verses].sort((a, b) => priority(b, now) - priority(a, now) || a.reference.localeCompare(b.reference, 'cs'));
}
function priority(v: Verse, now: number) {
  const level = mastery(v);
  if (!v.lastPracticedAt) return 6;
  const age = (now - Date.parse(v.lastPracticedAt)) / 86_400_000;
  const due = [0.25, 1, 3, 7, 14][level - 1];
  return Math.max(0, Math.min(8, age / due * 3)) + (5 - level) * 0.7 + Math.min(2, v.mistakesCount / Math.max(1, v.correctCount));
}
export const dateLabel = (date: string) => new Date(date.length === 10 ? `${date}T12:00:00` : date).toLocaleDateString('cs-CZ');
