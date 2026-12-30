import { emptySnapshot, snapshotSchema, verseSchema, type Snapshot, type Verse } from './versik';

const columns = ['id', 'reference', 'text', 'translation', 'category', 'createdAt', 'lastPracticedAt', 'correctCount', 'mistakesCount'] as const;
const danger = /^[\s'\uFEFF]*[=+\-@]/u;
const quote = (value: unknown) => { const s = String(value ?? ''); return `"${(danger.test(s) || /^[\t\r\n]/u.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
export const csvExport = (verses: Verse[]) => '\uFEFF' + [columns.join(';'), ...verses.map(v => columns.map(k => quote(v[k])).join(';'))].join('\r\n');
export const jsonExport = (verses: Verse[]) => JSON.stringify({ format: 'versik-knihovna', version: 1, verses }, null, 2);
export const backupExport = (snapshot: Snapshot) => JSON.stringify({ format: 'versik-zaloha', version: 1, snapshot }, null, 2);
export function download(content: string, filename: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function rows(csv: string) {
  const result: string[][] = [];
  let row: string[] = [], field = '', state: 'start' | 'text' | 'quoted' | 'closed' = 'start';
  const push = () => { row.push(field); field = ''; };
  const line = () => { push(); if (row.some(v => v.trim())) result.push(row); row = []; };
  for (let i=0; i<csv.length; i++) {
    const c = csv[i];
    if (state === 'quoted') {
      if (c === '"' && csv[i+1] === '"') { field += '"'; i++; }
      else if (c === '"') state = 'closed';
      else field += c;
    } else if (c === ';') { push(); state = 'start'; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && csv[i+1] === '\n') i++; line(); state = 'start'; }
    else if (c === '"' && state === 'start') state = 'quoted';
    else if (state === 'closed' || c === '"') throw new Error('CSV obsahuje nesprávně zapsané uvozovky.');
    else { field += c; state = 'text'; }
  }
  if (state === 'quoted') throw new Error('V CSV chybí uzavírací uvozovky.');
  line(); return result;
}
const aliases = new Map(Object.entries({ 'biblický odkaz': 'reference', 'biblická reference': 'reference', 'odkaz': 'reference', 'verš': 'text', 'text verše': 'text', 'překlad': 'translation', 'kategorie': 'category' }));
const safeCell = (s = '') => s.startsWith("'") && (danger.test(s.slice(1)) || /^[\t\r\n]/u.test(s.slice(1))) ? s.slice(1) : s;
const validateUnique = (values: (Pick<Verse, 'id'>)[]) => { if (new Set(values.map(v => v.id)).size !== values.length) throw new Error('Soubor obsahuje duplicitní identifikátory.'); };
export function readTransfer(raw: string, filename: string): { snapshot?: Snapshot; verses: Verse[] } {
  const input = raw.replace(/^\uFEFF/, '');
  if (filename.toLowerCase().endsWith('.csv')) {
    const [header, ...data] = rows(input);
    if (!header) throw new Error('Soubor CSV je prázdný.');
    const names = header.map(c => aliases.get(c.trim().toLocaleLowerCase('cs')) ?? c.trim());
    if (!names.includes('reference') || !names.includes('text') || new Set(names).size !== names.length) throw new Error('CSV musí mít jedinečné názvy sloupců a obsahovat sloupce reference a text. Oddělovačem je středník.');
    const verses = data.map((row, i) => {
      if (row.length !== names.length) throw new Error(`Datový řádek ${i+1} má nesprávný počet sloupců.`);
      const o = Object.fromEntries(names.map((name,j) => [name, safeCell(row[j])]));
      const v = verseSchema.safeParse({ ...o, id: o.id?.trim() || crypto.randomUUID(), translation: o.translation?.trim() || 'ČEP', category: o.category?.trim() || 'Obecné', createdAt: o.createdAt || new Date().toISOString(), lastPracticedAt: o.lastPracticedAt || null, correctCount: Number(o.correctCount || 0), mistakesCount: Number(o.mistakesCount || 0) });
      if (!v.success) throw new Error(`Datový řádek ${i+1} obsahuje neplatné údaje.`);
      return v.data;
    });
    validateUnique(verses); return { verses };
  }
  let doc;
  try { doc = JSON.parse(input); } catch { throw new Error('Soubor není platný JSON.'); }
  if (doc?.format === 'versik-zaloha' && doc.version === 1) {
    const v = snapshotSchema.safeParse(doc.snapshot);
    if (!v.success) throw new Error('Záloha má neplatný obsah.');
    validateUnique(v.data.verses); validateUnique(v.data.answers); return { snapshot: v.data, verses: v.data.verses };
  }
  // Older Veršík backups stored aggregate progress rather than individual answers.
  if (!doc?.format && doc?.profile && Array.isArray(doc.verses)) {
    const s = emptySnapshot(), p = doc.profile;
    const parsed = snapshotSchema.safeParse({ ...s, verses: doc.verses.map((v: Verse) => ({...v, createdAt: v?.createdAt ?? '2000-01-01T00:00:00Z'})), prior: { xp:p.xp, best:p.maxStreak, hearts:p.hearts, refill:p.lastHeartRefillAt, modes:p.gameModeStats ?? {}, days:Object.fromEntries(Object.entries(p.dailyActivity ?? {}).map(([d, a]) => { const v = a as {xpEarned?:number; practicesCount?:number; correctCount?:number; mistakesCount?:number} | null; return [d, {xp:v?.xpEarned, exercises:v?.practicesCount, correct:v?.correctCount, mistakes:v?.mistakesCount}]; })) } });
    if (!parsed.success) throw new Error('Starší záloha má neplatný obsah.');
    validateUnique(parsed.data.verses); return { snapshot: parsed.data, verses: parsed.data.verses };
  }
  const library = Array.isArray(doc) ? doc : doc?.format === 'versik-knihovna' && doc.version === 1 ? doc.verses : null;
  const parsed = verseSchema.array().safeParse(library);
  if (!parsed.success) throw new Error('JSON neobsahuje platnou knihovnu Veršíku.');
  validateUnique(parsed.data); return { verses: parsed.data };
}
