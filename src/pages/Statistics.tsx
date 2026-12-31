import { useState } from 'react';
import { BarChart3, BookCheck, Flame, ListChecks, Target, Trophy, Zap } from 'lucide-react';
import { useStudy } from '@/context/StudyContext';
import { dateLabel, modeNames, modes, previousDay } from '@/lib/versik';
import { masteryGroups, masteryLabel, verseCount } from '@/lib/masteryLevels';
import '@/components/mastery.css';

export function Statistics() {
  const {data, stats} = useStudy();
  const [range, setRange] = useState(7);
  const answers = stats.correct + stats.mistakes;
  const percent = (n: number, total: number) => total ? `${Math.round(n / total * 100)} %` : '—';
  const days = Array.from({length:range}, (_,i) => previousDay(stats.today, range - i - 1));
  const maxXP = Math.max(10, ...days.map(d => stats.days[d]?.xp ?? 0));
  const cards = [{icon:Zap, name:'Celkové XP', value:stats.xp, tone:'yellow'}, {icon:BookCheck, name:'Naučené verše', value:stats.learned, tone:'purple'}, {icon:ListChecks, name:'Procvičené úlohy', value:stats.exercises, tone:'blue'}, {icon:Target, name:'Úspěšnost', value:percent(stats.correct, answers), tone:'green'}, {icon:Flame, name:'Aktuální série', value:`${stats.streak} dní`, tone:'orange'}, {icon:Trophy, name:'Nejdelší série', value:`${stats.best} dní`, tone:'orange'}];
  const groups = masteryGroups(data.verses);
  const total = data.verses.length;
  return <div className="inner-page"><header className="page-heading"><div><p className="eyebrow text-accent">VÁŠ POKROK</p><h1 className="page-title">Statistiky</h1><p className="muted">Od prvního verše až k těm, které znáte zpaměti.</p></div></header>
    <div className="stats-grid">{cards.map(({icon:Icon,name,value,tone}) => <article key={name} className="panel stat-card"><span className={`tile tone-${tone}`}><Icon size={22}/></span><strong>{value}</strong><p className="muted text-sm">{name}</p></article>)}</div>
    <section className="panel stat-section mt-5"><div className="section-heading flex-wrap"><div className="flex gap-3 items-center"><span className="tile tone-purple"><BarChart3 size={22}/></span><div><h2>Denní aktivita</h2><p className="muted text-sm">Získané XP a počet úloh za den</p></div></div><div className="segments">{[7,28].map(n => <button key={n} type="button" aria-pressed={range === n} onClick={() => setRange(n)}>{n} dní</button>)}</div></div>
    <div className="chart" aria-label="Získané XP po dnech">{days.map((d,i) => {const xp = stats.days[d]?.xp ?? 0, n = stats.days[d]?.exercises ?? 0; return <div className="bar-shell" key={d} title={`${dateLabel(d)}: ${xp} XP, ${n} úloh`} aria-label={`${dateLabel(d)}: ${xp} XP, ${n} úloh`}><span className={n ? 'bar-logged' : ''} style={{height:`${Math.max(3, xp / maxXP * 100)}%`}}/><small>{range === 7 || i % 7 === 0 || i === range-1 ? dateLabel(d).split('.').slice(0,2).join('.') + '.' : '\u00a0'}</small></div>;})}</div><p className="muted text-sm mt-3">{new Set(data.answers.map(a => a.lesson)).size} zahájených lekcí s alespoň jednou zodpovězenou úlohou</p></section>
    <div className="stats-detail-grid mt-5"><section className="panel stat-section"><h2>Zvládnutí veršů</h2><p className="muted text-sm mb-4">Podíl z celé knihovny · {verseCount(total)}</p>
      <div className="grid gap-4">{groups.map(({level, name, description, verses}) => {
        const share = total ? 100 * verses.length / total : 0;
        return <div data-mastery={level} key={level} className="grid gap-2.5 border-t border-[var(--line)] pt-3">
          <div className="flex items-start gap-3"><span className="mastery-number" aria-hidden="true">{level}</span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center justify-between gap-x-2"><h3 className="font-extrabold"><span className="sr-only">Úroveň {level} · </span>{name}</h3><span className="pill mastery-chip tabular-nums">{verseCount(verses.length)}</span></div><p className="muted mt-1 text-xs">{description}</p></div></div>
          <div className="progress-track mastery-progress" role={total ? 'meter' : undefined} aria-hidden={!total || undefined} aria-label={total ? masteryLabel(level) : undefined} aria-valuemin={total ? 0 : undefined} aria-valuemax={total || undefined} aria-valuenow={total ? verses.length : undefined} aria-valuetext={total ? `${verseCount(verses.length)} z celkových ${total}` : undefined}><span style={{width: `${share}%`}}/></div>
        </div>;
      })}</div>
    </section>
    <section className="panel stat-section"><h2>Herní režimy</h2><p className="muted text-sm mb-4">Správné odpovědi a úspěšnost</p>{modes.map(mode => {const m = stats.byMode[mode]; const prior = data.prior.modes[mode] ?? 0; return <div className="mode-stat" key={mode}><div><strong>{modeNames[mode]}</strong><p className="muted text-xs">{m.correct}/{m.total} správně{prior > 0 ? ` · ${prior} starších úloh bez detailu` : ''}</p></div><span className="pill tone-purple">{percent(m.correct,m.total)}</span></div>;})}</section></div>
  </div>;
}
