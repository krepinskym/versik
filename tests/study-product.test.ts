import { describe, expect, it } from 'vitest';
import { emptySnapshot, eventSchema, mastery, metrics, project, type Event, type Verse } from '../src/lib/versik';
import { lessonTasks, makeTask, normalize, recallScore, vanishingSteps, words } from '../src/lib/exercises';
import { backupExport, csvExport, jsonExport, readTransfer } from '../src/lib/transfer';
import { masteryGroups } from '../src/lib/masteryLevels';

const at = '2026-09-15T10:00:00.000Z';
const verse: Verse = { id:'v1', reference:'Žalm 1,1', text:'Jedno slovo následuje druhé.', translation:'ČEP', category:'Obecné', createdAt:at, lastPracticedAt:null, correctCount:0, mistakesCount:0 };
function answer(id: number, score: number, time = at, day = '2026-09-15', freePractice = false): Event {
  return eventSchema.parse({kind:'answer', id:`10000000-0000-4000-8000-${String(id).padStart(12,'0')}`, occurred_at:time, payload:{mode:'order', verseId:verse.id, score, day, lesson:'l1', ...(freePractice ? {freePractice:true} : {})}});
}

describe('pokrok a synchronizace', () => {
  it('spojuje počty a členství úrovní po přidání, procvičení a smazání', () => {
    const save = eventSchema.parse({...answer(1, 0), kind:'save', payload:{verses:[verse]}});
    const added = project(emptySnapshot(), [save]);
    const groups = masteryGroups(added.verses);
    expect(groups.map(g => g.level)).toEqual([1, 2, 3, 4, 5]);
    expect(groups.map(g => g.verses.length)).toEqual([1, 0, 0, 0, 0]);
    const practiced = project(added, [answer(2, 100), answer(3, 100)]);
    expect(masteryGroups(practiced.verses).map(g => g.verses.map(v => v.id))).toEqual([[], [verse.id], [], [], []]);
    const del = eventSchema.parse({...answer(4, 0), kind:'delete', payload:{id:verse.id}});
    expect(masteryGroups(project(practiced, [del]).verses).every(g => g.verses.length === 0)).toBe(true);
  });

  it('nezapočítá stejnou odpověď dvakrát a sloučí nezávislé odpovědi', () => {
    const base = {...emptySnapshot(), verses:[verse]};
    const a = answer(1,100), b = answer(2,100,'2026-09-15T10:01:00.000Z');
    const s = project(base,[b,a,b,a]);
    expect(s.verses[0].correctCount).toBe(2);
    expect(mastery(s.verses[0])).toBe(2);
    expect(metrics(s,Date.parse(b.occurred_at)).xp).toBe(20);
  });
  it('odečítá a automaticky doplňuje srdíčka, počítá i nejdelší sérii', () => {
    const s = project(emptySnapshot(),[answer(1,100,'2026-09-14T10:00:00Z','2026-09-14'),answer(2,0),answer(3,0)]);
    const m = metrics(s, Date.parse('2026-09-15T10:31:00Z'));
    expect(m.hearts).toBe(4);
    expect(new Date(m.next).toISOString()).toBe('2026-09-15T11:00:00.000Z');
    expect(m.best).toBe(2);
    expect(metrics(s,Date.parse('2026-09-18T10:00:00Z')).streak).toBe(0);
  });
  it('souběžná úprava neobnoví smazaný verš', () => {
    const del = eventSchema.parse({ ...answer(1,0), kind:'delete', payload:{id:verse.id} });
    const edit = eventSchema.parse({ ...answer(2,0), kind:'save', payload:{verses:[verse],onlyExisting:true} });
    expect(project({...emptySnapshot(),verses:[verse]},[edit,del]).verses).toEqual([]);
  });
  it('dá jedno srdíčko za každých pět správných odpovědí a resetuje postup na maximu', () => {
    const answers = Array.from({length: 15}, (_, i) => answer(i + 1, 100, `2026-09-15T10:${String(i).padStart(2, '0')}:00Z`));
    const state = project({...emptySnapshot(), verses:[verse], prior:{...emptySnapshot().prior, hearts:2}}, answers);
    const result = metrics(state, Date.parse('2026-09-15T11:00:00Z'));
    expect(result.hearts).toBe(5);
    expect(result.heartProgress).toBe(0);
  });
  it('špatná odpověď nemaže postup k odměně a odebere srdíčko bez XP změny', () => {
    const base = {...emptySnapshot(), verses:[verse], prior:{...emptySnapshot().prior, hearts:2, heartPracticeCorrect:3}};
    const state = project(base, [answer(1, 0)]);
    const result = metrics(state, Date.parse(at));
    expect(result.hearts).toBe(1);
    expect(result.heartProgress).toBe(3);
    expect(result.xp).toBe(0);
  });
  it('doplňovací aktivita nepřidá XP, statistické cvičení ani zvládnutí a neodebírá srdíčka', () => {
    const base = {...emptySnapshot(), verses:[verse], prior:{...emptySnapshot().prior, hearts:0, heartPracticeCorrect:4}};
    const state = project(base, [answer(1, 0, at, '2026-09-15', true), answer(2, 100, '2026-09-15T10:01:00Z', '2026-09-15', true)]);
    const result = metrics(state, Date.parse('2026-09-15T10:02:00Z'));
    expect(result.hearts).toBe(1);
    expect(result.heartProgress).toBe(0);
    expect(result.xp).toBe(0);
    expect(result.exercises).toBe(0);
    expect(state.verses[0].correctCount).toBe(0);
  });
});

