import { useState, type FormEvent } from 'react';
import { BookOpen, ChevronRight, Filter, Pencil, Plus, Search, Square, Trash2, Volume2, Zap } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useStudy } from '@/context/StudyContext';
import { useVerseSpeech } from '@/hooks/useVerseSpeech';
import { categories, dateLabel, mastery, verseSchema } from '@/lib/versik';
import { libraryGroups } from '@/lib/libraryGroups';
import { masteryLabel, masteryLevels, verseCount } from '@/lib/masteryLevels';
import { MasteryBadge } from '@/components/MasteryBadge';
import { Dialog, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { StudyDialogContent as DialogContent, StudyDialogDescription as DialogDescription } from '@/components/StudyDialog';

export function Library() {
  const {data, commit} = useStudy();
  const {speakingVerseId, handleSpeakVerse, handleStopSpeech} = useVerseSpeech();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [level, setLevel] = useState('');
  const [sort, setSort] = useState('new');
  const [confirm, setConfirm] = useState(false);
  const visibleGroups = libraryGroups(data.verses, {query, category, level, sort});
  const available = [...new Set([...categories, ...data.verses.map(v => v.category)])];
  const detail = data.verses.find(v => v.id === params.get('detail'));
  const edit = data.verses.find(v => v.id === params.get('upravit'));
  const newVerse = params.has('novy');
  const close = () => { handleStopSpeech(); setParams({}, {replace: true}); setConfirm(false); };
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const fields = Object.fromEntries(new FormData(e.currentTarget));
    const parsed = verseSchema.safeParse({ ...edit, ...fields, id: edit?.id ?? crypto.randomUUID(), createdAt: edit?.createdAt ?? new Date().toISOString(), lastPracticedAt: edit?.lastPracticedAt ?? null, correctCount: edit?.correctCount ?? 0, mistakesCount: edit?.mistakesCount ?? 0 });
    if (!parsed.success) { toast.error('Vyplňte biblický odkaz, text, překlad a kategorii.'); return; }
    if (!commit({kind:'save', payload:{verses:[parsed.data],onlyExisting:Boolean(edit)}})) { toast.error('Verš se nepodařilo uložit. Zkontrolujte volné místo v prohlížeči.'); return; }
    toast.success(edit ? 'Verš byl upraven.' : 'Verš byl přidán do knihovny.'); close();
  };
  return <div className="inner-page"><header className="page-heading"><div><p className="eyebrow text-accent">VAŠE SBÍRKA</p><h1 className="page-title">Moje verše</h1><p className="muted">Všechny verše, které si chcete zapamatovat, na jednom místě.</p></div><Link to="?novy=1" className="action primary"><Plus size={20}/> Přidat verš</Link></header>
    <section className="panel filter-panel"><label className="search-field"><Search size={19}/><input value={query} onChange={e => { handleStopSpeech(); setQuery(e.target.value); }} placeholder="Hledat verš…" aria-label="Hledat verš"/></label><div className="filter-row"><Filter className="muted shrink-0" size={18}/><select className="field" aria-label="Kategorie" value={category} onChange={e => { handleStopSpeech(); setCategory(e.target.value); }}><option value="">Všechny kategorie</option>{available.map(c => <option key={c}>{c}</option>)}</select><select className="field" aria-label="Úroveň zvládnutí" value={level} onChange={e => { handleStopSpeech(); setLevel(e.target.value); }}><option value="">Všechny úrovně</option>{masteryLevels.map(({level}) => <option key={level} value={level}>{masteryLabel(level)}</option>)}</select><select className="field" aria-label="Řadit" value={sort} onChange={e => setSort(e.target.value)}><option value="new">Nejnovější ve skupině</option><option value="alpha">Podle odkazu ve skupině</option><option value="mastery">Od nejnižší úrovně</option><option value="practice">Naposledy procvičené ve skupině</option></select></div></section>
    {!data.verses.length ? <section className="panel centered-empty"><span className="tile tone-purple"><BookOpen size={28}/></span><h2>Vaše knihovna je zatím prázdná</h2><p className="muted">Přidejte svůj první oblíbený biblický verš.</p><Link to="?novy=1" className="action primary mt-3"><Plus size={18}/> Přidat první verš</Link></section> : !visibleGroups.some(group => group.visible.length) && <p className="panel p-4 mb-4 muted" role="status">Žádný odpovídající verš. Zkuste jiné hledání nebo upravte filtry.</p>}
    <p className="sr-only" role="status">{speakingVerseId ? "Verš se předčítá." : ""}</p>
    <div className="grid gap-6 mt-4">{visibleGroups.map(({level, name, description, verses, visible}) => <section key={level} data-mastery={level} aria-labelledby={'library-level-' + level} className="min-w-0">
      <header className="mastery-group-heading rounded-2xl px-3 py-3 sm:px-4 flex items-start gap-3 mb-3">
        <span className="mastery-number border border-current" aria-hidden="true">{level}</span>
        <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center justify-between gap-x-2"><h2 id={'library-level-' + level} className="font-extrabold"><span className="sr-only">Úroveň {level} · </span>{name}</h2><span className="text-sm font-bold tabular-nums">{visible.length === verses.length ? verseCount(verses.length) : visible.length + ' z ' + verseCount(verses.length)}</span></div><p className="text-sm mt-1">{description}</p></div>
      </header>
      {visible.length ? <div className="verse-grid">{visible.map(v => <article className="panel verse-card flex flex-col" data-mastery={level} key={v.id}>
        <Link to={'?detail=' + encodeURIComponent(v.id)} onClick={() => { if (speakingVerseId !== v.id) handleStopSpeech(); }} className="verse-detail-link block rounded-lg min-w-0 grow">
          <div className="flex items-center justify-between gap-2"><span className="tile mastery-chip" aria-hidden="true"><BookOpen size={21}/></span><ChevronRight className="muted shrink-0" aria-hidden="true" size={19}/></div>
          <h3 className="mt-2 mb-1 text-lg font-extrabold break-words">{v.reference}</h3><p className="verse-excerpt">{v.text}</p>
          <div className="flex flex-wrap gap-2 mt-4"><span className="pill tone-purple max-w-full break-all">{v.category}</span><span className="pill tone-blue max-w-full break-all">{v.translation}</span><MasteryBadge level={level}/></div>
        </Link>
        <div className="verse-card-actions mt-4 flex flex-wrap gap-2">
          <VerseSpeechButton labeled reference={v.reference} playing={speakingVerseId === v.id} onClick={() => handleSpeakVerse(v)}/>
          <Link className="action primary" aria-label={`Procvičovat: ${v.reference}`} to={`/procvicovani?vers=${encodeURIComponent(v.id)}&start=1`}><Zap size={18} aria-hidden="true"/> Procvičovat</Link>
        </div>
      </article>)}</div> : <p className="muted text-sm rounded-2xl border border-dashed border-[var(--line)] px-4 py-3">{verses.length ? 'Žádný verš neodpovídá hledání a filtrům.' : 'V této úrovni zatím nejsou žádné verše.'}</p>}
    </section>)}</div>
    <Dialog open={newVerse || Boolean(edit)} onOpenChange={open => !open && close()}><DialogContent><DialogHeader><DialogTitle>{edit ? 'Upravit verš' : 'Přidat verš'}</DialogTitle><DialogDescription>Vložte odkaz a text v překladu, který se chcete naučit.</DialogDescription></DialogHeader><form key={edit?.id ?? 'new'} onSubmit={save} className="grid gap-3"><label>Biblický odkaz<input autoFocus className="field mt-1" name="reference" defaultValue={edit?.reference} placeholder="Např. Jan 3,16" required maxLength={150}/></label><label>Text verše<textarea className="field mt-1" name="text" defaultValue={edit?.text} required rows={5} maxLength={6000}/></label><div className="grid grid-cols-2 gap-3"><label>Překlad<input className="field mt-1" name="translation" defaultValue={edit?.translation ?? 'ČEP'} required maxLength={80}/></label><label>Kategorie<select className="field mt-1" name="category" defaultValue={edit?.category ?? 'Obecné'}>{available.map(c => <option key={c}>{c}</option>)}</select></label></div><div className="flex justify-end gap-2 mt-2"><button type="button" className="action outline" onClick={close}>Zrušit</button><button className="action primary">Uložit verš</button></div></form></DialogContent></Dialog>
    <Dialog open={Boolean(detail)} onOpenChange={open => !open && close()}><DialogContent>{detail && <><DialogHeader><DialogTitle>{detail.reference}</DialogTitle><DialogDescription>{detail.translation} · {detail.category}</DialogDescription></DialogHeader><blockquote className="verse-quote">{detail.text}</blockquote><div data-mastery={mastery(detail)} className="flex items-center gap-2"><VerseSpeechButton reference={detail.reference} playing={speakingVerseId === detail.id} onClick={() => handleSpeakVerse(detail)}/><MasteryBadge level={mastery(detail)}/></div><div className="detail-numbers mastery-detail-numbers"><span><strong>{detail.correctCount}</strong> Správně</span><span><strong>{detail.mistakesCount}</strong> Chybně</span></div><p className="muted text-sm">Přidáno: {dateLabel(detail.createdAt)}<br/>Naposledy procvičeno: {detail.lastPracticedAt ? dateLabel(detail.lastPracticedAt) : 'zatím nikdy'}</p>{confirm ? <div className="flex flex-wrap gap-2 items-center"><strong className="w-full">Opravdu smazat tento verš?</strong><button className="action outline" onClick={() => setConfirm(false)}>Ponechat</button><button className="action danger" onClick={() => { if (!commit({kind:'delete', payload:{id:detail.id}})) { toast.error('Smazání se nepodařilo uložit.'); return; } close(); toast.success('Verš byl smazán.'); }}>Smazat verš</button></div> : <div className="flex flex-wrap gap-2"><Link className="action primary" to={`/procvicovani?vers=${encodeURIComponent(detail.id)}`}><Zap size={18}/> Procvičit</Link><button className="action outline" onClick={() => { handleStopSpeech(); setParams({upravit:detail.id}); }}><Pencil size={16}/> Upravit</button><button className="icon-button text-red-600" onClick={() => setConfirm(true)} aria-label="Smazat verš"><Trash2 size={19}/></button></div>}</>}</DialogContent></Dialog>
  </div>;
}
function VerseSpeechButton({reference, playing, onClick, labeled = false}: {reference: string; playing: boolean; onClick: () => void; labeled?: boolean}) {
  return <button type="button" className={labeled ? 'action outline verse-speech' : 'icon-button verse-speech'} aria-label={`${labeled ? 'Poslechnout' : 'Předčítání'}: ${reference}`} aria-pressed={playing} title={playing ? 'Zastavit čtení' : 'Přečíst verš'} onClick={onClick}>
    {playing ? <Square size={17} fill="currentColor" aria-hidden="true"/> : <Volume2 size={20} aria-hidden="true"/>}
    {labeled && 'Poslechnout'}
  </button>;
}
