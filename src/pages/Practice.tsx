import { useEffect, useRef, useState } from 'react';
import { ArrowRight, BookOpen, Check, CircleHelp, Heart, Layers3, PencilLine, Plus, RotateCcw, Sparkles, Trophy, X, Zap } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { answerDay, useStudy } from '@/context/StudyContext';
import { VanishingExercise } from '@/components/VanishingExercise';
import { HeartStatus } from '@/components/HeartStatus';
import { blankKey, blankWord, makeTask, words, type Task } from '@/lib/exercises';
import { createPracticeLesson, heartRefillPath, readPracticeRoute, type Lesson } from '@/lib/practiceLesson';
import { modeNames, modes, type Mode } from '@/lib/versik';

const icons = [Layers3, PencilLine, CircleHelp, Sparkles];
const hints = ['Přesuňte slova do správného pořadí a složte verš.', 'Vyberte chybějící slova z nabídky pod veršem.', 'Poznejte správné pokračování nebo biblický odkaz.', 'Postupně skrývejte slova a říkejte verš vlastním tempem.'];
function repeatMode(previous: Mode, retryCount: number): Mode {
  if (retryCount === 1) return 'blanks';
  if (retryCount === 2) return 'vanishing';
  return previous === 'blanks' ? 'vanishing' : 'blanks';
}
export function Practice() {
  const [params] = useSearchParams();
  return <PracticeFlow key={params.toString()} params={params}/>;
}
function PracticeFlow({params}: {params: URLSearchParams}) {
  const {data, stats, commit} = useStudy();
  const navigate = useNavigate();
  const {source, autoStart} = readPracticeRoute(params);
  const target = source.kind === 'study' ? source.target : undefined;
  const chosen = source.kind === 'study' ? source.mode : undefined;
  const [endedReason, setEndedReason] = useState<'hearts' | null>(null);
  const [lesson, setLesson] = useState<Lesson | null>(() => autoStart && (source.kind === 'refill' ? stats.hearts < 5 : stats.hearts > 0)
    ? createPracticeLesson(data.verses, source) : null);
  const [confirmExit, setConfirmExit] = useState(false);
  const locked = useRef('');
  const task = lesson?.tasks[lesson.index];
  const result = lesson?.results[lesson.index];
  const freePractice = lesson?.source.kind === 'refill';
  const individual = lesson?.source.kind === 'study' && Boolean(lesson.source.target);
  const correctAnswers = lesson?.results.filter(x => x === 100).length ?? 0;
  const earned = freePractice ? 0 : correctAnswers * 10;
  const start = (mode?: Mode) => {
    if (stats.hearts <= 0) { toast.info('Došla ti srdíčka? Procvičuj a získej nová.'); return; }
    locked.current = ''; setEndedReason(null); setLesson(createPracticeLesson(data.verses, {kind:'study', mode, target})); setConfirmExit(false);
  };
  const exitLesson = () => {
    setLesson(null);
    setConfirmExit(false);
    if (freePractice) navigate('/procvicovani', {replace:true});
  };
  const done = Boolean(lesson && !task);
  if (endedReason === 'hearts' && lesson) return <section className="panel centered-empty practice-result hearts-ended"><span className="tile tone-red"><Heart size={40} fill="currentColor"/></span><p className="eyebrow text-accent">LEKCE UKONČENA</p><h1 className="page-title">Došla ti srdíčka</h1><p className="muted">Běžná lekce se ukončila, aby tě chyba netlačila do další úlohy. Tvůj dosavadní výsledek zůstává uložený.</p><div className="detail-numbers"><span><strong>{lesson.results.filter(s => s === 100).length}/{lesson.results.length}</strong> Správně</span><span><strong>+{earned}</strong> XP</span><span><strong>0/5</strong> Srdíčka</span></div><div className="flex flex-wrap justify-center gap-2"><Link className="action primary" to={heartRefillPath} replace><Sparkles size={18}/> Doplnit srdíčka procvičováním</Link>{individual ? <Link className="action outline" to="/verze" replace>Zpět do knihovny</Link> : <button className="action outline" onClick={() => setLesson(null)}>Zpět do procvičování</button>}</div></section>;
  if (done && lesson) return <section className="panel centered-empty practice-result"><span className="tile tone-yellow"><Trophy size={40}/></span><p className="eyebrow text-accent">LEKCE DOKONČENA</p><h1 className="page-title">Skvělá práce!</h1><p className="muted">Každá chvíle s veršem se počítá.</p><div className="detail-numbers"><span><strong>+{earned}</strong> XP</span><span><strong>{lesson.results.filter(s => s === 100).length}/{lesson.results.length}</strong> Správně</span><span><strong>{Math.round(lesson.results.reduce((a, b) => a + b, 0) / lesson.results.length)} %</strong> Průměrné skóre</span></div><div className="flex flex-wrap justify-center gap-2">{individual ? <Link className="action primary" to="/verze" replace>Zpět do knihovny <ArrowRight size={18}/></Link> : <><button className="action outline" onClick={exitLesson}>{freePractice ? 'Zpět do procvičování' : 'Další lekce'}</button><Link className="action primary" to="/" replace={freePractice}>Zpět domů <ArrowRight size={18}/></Link></>}</div></section>;
  if (lesson && task) return <div className="lesson-page"><div className="lesson-top"><HeartStatus hearts={stats.hearts} progress={stats.heartProgress} next={stats.next}/><button className="icon-button" aria-label="Ukončit lekci" onClick={() => setConfirmExit(v => !v)}><X size={23}/></button>{freePractice ? <span className="pill tone-purple"><Sparkles size={15}/> Doplňování srdíček</span> : <span className="pill tone-yellow"><Zap size={15}/>{earned} XP</span>}</div><LessonProgress tasks={lesson.tasks} activeIndex={lesson.index} results={lesson.results} statuses={lesson.statuses}/>
    {confirmExit && <div className="panel exit-panel"><p>Ukončit lekci? Už zodpovězené úlohy zůstanou uložené.</p><button className="action outline" onClick={() => setConfirmExit(false)}>Pokračovat</button>{individual ? <Link className="action danger" to="/verze" replace>Ukončit a vrátit se do knihovny</Link> : <button className="action danger" onClick={exitLesson}>Ukončit</button>}</div>}
    <Exercise key={task.id} task={task} step={lesson.index + 1} total={lesson.tasks.length} result={result} freePractice={freePractice} onAnswer={score => {
      if (locked.current === task.id || result !== undefined) return;
      locked.current = task.id;
      if (!commit({kind:'answer', payload:{score, verseId:task.verse.id, mode:task.mode, day:answerDay(), lesson:lesson.id, freePractice}}, task.id)) { locked.current = ''; toast.error('Odpověď se nepodařilo uložit. Zkontrolujte úložiště prohlížeče.'); return; }
      if (data.settings.sound) playSound(score === 100);
      if (!freePractice && score === 100 && stats.todayXp < data.settings.goal && stats.todayXp + 10 >= data.settings.goal) toast.success('Denní cíl splněn!');
      if (score === 100 && stats.hearts < 5 && stats.heartProgress === 4) toast.success('Skvělé! ❤️ Získal jsi nové srdíčko díky procvičování.');
      if (!freePractice && score !== 100 && stats.hearts === 1) toast.info('Došla ti srdíčka? Nevadí! Procvičuj své verše a získej nová.');
      const retryCount = task.retryCount ?? 0;
      const shouldRetry = score < 100 && retryCount < 2 && (lesson.source.kind === 'refill' || !lesson.source.target);
      const nextStatus = score === 100 ? 'success' : shouldRetry ? 'waiting' : 'failed';
      const retryTask = shouldRetry
        ? { ...makeTask(task.verse, repeatMode(task.mode, retryCount + 1), data.verses, retryCount + 1), retry: true, retryCount: retryCount + 1 }
        : null;
      const statuses = { ...lesson.statuses, [task.verse.id]: nextStatus as 'waiting' | 'success' | 'failed' };
      const ending = !freePractice && score !== 100 && stats.hearts === 1;
      setLesson({ ...lesson, tasks: retryTask ? [...lesson.tasks, retryTask] : lesson.tasks, results: [...lesson.results, score], statuses });
      if (ending) setEndedReason('hearts');
    }} onNext={() => setLesson(l => l && l.index === lesson.index ? {...l,index:l.index + 1} : l)}/></div>;
  const targetVerse = data.verses.find(v => v.id === target);
  return <div className="inner-page"><header className="page-heading"><div><p className="eyebrow text-accent">TRÉNINK PAMĚTI</p><h1 className="page-title">Procvičování</h1><p className="muted">{targetVerse ? `Procvičujete ${targetVerse.reference}.` : 'Stačí pár minut denně. Vyberte si vlastní tempo.'}</p></div></header>
    {!data.verses.length || (target && !targetVerse) ? <section className="panel centered-empty"><span className="tile tone-purple"><BookOpen size={28}/></span><h2>{target && data.verses.length ? 'Verš už není v knihovně' : 'Nejdřív si přidejte verš'}</h2><p className="muted">Procvičování pracuje jen s vašimi vlastními verši.</p><Link className="action primary mt-3" to={data.verses.length ? '/verze' : '/verze?novy=1'}>{!data.verses.length && <Plus size={18}/>} {data.verses.length ? 'Moje verše' : 'Přidat první verš'}</Link></section> : stats.hearts === 0 ? <section className="panel hearts-empty"><HeartStatus hearts={stats.hearts} progress={stats.heartProgress} next={stats.next}/><h2>Došla ti srdíčka?</h2><p className="muted">Nevadí! Procvičuj své verše bez srdíček a získej nová.</p><div className="flex flex-wrap gap-2 mt-3"><Link className="action primary" to={heartRefillPath} replace><Sparkles size={18}/> Získat srdíčka procvičováním</Link>{target && <Link className="action outline" to="/verze" replace>Zpět do knihovny</Link>}</div></section> : <><section className="hero practice-hero"><div><span className="hero-tag"><Sparkles size={15}/> VAŠE DALŠÍ LEKCE</span><h2>{chosen ? modeNames[chosen] : 'Rychlá lekce'}</h2><p>{chosen ? hints[modes.indexOf(chosen)] : 'Krátký mix úloh s verši, které právě potřebujete zopakovat.'}</p><button className="action hero-action" onClick={() => start(chosen)}><Zap size={18}/> Začít lekci <ArrowRight size={18}/></button></div></section><h2 className="section-title mt-7 mb-3">Vyberte si režim</h2><div className="mode-mini-grid">{modes.map((m,i) => {const Icon = icons[i];return <button key={m} className="panel mode-select" onClick={() => start(m)}><span className={`tile tone-${['purple','blue','orange','green'][i]}`}><Icon size={22}/></span><span><strong>{modeNames[m]}</strong><small>{hints[i]}</small></span><ArrowRight size={18} className="ml-auto shrink-0"/></button>;})}</div></>}
  </div>;
}
function LessonProgress({tasks, activeIndex, results, statuses}: {tasks: Task[]; activeIndex: number; results: Array<number | undefined>; statuses: Lesson['statuses']}) {
  return <div className="lesson-progress" aria-label={`Průběh lekce: úloha ${activeIndex + 1} z ${tasks.length}`}>
    {tasks.map((item, index) => {
      const state = statuses[item.verse.id] ?? (results[index] !== undefined ? (results[index] === 100 ? 'success' : 'waiting') : 'pending');
      const current = index === activeIndex;
      return <span key={item.id} className={`lesson-step lesson-step-${current && state === 'pending' ? 'active' : state} ${current ? 'lesson-step-current' : ''}`} title={state === 'success' ? 'Splněno' : state === 'waiting' ? 'Čeká na opakování' : state === 'failed' ? 'Poslední pokus nevyšel' : current ? 'Aktuální úloha' : 'Nezpracováno'} aria-label={`${item.verse.reference}: ${state}`} />;
    })}
  </div>;
}
function Exercise({task, step, total, result, freePractice, onAnswer, onNext}: { task: Task; step:number; total:number; result?: number; freePractice: boolean; onAnswer:(score:number)=>void; onNext:()=>void }) {
  const list = words(task.verse.text);
  const [selected, setSelected] = useState<number[]>([]);
  const [gaps, setGaps] = useState<Partial<Record<number,number>>>({});
  const [focusedGap, setFocusedGap] = useState<number>();
  const [option, setOption] = useState<string>();
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => { if (result !== undefined) feedback.current?.focus(); }, [result]);
  const locked = result !== undefined;
  const right = result === 100;
  const activeGap = focusedGap ?? task.gaps.find(i => gaps[i] === undefined);
  const usedOptions = new Set(Object.values(gaps));
  const isReady = task.mode === 'order' ? selected.length === list.length : task.mode === 'blanks' ? activeGap === undefined : task.mode === 'quiz' ? Boolean(option) : false;
  const title = task.mode === 'order' ? 'Poskládejte verš' : task.mode === 'blanks' ? 'Doplňte chybějící slova' : task.mode === 'quiz' ? task.prompt : 'Zapamatujte si verš';
  return <form className="panel exercise" onSubmit={e => {
    e.preventDefault(); if (locked || !isReady) return;
    if (task.mode === 'order') onAnswer(selected.every((n,i) => list[n] === list[i]) ? 100 : 0);
    else if (task.mode === 'blanks') onAnswer(task.gaps.every(i => blankKey(task.blankOptions[gaps[i]!]) === blankKey(blankWord(list[i]))) ? 100 : 0);
    else if (task.mode === 'quiz') onAnswer(option === task.solution ? 100 : 0);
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
    {task.mode === 'vanishing' && <VanishingExercise task={task} result={result} onAnswer={onAnswer}/>}
    {locked ? <div ref={feedback} tabIndex={-1} className={`feedback ${right ? 'tone-green' : 'tone-orange'}`} aria-live="polite"><div><strong className="inline-flex items-center gap-2">{right ? <Check size={20}/> : <Sparkles size={20}/>} {right ? 'Výborně!' : 'Nevadí, příště to půjde lépe.'}</strong>{!right && <p className="break-words"><strong>Správně:</strong> {task.mode === 'quiz' ? task.solution : task.verse.text}</p>}{right && !freePractice && <span className="xp-pop">+10 XP</span>}</div><button type="button" className="action primary shrink-0" onClick={onNext}>Pokračovat <ArrowRight size={17}/></button></div> : task.mode !== 'vanishing' && <div className="mt-6 flex justify-end"><button className="action primary" disabled={!isReady}>Zkontrolovat <Check size={18}/></button></div>}
  </form>;
}
function playSound(good: boolean) {
  try {
    const audio = new AudioContext(), note = audio.createOscillator(), gain = audio.createGain();
    note.frequency.value = good ? 660 : 330; gain.gain.setValueAtTime(0.09, audio.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + .24); note.connect(gain).connect(audio.destination); note.start(); note.stop(audio.currentTime + .25); note.onended = () => { void audio.close(); };
  } catch { /* Sound is optional. */ }
}
