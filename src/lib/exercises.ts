import { mastery, modes, recommendations, type Mode, type Verse } from './versik';

export const words = (text: string) => text.trim().split(/\s+/u);
export const normalize = (text: string) => text.normalize('NFC').toLocaleLowerCase('cs').replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();
export function shuffle<T>(items: T[]) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [result[i], result[j]] = [result[j], result[i]]; }
  return result;
}
export function vanishingSteps(wordCount: number) {
  return [...new Set(Array.from({length: 6}, (_, step) => Math.round(wordCount * step / 5)))];
}
export function recallScore(expected: string, input: string) {
  const a = normalize(expected).split(' ').filter(Boolean), b = normalize(input).split(' ').filter(Boolean);
  if (!a.length && !b.length) return normalize(expected) === normalize(input) && input.trim() ? 100 : 0;
  let row = Array.from({length: b.length + 1}, (_, i) => i);
  a.forEach((word, i) => { const prev = row; row = [i + 1]; b.forEach((other, j) => { row.push(Math.min(prev[j + 1] + 1, row[j] + 1, prev[j] + Number(word !== other))); }); });
  const distance = row[b.length];
  return distance === 0 ? 100 : Math.min(99, Math.max(0, Math.round(100 * (1 - distance / Math.max(a.length, b.length)))));
}
export const blankWord = (word: string) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}\p{M}]+$/gu, '') || word;
export const blankKey = (word: string) => normalize(word) || word;
const spareWords = ['radost', 'pokoj', 'naděje', 'víra', 'milost', 'světlo', 'cesta', 'srdce', 'pravda', 'píseň', 'slovo', 'země', 'noc', 'dnes', 'ráno', 'hlas'];

export type Task = { id: string; verse: Verse; mode: Mode; bank: number[]; gaps: number[]; blankOptions: string[]; options: string[]; prompt: string; solution: string; retry?: boolean };
export function makeTask(v: Verse, mode: Mode, library: Verse[]): Task {
  const list = words(v.text), level = mastery(v), natural = list.map((_, i) => i);
  let bank = shuffle(natural);
  if (bank.length > 1 && bank.every((n, i) => list[n] === list[i])) bank = [...bank.slice(1), bank[0]];
  const missing = Math.max(1, Math.ceil(list.length * [0.15, 0.24, 0.36, 0.48, 0.6][level - 1]));
  const start = Math.floor(Math.random() * (list.length - missing + 1));
  const gaps = (level >= 4 ? natural.slice(start, start + missing) : shuffle(natural).slice(0, missing)).sort((a,b) => a-b);
  let blankOptions: string[] = [];
  if (mode === 'blanks') {
    const correct = gaps.map(i => blankWord(list[i]));
    const used = new Set(correct.map(blankKey));
    const extras: string[] = [];
    const limit = level < 3 ? 2 : level === 3 ? 3 : 4;
    const nearby = shuffle(library.filter(x => x.id !== v.id)).slice(0, 8).flatMap(x => words(x.text));
    const add = (token: string) => {
      const candidate = blankWord(token);
      const key = normalize(candidate);
      if (!key || used.has(key)) return;
      used.add(key);
      extras.push(candidate);
    };
    for (const candidate of [...shuffle([...list, ...nearby]), ...shuffle(spareWords)]) {
      add(candidate);
      if (extras.length === limit) break;
    }
    for (let n = 1; extras.length < limit; n++) add(String(n));
    blankOptions = shuffle([...correct, ...extras]);
  }
  const split = Math.max(0, Math.floor(list.length / 2));
  let solution = v.reference;
  let prompt = 'Ke kterému odkazu patří tento verš?';
  let distractors = library.filter(x => normalize(x.text) !== normalize(v.text)).map(x => x.reference);
  // A small library still supports an unambiguous recognition question.
  if (new Set(distractors.map(normalize).filter(x => x !== normalize(solution))).size < 2) {
    solution = list.slice(split).join(' ');
    prompt = split ? 'Jak verš pokračuje?' : 'Které slovo patří do verše?';
    distractors = [list.slice(0, split).join(' '), ...library.filter(x => x.id !== v.id).map(x => words(x.text).slice(-Math.max(1, list.length - split)).join(' ')), 'Víra a pokoj', 'Radost a naděje', 'Moudrost a milost', 'Světlo a láska'];
  }
  const unique = new Map([[normalize(solution), solution]]);
  for (const option of shuffle(distractors)) if (option && !unique.has(normalize(option)) && unique.size < 4) unique.set(normalize(option), option);
  return { id: crypto.randomUUID(), verse: v, mode, bank, gaps, blankOptions, prompt, solution, options: shuffle([...unique.values()]) };
}
export function lessonTasks(library: Verse[], mode?: Mode, target?: string) {
  const pool = recommendations(target ? library.filter(v => v.id === target) : library).slice(0, 5);
  if (!pool.length) return [];
  const size = mode ? pool.length : Math.max(4, pool.length);
  // Rotate variants between sessions while avoiding consecutive verses when possible.
  const order = shuffle([...modes]);
  return Array.from({length: size}, (_, i) => makeTask(pool[i % pool.length], mode ?? order[i % order.length], library));
}