describe('procvičování', () => {
  it('funguje s prázdnou knihovnou a dává všechny režimy i s jediným veršem', () => {
    expect(lessonTasks([])).toEqual([]);
    expect(new Set(lessonTasks([verse]).map(t => t.mode))).toEqual(new Set(['order','blanks','quiz','vanishing']));
    const quiz = makeTask(verse,'quiz',[verse]);
    expect(quiz.options).toContain(quiz.solution);
    expect(new Set(quiz.options.map(normalize)).size).toBe(quiz.options.length);
  });
  it('nabídne slova navíc i u jediného krátkého verše', () => {
    const v = {...verse, text:'Naděje!'};
    const task = makeTask(v,'blanks',[v]);
    expect(task.gaps).toEqual([0]);
    expect(task.blankOptions).toContain('Naděje');
    expect(task.blankOptions).toHaveLength(3);
    expect(new Set(task.blankOptions.map(normalize)).size).toBe(3);
  });
  it('nabídne samostatnou volbu pro každý výskyt opakovaného slova', () => {
    const v = {...verse, text:'Pokoj pokoj pokoj pokoj.', correctCount:10};
    const task = makeTask(v,'blanks',[v]);
    const correct = task.blankOptions.filter(w => normalize(w) === 'pokoj');
    expect(correct).toHaveLength(task.gaps.length);
    expect(task.blankOptions.length - correct.length).toBe(4);
  });
  it('opakování je jednodušší a nabídne méně slov nebo pomalejší mizení', () => {
    const long = {...verse, text:'Jedno slovo následuje druhé a potom přichází další krásné slovo pokoje pro každý den.'};
    const original = makeTask(long, 'blanks', [long], 0);
    const retry = makeTask(long, 'blanks', [long], 1);
    const last = makeTask(long, 'blanks', [long], 2);
    expect(retry.gaps.length).toBeLessThanOrEqual(original.gaps.length);
    expect(last.gaps.length).toBeLessThanOrEqual(retry.gaps.length);
    expect(vanishingSteps(words(long.text).length, 1).length).toBeGreaterThan(vanishingSteps(words(long.text).length, 0).length);
  });
  it('v mizícím verši postupně skryje přibližně pětinu slov, až zmizí celý text', () => {
    expect(vanishingSteps(10)).toEqual([0,2,4,6,8,10]);
    expect(vanishingSteps(7)).toEqual([0,1,3,4,6,7]);
  });
  it('u krátkých veršů neopakuje shodné kroky', () => {
    expect(vanishingSteps(1)).toEqual([0,1]);
    expect(vanishingSteps(3)).toEqual([0,1,2,3]);
  });
  it('toleruje velikost písmen a interpunkci, odhalí změněné pořadí a vrací částečné skóre', () => {
    expect(recallScore(verse.text,'JEDNO slovo následuje druhé!')).toBe(100);
    expect(recallScore(verse.text,'Jedno následuje slovo druhé')).toBeLessThan(100);
    expect(recallScore(verse.text,'Jedno slovo následuje')).toBe(75);
  });
});

describe('přenášení knihovny', () => {
  it('CSV zachová BOM, uvozovky, středníky, víceřádkový text a bezpečně exportuje vzorce', () => {
    const v = {...verse, text:'=úvod; "text"\nna více řádcích'};
    const csv = csvExport([v]);
    expect(csv.startsWith('\uFEFFid;')).toBe(true);
    expect(csv).toContain('"\'=úvod');
    expect(readTransfer(csv,'knihovna.csv').verses).toEqual([v]);
  });
  it('JSON zachová ID a záloha obnoví i pokrok, neplatný kalendářní den se odmítne', () => {
    const state = project({...emptySnapshot(),verses:[verse]},[answer(1,100)]);
    expect(readTransfer(jsonExport(state.verses),'verze.json').verses[0].id).toBe(verse.id);
    expect(readTransfer(backupExport(state),'zaloha.json').snapshot).toEqual(state);
    expect(() => readTransfer(backupExport(state).replace('2026-09-15"','2026-09-33"'),'zaloha.json')).toThrow();
    expect(() => readTransfer('reference;text\nŽalm;"neukončeno','knihovna.csv')).toThrow();
  });
});
