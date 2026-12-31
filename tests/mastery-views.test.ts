import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { Library } from '../src/pages/Library';
import { Statistics } from '../src/pages/Statistics';
import { emptySnapshot, metrics, type Verse } from '../src/lib/versik';
import { libraryGroups } from '../src/lib/libraryGroups';

vi.mock('@/context/StudyContext', () => ({useStudy: () => ({data, stats: metrics(data, Date.parse(at))})}));

const at = '2026-09-15T10:00:00.000Z';
const verse: Verse = { id: 'first', reference: 'Jan 3:16', text: 'Tak Bůh miloval svět.', translation: 'ČEP', category: 'Láska', createdAt: at, lastPracticedAt: null, correctCount: 0, mistakesCount: 0 };
const data = {...emptySnapshot(), verses: [verse, {...verse, id: 'last', reference: 'Žalm 23:1', correctCount: 10}]};

describe('zobrazení zvládnutí veršů', () => {
  it('statistiky zobrazí 1 → 5 a skutečné podíly včetně nul', () => {
    const html = renderToStaticMarkup(createElement(Statistics));
    const rows = [...html.matchAll(/data-mastery="(\d)"[\s\S]*?style="width:([\d.]+)%"/g)].map(([, level, width]) => [Number(level), Number(width)]);
    expect(rows).toEqual([[1, 50], [2, 0], [3, 0], [4, 0], [5, 50]]);
    expect(html).toContain('aria-valuemax="2"');
  });

  it('knihovna zobrazí 5 → 1 a nabídne samostatné akce detailu, poslechu a procvičování', () => {
    const html = renderToStaticMarkup(createElement(MemoryRouter, {initialEntries: ['/verze']}, createElement(Library)));
    expect([...html.matchAll(/<section[^>]+data-mastery="(\d)"/g)].map(([, level]) => Number(level))).toEqual([5, 4, 3, 2, 1]);
    const cards = [...html.matchAll(/<article[^>]+data-mastery="(\d)"[^>]*>([\s\S]*?)<\/article>/g)];
    expect(cards.map(([, level]) => level)).toEqual(['5', '1']);
    for (const [i, verse] of [...data.verses].reverse().entries()) {
      const [, , card] = cards[i];
      expect(card).toContain(`href="/verze?detail=${verse.id}"`);
      expect(card).toContain(`aria-label="Procvičovat: ${verse.reference}" href="/procvicovani?vers=${verse.id}&amp;start=1"`);
      expect(card).toContain(`aria-label="Poslechnout: ${verse.reference}" aria-pressed="false"`);
      expect(card).not.toMatch(/<a\b[^>]*>(?:(?!<\/a>).)*<button\b/s);
    }
    expect(html.match(/V této úrovni zatím nejsou žádné verše\./g)).toHaveLength(3);
  });

  it('kombinuje hledání bez diakritiky s kategorií a úrovní, počty přitom nemění', () => {
    const filters = {query: '  zalm  ', category: 'Láska', level: '5', sort: 'new'};
    const found = libraryGroups(data.verses, filters);
    expect(found.map(group => group.level)).toEqual([5]);
    expect(found[0].visible.map(v => v.id)).toEqual(['last']);
    const excluded = libraryGroups(data.verses, {...filters, category: 'Naděje'});
    expect(excluded[0].visible).toEqual([]);
    expect(excluded[0].verses).toHaveLength(1);
  });

  it('zachovává volitelné obrácení skupin a řazení veršů podle odkazu', () => {
    const filters = {query: '', category: '', level: '', sort: 'mastery'};
    expect(libraryGroups(data.verses, filters).map(g => g.level)).toEqual([1, 2, 3, 4, 5]);
    expect(libraryGroups([...data.verses, {...verse, id: 'earlier', reference: 'Jan 3:2'}], {...filters, sort: 'alpha'})[4].visible.map(v => v.id)).toEqual(['earlier', 'first']);
  });
});
