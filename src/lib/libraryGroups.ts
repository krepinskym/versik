import { masteryGroups } from './masteryLevels';
import type { Verse } from './versik';

const searchable = (value: string) => value.toLocaleLowerCase('cs').normalize('NFD').replace(/\p{M}/gu, '').trim();

export function libraryGroups(verses: Verse[], { query, category, level, sort }: {query: string; category: string; level: string; sort: string}) {
  const search = searchable(query);
  const groups = masteryGroups(verses).filter(group => !level || group.level === Number(level));
  if (sort !== 'mastery') groups.reverse();
  return groups.map(group => ({
    ...group,
    visible: group.verses.filter(v => (!category || v.category === category) && [v.reference, v.text, v.translation, v.category].some(value => searchable(value).includes(search)))
      .sort((a, b) => sort === 'alpha' ? a.reference.localeCompare(b.reference, 'cs', {numeric: true}) : sort === 'practice' ? (b.lastPracticedAt ?? '').localeCompare(a.lastPracticedAt ?? '') : b.createdAt.localeCompare(a.createdAt)),
  }));
}
