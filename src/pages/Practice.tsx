import { useEffect, useRef, useState } from 'react';
import { ArrowRight, BookOpen, Check, CircleHelp, Layers3, PencilLine, Plus, RotateCcw, Sparkles, Trophy, X, Zap } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { answerDay, useStudy } from '@/context/StudyContext';
import { blankKey, blankWord, lessonTasks, makeTask, recallScore, words, type Task } from '@/lib/exercises';
import { mastery, modeNames, modes, type Mode } from '@/lib/versik';

const icons = [Layers3, PencilLine, CircleHelp, Sparkles];
const hints = ['Přesuňte slova do správného pořadí a složte verš.', 'Vyberte chybějící slova z nabídky pod veršem.', 'Poznejte správné pokračování nebo biblický odkaz.', 'Přečtěte si verš, než jeho slova postupně zmizí.'];
type Lesson = { id: string; tasks: Task[]; index: number; results: number[] };
export function Practice() {
  const [params] = useSearchParams();
  return <PracticeFlow key={params.toString()} params={params}/>;
}
function PracticeFlow({params}: {params: URLSearchParams}) {
  const {data, stats, commit} = useStudy();
  const target = params.get('vers') ?? undefined;
  const chosen = modes.find(m => m === params.get('rezim'));
  const makeLesson = (mode?: Mode): Lesson | null => { const tasks = lessonTasks(data.verses, mode, target); return tasks.length ? {id:crypto.randomUUID(), tasks, index:0, results:[]} : null; };
  const [lesson, setLesson] = useState<Lesson | null>(() => params.has('start') ? makeLesson(chosen) : null);
  const [confirmExit, setConfirmExit] = useState(false);
  const locked = useRef('');
  const task = lesson?.tasks[lesson.index];
  const result = lesson?.results[lesson.index];
  const earned = (lesson?.results.filter(x => x === 100).length ?? 0) * 10;
  const start = (mode?: Mode) => { locked.current = ''; setLesson(makeLesson(mode)); setConfirmExit(false); };
  const done = Boolean(lesson && !task);
  if (done && lesson) return <section className="panel centered-empty practice-result"><span className="tile tone-yellow"><Trophy size={40}/></span><p className="eyebrow text-accent">LEKCE DOKONČENA</p><h1 className="page-title">Skvělá práce!</h1><p className="muted">Každá chvíle s veršem se počítá.</p><div className="detail-numbers"><span><strong>+{earned}</strong> XP</span><span><strong>{lesson.results.filter(s => s === 100).length}/{lesson.results.length}</strong> Správně</span><span><strong>{Math.round(lesson.results.reduce((a, b) => a + b, 0) / lesson.results.length)} %</strong> Průměrné skóre</span></div><div className="flex flex-wrap justify-center gap-2"><button className="action outline" onClick={() => setLesson(null)}>Další lekce</button><Link className="action primary" to="/">Zpět domů <ArrowRight size={18}/></Link></div></section>;
  if (lesson && task) return <div className="lesson-page"><div className="lesson-top"><button className="icon-button" aria-label="Ukončit lekci" onClick={() => setConfirmExit(v => !v)}><X size={23}/></button><div className="progress-track flex-1" role="progressbar" aria-label="Průběh lekce" aria-valuemin={0} aria-valuemax={lesson.tasks.length} aria-valuenow={lesson.results.length}><span style={{width:`${lesson.results.length / lesson.tasks.length * 100}%`}}/></div><span className="pill tone-yellow"><Zap size={15}/>{earned} XP</span></div>
    {confirmExit && <div className="panel exit-panel"><p>Ukončit lekci? Už zodpovězené úlohy zůstanou uložené.</p><button className="action outline" onClick={() => setConfirmExit(false)}>Pokračovat</button><button className="action danger" onClick={() => { setLesson(null); setConfirmExit(false); }}>Ukončit</button></div>}
    <Exercise key={task.id} task={task} step={lesson.index + 1} total={lesson.tasks.length} result={result} onAnswer={score => {
      if (locked.current === task.id || result !== undefined) return;
      locked.current = task.id;
      if (!commit({kind:'answer', payload:{score, verseId:task.verse.id, mode:task.mode, day:answerDay(), lesson:lesson.id}}, task.id)) { locked.current = ''; toast.error('Odpověď se nepodařilo uložit. Zkontrolujte úložiště prohlížeče.'); return; }
      if (data.settings.sound) playSound(score === 100);
      if (score === 100 && stats.todayXp < data.settings.goal && stats.todayXp + 10 >= data.settings.goal) toast.success('Denní cíl splněn!');
      const tasks = score < 100 && !task.retry && !lesson.tasks.some((t,i) => t.verse.id === task.verse.id && (t.retry || i > lesson.index)) ? [...lesson.tasks, {...makeTask(task.verse, task.mode, data.verses), retry:true}] : lesson.tasks;
      setLesson({...lesson, tasks, results:[...lesson.results,score]});
    }} onNext={() => setLesson(l => l && l.index === lesson.index ? {...l,index:l.index + 1} : l)}/></div>;
  const targetVerse = data.verses.find(v => v.id === target);
  return <div className="inner-page"><header className="page-heading"><div><p className="eyebrow text-accent">TRÉNINK PAMĚTI</p><h1 className="page-title">Procvičování</h1><p className="muted">{targetVerse ? `Procvičujete ${targetVerse.reference}.` : 'Stačí pár minut denně. Vyberte si vlastní tempo.'}</p></div></header>
    {!data.verses.length || (target && !targetVerse) ? <section className="panel centered-empty"><span className="tile tone-purple"><BookOpen size={28}/></span><h2>{target && data.verses.length ? 'Verš už není v knihovně' : 'Nejdřív si přidejte verš'}</h2><p className="muted">Procvičování pracuje jen s vašimi vlastními verši.</p><Link className="action primary mt-3" to={data.verses.length ? '/verze' : '/verze?novy=1'}>{!data.verses.length && <Plus size={18}/>} {data.verses.length ? 'Moje verše' : 'Přidat první verš'}</Link></section> : <><section className="hero practice-hero"><div><span className="hero-tag"><Sparkles size={15}/> VAŠE DALŠÍ LEKCE</span><h2>{chosen ? modeNames[chosen] : 'Rychlá lekce'}</h2><p>{chosen ? hints[modes.indexOf(chosen)] : 'Krátký mix úloh s verši, které právě potřebujete zopakovat.'}</p><button className="action hero-action" onClick={() => start(chosen)}><Zap size={18}/> Začít lekci <ArrowRight size={18}/></button></div></section><h2 className="section-title mt-7 mb-3">Vyberte si režim</h2><div className="mode-mini-grid">{modes.map((m,i) => {const Icon = icons[i];return <button key={m} className="panel mode-select" onClick={() => start(m)}><span className={`tile tone-${['purple','blue','orange','green'][i]}`}><Icon size={22}/></span><span><strong>{modeNames[m]}</strong><small>{hints[i]}</small></span><ArrowRight size={18} className="ml-auto shrink-0"/></button>;})}</div></>}
  </div>;
}
function Exercise({task, step, total, result, onAnswer, onNext}: { task: Task; step:number; total:number; result?: number; onAnswer:(score:number)=>void; onNext:()=>void }) {
  const list = words(task.verse.text);
  const [selected, setSelected] = useState<number[]>([]);
  const [gaps, setGaps] = useState<Partial<Record<number,number>>>({});
  const [focusedGap, setFocusedGap] = useState<number>();
  const [option, setOption] = useState<string>();
  const [input, setInput] = useState('');
  const [phase, setPhase] = useState(0);
  const feedback = useRef<HTMLDivElement>(null);
  const level = mastery(task.verse);
  useEffect(() => {
    if (task.mode !== 'vanishing' || phase === 0 || phase >= 4) return;
    const id = setTimeout(() => setPhase(p => Math.min(4,p+1)), Math.max(2600, Math.min(11000, list.length * (500 - level * 55))));
    return () => clearTimeout(id);
  }, [task.mode, phase, list.length, level]);
  useEffect(() => { if (result !== undefined) feedback.current?.focus(); }, [result]);
  const locked = result !== undefined;
  const right = result === 100;
  const activeGap = focusedGap ?? task.gaps.find(i => gaps[i] === undefined);
  const usedOptions = new Set(Object.values(gaps));
  const isReady = task.mode === 'order' ? selected.length === list.length : task.mode === 'blanks' ? activeGap === undefined : task.mode === 'quiz' ? Boolean(option) : phase >= 4 && Boolean(input.trim());
  const title = task.mode === 'order' ? 'Poskládejte verš' : task.mode === 'blanks' ? 'Doplňte chybějící slova' : task.mode === 'quiz' ? task.prompt : phase < 4 ? 'Zapamatujte si verš' : 'Napište verš zpaměti';
  return <form className="panel exercise" onSubmit={e => {
    e.preventDefault(); if (locked || !isReady) return;
    if (task.mode === 'order') onAnswer(selected.every((n,i) => list[n] === list[i]) ? 100 : 0);
    else if (task.mode === 'blanks') onAnswer(task.gaps.every(i => blankKey(task.blankOptions[gaps[i]!]) === blankKey(blankWord(list[i]))) ? 100 : 0);
    else if (task.mode === 'quiz') onAnswer(option === task.solution ? 100 : 0);
    else onAnswer(recallScore(task.verse.text, input));
  }}><div className="section-heading mb-4"><span className="pill tone-purple">{modeNames[task.mode]}</span><span className="muted text-sm font-bold">Úloha {step} z {total}</span></div><h1 className="page-title">{title}</h1>
    {!(task.mode === 'quiz' && task.prompt.startsWith('Ke kterému')) && <p className="muted mb-5">{task.verse.reference} · {task.verse.translation}</p>}
    {task.mode === 'order' && <><div className="word-board" aria-label="Sestavený verš">{selected.length ? selected.map(n => <button type="button" className="word selected" key={n} disabled={locked} onClick={() => setSelected(s => s.filter(x => x !== n))} aria-label={`Vrátit slovo ${list[n]}`}>{list[n]}</button>) : <p className="muted">Klepněte postupně na slova dole.</p>}</div><div className="word-bank">{task.bank.map(n => <button type="button" className="word" key={n} disabled={locked || selected.includes(n)} onClick={() => setSelected(s => [...s,n])}>{list[n]}</button>)}</div>{selected.length > 0 && !locked && <button className="text-link inline-flex gap-2 mt-3" type="button" onClick={() => setSelected([])}><RotateCcw size={17}/> Začít znovu</button>}</>}
    {task.mode === 'blanks' && <>
      <p className="muted text-sm mb-3">Klepněte na slovo pod veršem. Klepnutím na doplněné slovo ho vrátíte do nabídky.</p>
      <div className="verse-quote gap-text" role="group" aria-label="Verš s chybějícími slovy">{list.map((word,i) => {
        const gap = task.gaps.indexOf(i);
        if (gap === -1) return <span key={i}>{word}</span>;
        const picked = gaps[i];
        const core = blankWord(word);
        const start = word.indexOf(core);
        return <span key={i} className="gap-slot">{word.slice(0,start)}<button
          type="button" className={`word blank-slot ${picked !== undefined ? 'selected' : ''}`}
          disabled={locked} aria-pressed={!locked && i === activeGap}
          aria-label={picked === undefined ? `Vybrat mezeru ${gap+1}` : `Mezera ${gap+1}: ${task.blankOptions[picked]}. Vrátit slovo do nabídky`}
          onClick={() => {
            setFocusedGap(i);
            if (picked !== undefined) setGaps(current => { const next = {...current}; delete next[i]; return next; });
          }}
        >{picked === undefined ? '…' : task.blankOptions[picked]}</button>{word.slice(start + core.length)}</span>;
      })}</div>
      <div className="mt-4" role="group" aria-labelledby="blank-bank-label">
        <p id="blank-bank-label" className="text-sm font-bold mb-2">Slova na výběr</p>
        <div className="word-bank gap-bank">{task.blankOptions.map((word,i) => <button key={i} type="button" className="word"
          disabled={locked || activeGap === undefined || usedOptions.has(i)} data-used={usedOptions.has(i)}
          onClick={() => {
            if (activeGap === undefined) return;
            setGaps(current => ({...current,[activeGap]:i}));
            setFocusedGap(undefined);
          }}
        >{word}</button>)}</div>
      </div>
    </>}
    {task.mode === 'quiz' && <><blockquote className="verse-quote mb-5">{task.prompt.startsWith('Ke kterému') ? task.verse.text : list.length > 1 ? `${list.slice(0, Math.floor(list.length/2)).join(' ')} …` : '…'}</blockquote><div className="quiz-options">{task.options.map((o,i) => <button type="button" className={`quiz-option ${option === o ? 'chosen' : ''}`} key={o} disabled={locked} aria-pressed={option === o} onClick={() => setOption(o)}><span>{String.fromCharCode(65+i)}</span>{o}</button>)}</div></>}
    {task.mode === 'vanishing' && (phase < 4 ? <><p className="muted mb-3">{phase === 0 ? 'Přečtěte si verš. Až budete připraveni, spusťte mizení slov.' : 'Slova postupně mizí. Zkuste si je vybavit.'}</p><blockquote className="verse-quote vanishing">{list.map((w,i) => <span key={i} className={task.bank.slice(0, Math.ceil(list.length * phase / 4)).includes(i) && phase > 0 ? 'hidden-word' : ''}>{w}</span>)}</blockquote><button className="action outline mt-3" type="button" onClick={() => setPhase(p => p === 0 ? 1 : 4)}>{phase === 0 ? 'Spustit mizení' : 'Začít psát'}</button></> : <label className="block">Váš verš<textarea className="field mt-2" rows={5} maxLength={6500} value={input} disabled={locked} onChange={e => setInput(e.target.value)} placeholder="Napište, co si vybavujete…"/></label>)}
    {locked ? <div ref={feedback} tabIndex={-1} className={`feedback ${right ? 'tone-green' : 'tone-orange'}`} aria-live="polite"><div><strong className="inline-flex items-center gap-2">{right ? <Check size={20}/> : <Sparkles size={20}/>} {right ? 'Výborně!' : 'Nevadí, příště to půjde lépe.'}</strong>{task.mode === 'vanishing' && <p>Skóre zapamatování: {result} %</p>}{!right && <p className="break-words"><strong>Správně:</strong> {task.mode === 'quiz' ? task.solution : task.verse.text}</p>}{right && <span className="xp-pop">+10 XP</span>}</div><button type="button" className="action primary shrink-0" onClick={onNext}>Pokračovat <ArrowRight size={17}/></button></div> : <div className="mt-6 flex justify-end"><button className="action primary" disabled={!isReady}>Zkontrolovat <Check size={18}/></button></div>}
  </form>;
}
function playSound(good: boolean) {
  try {
    const audio = new AudioContext(), note = audio.createOscillator(), gain = audio.createGain();
    note.frequency.value = good ? 660 : 330; gain.gain.setValueAtTime(0.09, audio.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + .24); note.connect(gain).connect(audio.destination); note.start(); note.stop(audio.currentTime + .25); note.onended = () => { void audio.close(); };
  } catch { /* Sound is optional. */ }
}
