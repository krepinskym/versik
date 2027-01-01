import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { Practice } from '../src/pages/Practice';
import { makeTask } from '../src/lib/exercises';
import * as practice from '../src/lib/practiceLesson';
import { emptySnapshot, metrics, type Verse } from '../src/lib/versik';

const at = '2026-09-15T10:00:00.000Z';
const verse: Verse = {id: 'first', reference: 'Jan 3:16', text: 'Bůh miloval svět.', translation: 'ČEP', category: 'Láska', createdAt: at, lastPracticedAt: null, correctCount: 0, mistakesCount: 0};
const verses = [verse, {...verse, id: 'second', reference: 'Žalm 23:1', text: 'Hospodin je můj pastýř.'}];
const data = {...emptySnapshot(), verses};
vi.mock('@/context/StudyContext', () => ({useStudy: () => ({data, stats: metrics(data, Date.parse(at))})}));

function progress(lesson: practice.Lesson) {
  const builder = vi.spyOn(practice, 'createPracticeLesson').mockReturnValueOnce(lesson);
  try {
    const path = lesson.source.kind === 'study' && lesson.source.target ? `/procvicovani?start=1&vers=${lesson.source.target}` : '/procvicovani?start=1';
    const html = renderToStaticMarkup(createElement(MemoryRouter, {initialEntries: [path]}, createElement(Practice)));
    return [...html.matchAll(/class="lesson-step lesson-step-([a-z]+)( lesson-step-current)?\s*"/g)].map(([, state, current]) => current ? `${state}*` : state);
  } finally { builder.mockRestore(); }
}

const cases: Array<{label: string; source: practice.PracticeSource}> = [
  {label: 'individuální lekce', source: {kind: 'study', target: verse.id}},
  {label: 'běžná lekce s opakovaným veršem', source: {kind: 'study'}},
];

describe.each(cases)('$label', ({source}) => {
  it('po první správné odpovědi zezelená jen první úsek', () => {
    const lesson = practice.createPracticeLesson(verses, source)!;
    expect(progress(lesson)).toEqual(['active*', 'pending', 'pending', 'pending']);
    expect(progress(practice.recordLessonResult(lesson, 100, null))).toEqual(['success*', 'pending', 'pending', 'pending']);
  });

  it('po první chybě je označený jen první úsek', () => {
    const lesson = practice.createPracticeLesson(verses, source)!;
    expect(progress(practice.recordLessonResult(lesson, 0, null))).toEqual(['failed*', 'pending', 'pending', 'pending']);
  });

  it('při střídání výsledků uchová stav každé úlohy i po přechodu dál', () => {
    let lesson = practice.createPracticeLesson(verses, source)!;
    expect(lesson.tasks[2].verse.id).toBe(lesson.tasks[0].verse.id);
    lesson = practice.recordLessonResult(lesson, 100, null);
    expect(progress({...lesson, index: 1})).toEqual(['success', 'active*', 'pending', 'pending']);
    lesson = practice.recordLessonResult({...lesson, index: 1}, 0, null);
    expect(progress(lesson)).toEqual(['success', 'failed*', 'pending', 'pending']);
    lesson = practice.recordLessonResult({...lesson, index: 2}, 60, null);
    expect(progress({...lesson, index: 3})).toEqual(['success', 'failed', 'failed', 'active*']);
    lesson = practice.recordLessonResult({...lesson, index: 3}, 100, null);
    expect(progress(lesson)).toEqual(['success', 'failed', 'failed', 'success*']);
  });
});

it('v běžné lekci zůstane nové opakování neutrální a nepřepíše původní pokus', () => {
  const lesson = practice.createPracticeLesson(verses, {kind:'study'})!;
  const retry = {...makeTask(lesson.tasks[0].verse, 'blanks', verses, 1), retry: true};
  let updated = practice.recordLessonResult(lesson, 0, retry);
  expect(progress(updated)).toEqual(['waiting*', 'pending', 'pending', 'pending', 'pending']);
  for (let index = 1; index < updated.tasks.length - 1; index++) {
    updated = practice.recordLessonResult({...updated, index}, 100, null);
  }
  expect(progress({...updated, index: 4})).toEqual(['waiting', 'success', 'success', 'success', 'active*']);
  expect(progress(practice.recordLessonResult({...updated, index: 4}, 100, null))).toEqual(['waiting', 'success', 'success', 'success', 'success*']);
});
