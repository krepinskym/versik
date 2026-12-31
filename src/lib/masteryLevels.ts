import { mastery, type Verse } from './versik';

export const masteryLevels = [
  { level: 1, name: 'Nový verš', description: 'Verš je nově v knihovně a teprve se s ním seznamujete.' },
  { level: 2, name: 'Začínám se učit', description: 'Verš si postupně pamatujete, ale ještě potřebuje častější procvičování.' },
  { level: 3, name: 'Procvičený', description: 'Většinu verše si pamatujete a dokážete ho zopakovat.' },
  { level: 4, name: 'Dobře známý', description: 'Verš dobře ovládáte i bez výraznější nápovědy.' },
  { level: 5, name: 'Zvládnutý', description: 'Verš spolehlivě znáte a vybavíte si ho i po delší době.' },
] as const;

export const masteryLabel = (level: number) => `Úroveň ${level} · ${masteryLevels[level - 1].name}`;

export function masteryGroups(verses: Verse[]) {
  const groups = masteryLevels.map(level => ({ ...level, verses: [] as Verse[] }));
  for (const verse of verses) groups[mastery(verse) - 1].verses.push(verse);
  return groups;
}

export function verseCount(count: number) {
  return `${count} ${count === 1 ? 'verš' : count >= 2 && count <= 4 ? 'verše' : 'veršů'}`;
}
