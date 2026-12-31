import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import Index from '../src/pages/Index';
import { Practice } from '../src/pages/Practice';
import { useStudy } from '../src/context/StudyContext';
import * as practice from '../src/lib/practiceLesson';
import { dayKey, emptySnapshot, eventSchema, metrics, modes, project, type Verse } from '../src/lib/versik';

vi.mock('@/context/StudyContext', () => ({
  useSession: () => ({session: null}),
  useStudy: vi.fn(() => studyWith(0)),
}));

const at = '2026-09-15T10:00:00.000Z';
const verses: Verse[] = Array.from({length: 5}, (_, i) => ({
  id: `verse-${i}`, reference: `Jan 3:${i + 1}`, text: `Toto je text verše číslo ${i + 1}.`,
  translation: 'ČEP', category: 'Obecné', createdAt: at, lastPracticedAt: null, correctCount: 0, mistakesCount: 0,
}));
const target = verses[0].id;
const individualPath = `/procvicovani?vers=${target}&start=1`;
const emptyHearts = {...emptySnapshot(), verses, prior: {...emptySnapshot().prior, hearts: 0}};
const render = (path: string, page = Practice) => renderToStaticMarkup(createElement(MemoryRouter, {initialEntries: [path]}, createElement(page)));
function studyWith(hearts: number): ReturnType<typeof useStudy> {
  const now = Date.parse(at);
  const data = {...emptyHearts, prior: {...emptyHearts.prior, hearts}};
  return {data, stats: metrics(data, now), now, sync: 'guest', commit: vi.fn(), waiting: false};
}

function answer(task: practice.Lesson['tasks'][number], lesson: practice.Lesson, score: number) {
  return eventSchema.parse({id: task.id, kind: 'answer', occurred_at: at, payload: {
    score, mode: task.mode, verseId: task.verse.id, day: dayKey(new Date(at)), lesson: lesson.id, freePractice: lesson.source.kind === 'refill',
  }});
}

describe('individuální lekce z karty', () => {
  it('při přímém startu připraví všechny čtyři režimy výhradně pro vybraný verš', () => {
    const {source, autoStart} = practice.readPracticeRoute(new URL(individualPath, 'https://versik.test').searchParams);
    expect(autoStart).toBe(true);
    const lesson = practice.createPracticeLesson(verses, source)!;
    expect(new Set(lesson.tasks.map(t => t.mode))).toEqual(new Set(modes));
    expect(new Set(lesson.tasks.map(t => t.verse.id))).toEqual(new Set([target]));
    vi.mocked(useStudy).mockReturnValueOnce(studyWith(1));
    const active = render(individualPath);
    expect(active).toContain('Průběh lekce: úloha 1 z 4');
    expect(active).toContain('aria-label="Ukončit lekci"');
    expect(active.match(/aria-label="Jan 3:1: pending"/g)).toHaveLength(4);
  });

  it('bez srdíček místo přímého startu nabídne doplnění nebo návrat do knihovny', () => {
    const stopped = render(individualPath);
    expect(stopped).not.toContain('Průběh lekce:');
    expect(stopped).toContain(`href="${practice.heartRefillPath}"`);
    expect(stopped).toContain('href="/verze">Zpět do knihovny');
    const refill = render(practice.heartRefillPath);
    for (const verse of verses) expect(refill).toContain(`aria-label="${verse.reference}: pending"`);
  });

  it('po dokončení nabídne návrat přímo do knihovny', () => {
    const lesson = practice.createPracticeLesson(verses, {kind:'study', target})!;
    const builder = vi.spyOn(practice, 'createPracticeLesson').mockReturnValueOnce({...lesson, index: lesson.tasks.length, results: lesson.tasks.map(() => 100)});
    try {
      vi.mocked(useStudy).mockReturnValueOnce(studyWith(1));
      const summary = render(individualPath);
      expect(summary).toContain('LEKCE DOKONČENA');
      expect(summary).toContain('href="/verze">Zpět do knihovny');
      expect(summary).not.toContain('Další lekce');
    } finally { builder.mockRestore(); }
  });
});

