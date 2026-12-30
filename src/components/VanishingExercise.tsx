import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Eye, PencilLine, RotateCcw } from 'lucide-react';
import { recallScore, vanishingSteps, words, type Task } from '@/lib/exercises';

export function VanishingExercise({task, result, onAnswer}: {task: Task; result?: number; onAnswer: (score: number) => void}) {
  const [step, setStep] = useState(0);
  const [view, setView] = useState<'recite' | 'reveal' | 'write'>('recite');
  const [input, setInput] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const locked = result !== undefined;
  const list = words(task.verse.text);
  const steps = vanishingSteps(list.length);
  const hidden = steps[step];
  const fullyHidden = hidden === list.length;

  useEffect(() => {
    if (fullyHidden) heading.current?.focus();
  }, [fullyHidden, view]);

  if (!fullyHidden) {
    const masked = new Set(task.bank.slice(0, hidden));
    return <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="muted text-sm" role="status">{step === 0 ? 'Nejdřív si přečtěte celý verš.' : 'Řekněte verš a zkuste si vybavit skrytá slova.'}</p>
        <span className="pill tone-purple" aria-live="polite">Krok {step + 1} z {steps.length}</span>
      </div>
      <blockquote className="verse-quote vanishing">{list.map((word, i) => masked.has(i) ? <span key={i} className="vanishing-gap" role="img" aria-label="Skryté slovo"/> : <span key={i}>{word}</span>)}</blockquote>
      <div className="mt-5 flex justify-end"><button type="button" className="action primary" onClick={() => setStep(step + 1)}>Skrýt další slova <ArrowRight size={17}/></button></div>
    </>;
  }

  if (view === 'write') return <>
    <h2 ref={heading} tabIndex={-1} className="section-title mb-2">Napište verš zpaměti</h2>
    <p className="muted text-sm mb-3">Aplikace porovná váš text s původním veršem.</p>
    <label className="block">Váš verš<textarea className="field mt-2" rows={5} maxLength={6500} value={input} disabled={locked} onChange={e => setInput(e.target.value)} placeholder="Napište, co si vybavujete…"/></label>
    {locked ? <p className="muted text-sm mt-3">Skóre zapamatování: <strong>{result} %</strong></p> : <div className="mt-5 flex flex-wrap justify-between gap-2">
      <button type="button" className="action outline" onClick={() => setView('recite')}><ArrowLeft size={17}/> Zpět k odříkání</button>
      <button type="button" className="action primary" disabled={!input.trim()} onClick={() => onAnswer(recallScore(task.verse.text, input))}>Zkontrolovat <Check size={17}/></button>
    </div>}
  </>;

  if (view === 'reveal') return <>
    <h2 ref={heading} tabIndex={-1} className="section-title mb-2">Porovnejte, co jste řekli</h2>
    <blockquote className="verse-quote">{task.verse.text}</blockquote>
    {!locked && <div className="mt-5 flex flex-wrap justify-end gap-2">
      <button type="button" className="action outline" onClick={() => { setStep(0); setView('recite'); setInput(''); }}><RotateCcw size={17}/> Zkusit znovu</button>
      <button type="button" className="action primary" onClick={() => onAnswer(100)}><Check size={17}/> Zvládl/a jsem to</button>
    </div>}
  </>;

  if (locked) return <>
    <div className="rounded-2xl bg-[var(--soft)] p-4 sm:p-5">
      <span className="pill tone-orange mb-2">Procvičování pokračuje</span>
      <h2 ref={heading} tabIndex={-1} className="section-title">Nevadí, příště to půjde lépe.</h2>
      <p className="muted text-sm mt-2">Tento verš se znovu objeví mezi doporučenými verši k procvičení.</p>
    </div>
    <blockquote className="verse-quote mt-5">{task.verse.text}</blockquote>
  </>;

  return <>
    <div className="rounded-2xl bg-[var(--soft)] p-4 sm:p-5">
      <span className="pill tone-purple mb-2">Krok {steps.length} z {steps.length}</span>
      <h2 ref={heading} tabIndex={-1} className="section-title">Řekněte celý verš zpaměti</h2>
      <p className="muted text-sm mt-2">Máte tolik času, kolik potřebujete. Až verš odříkáte, zobrazte si ho pro kontrolu.</p>
    </div>
    <div className="mt-5 flex flex-wrap justify-between gap-2">
      <button type="button" className="action outline" onClick={() => onAnswer(0)}>Ještě to neumím</button>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="action outline" onClick={() => setView('write')}><PencilLine size={17}/> Raději napsat</button>
        <button type="button" className="action primary" onClick={() => setView('reveal')}><Eye size={17}/> Ukázat verš</button>
      </div>
    </div>
  </>;
}