describe('samostatná doplňovací lekce', () => {
  it('odliší individuální lekci od doplňování i při zbylých parametrech v adrese', () => {
    const individual = practice.readPracticeRoute(new URLSearchParams(`vers=${target}&rezim=quiz`));
    expect(individual.autoStart).toBe(false);
    const regular = practice.createPracticeLesson(verses, individual.source)!;
    expect(regular.tasks.map(t => [t.verse.id, t.mode])).toEqual([[target, 'quiz']]);

    const refill = practice.readPracticeRoute(new URLSearchParams(`vers=${target}&rezim=quiz&start=1&doplnit=1`));
    expect(refill).toEqual({source: {kind: 'refill'}, autoStart: true});
    const next = practice.createPracticeLesson(verses, refill.source)!;
    expect(next.id).not.toBe(regular.id);
    expect(next.tasks.some(task => task.id === regular.tasks[0].id)).toBe(false);
    expect(next.results).toEqual([]);
    expect(new Set(next.tasks.map(t => t.verse.id))).toEqual(new Set(verses.map(v => v.id)));
    expect(new Set(next.tasks.map(t => t.mode))).toEqual(new Set(modes));
  });

  it('po posledním srdíčku nabízí stejný vstup jako domovská obrazovka', () => {
    const individual = render(`/procvicovani?vers=${target}`);
    const home = render('/', Index);
    for (const html of [individual, home]) expect(html).toContain(`href="${practice.heartRefillPath}"`);
    const refill = render(practice.heartRefillPath);
    expect(refill).toContain('Doplňování srdíček');
    for (const verse of verses) expect(refill).toContain(`aria-label="${verse.reference}: pending"`);
    const back = render('/procvicovani');
    expect(back).not.toContain('Doplňování srdíček');
    expect(back).not.toContain('Procvičujete Jan');
  });

  it('po dokončení nabízí návrat z aktivity místo pokračování v individuální lekci', () => {
    const lesson = practice.createPracticeLesson(verses, {kind:'refill'})!;
    const builder = vi.spyOn(practice, 'createPracticeLesson').mockReturnValueOnce({...lesson, index: lesson.tasks.length, results: lesson.tasks.map(() => 100)});
    try {
      const summary = render(`/procvicovani?doplnit=1&vers=${target}`);
      expect(summary).toContain('LEKCE DOKONČENA');
      expect(summary).toContain('Zpět do procvičování');
      expect(summary).toContain('href="/">Zpět domů');
      expect(summary).not.toContain(`vers=${target}`);
    } finally { builder.mockRestore(); }
  });

  it('ztrátou posledního srdce přejde na samostatný postup a duplicitní odpovědi odměnu nezvýší', () => {
    const initial = {...emptyHearts, prior: {...emptyHearts.prior, hearts: 1, heartPracticeCorrect: 4}};
    const study = practice.createPracticeLesson(verses, {kind: 'study', target})!;
    const wrong = answer(study.tasks[0], study, 0);
    const exhausted = project(initial, [wrong]);
    expect(metrics(exhausted, Date.parse(at)).hearts).toBe(0);

    const refill = practice.createPracticeLesson(exhausted.verses, {kind: 'refill'})!;
    const right = answer(refill.tasks[0], refill, 100);
    const refillWrong = answer(refill.tasks[1], refill, 0);
    const restored = project(exhausted, [right, right]);
    const finished = project(restored, [refillWrong, refillWrong]);
    const totals = metrics(finished, Date.parse(at));
    expect(finished.answers).toHaveLength(3);
    expect(totals.hearts).toBe(1);
    expect(totals.heartProgress).toBe(0);
    expect(totals.xp).toBe(0);
    expect(totals.exercises).toBe(1);
    expect(finished.verses.map(v => v.correctCount)).toEqual([0, 0, 0, 0, 0]);
  });
});
