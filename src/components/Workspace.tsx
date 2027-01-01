import { useEffect } from 'react';
import { BarChart3, BookOpen, CloudOff, Flame, Heart, House, LogIn, Sparkles, UserRound, Zap } from 'lucide-react';
import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { StudyProvider, useSession, useStudy } from '@/context/StudyContext';

const navigation = [
  {to: '/', label: 'Domů', icon: House}, {to: '/verze', label: 'Moje verše', icon: BookOpen},
  {to: '/procvicovani', label: 'Procvičování', icon: Sparkles}, {to: '/statistiky', label: 'Statistiky', icon: BarChart3}, {to: '/profil', label: 'Profil', icon: UserRound},
];
export function Workspace() {
  const {session, loading, recovery, signal} = useSession();
  if (loading) return <main className="loading-page">Načítáme Veršík…</main>;
  if (recovery) return <Navigate to="/obnovit-heslo" replace/>;
  return <StudyProvider key={session?.user.id ?? 'guest'} userId={session?.user.id} ownerSignal={signal}><Layout/></StudyProvider>;
}
function Layout() {
  const {session, signOut} = useSession();
  const {data, stats, sync, waiting} = useStudy();
  const route = useLocation();
  const title = navigation.find(n => n.to === route.pathname)?.label ?? 'Domů';
  useEffect(() => { window.scrollTo(0, 0); document.title = `${title} · Veršík`; }, [route.pathname, title]);
  const displayName = data.settings.name || session?.user.email?.split('@')[0] || 'Host';
  return <div className="study-app" data-theme={data.settings.theme} data-motion={data.settings.motion}>
    <aside className="sidebar">
      <Link to="/" className="brand"><span className="brand-icon"><BookOpen size={23}/></span><span>Veršík<span className="brand-dot">.</span><small>VERŠ ZA VERŠEM</small></span></Link>
      <nav aria-label="Hlavní navigace"><p className="eyebrow nav-label">PŘEHLED</p>{navigation.map(({to, label, icon: Icon}) => <NavLink end key={to} to={to} className="nav-item"><Icon size={21}/><span>{label}</span></NavLink>)}</nav>
      <div className="sidebar-user"><span className="avatar">{displayName[0].toUpperCase()}</span><div className="min-w-0 flex-1"><strong className="block truncate">{displayName}</strong><small className="muted">{session ? 'Můj účet' : 'Režim hosta'}</small></div><Link className="icon-button" to={session ? '/profil' : '/prihlaseni'} aria-label={session ? 'Můj účet' : 'Přihlásit se'}>{session ? <UserRound size={18}/> : <LogIn size={18}/>}</Link></div>
    </aside>
    <div className="workspace">
      <header className="topbar"><div className="topbar-inner"><span className="hidden sm:inline top-title">{title}</span><Link to="/" className="brand sm:hidden"><span className="brand-icon"><BookOpen size={18}/></span>Veršík<span className="brand-dot">.</span></Link><div className="top-metrics"><Link to="/statistiky" className="metric-chip tone-orange" aria-label={`Denní série: ${stats.streak}`}><Flame size={18} fill="currentColor"/>{stats.streak}</Link><Link to="/statistiky" className="metric-chip tone-yellow" aria-label={`Zkušenosti: ${stats.xp} XP`}><Zap size={18} fill="currentColor"/>{stats.xp}<span className="hidden sm:inline">XP</span></Link><Link to="/profil#srdicka" className="metric-chip tone-red" aria-label={`Srdíčka: ${stats.hearts} z 5`}><Heart size={17} fill="currentColor"/>{stats.hearts}</Link></div></div></header>
      <main className="content" id="obsah">
        {(sync === 'offline' || sync === 'error') && <div className="sync-banner" role="status"><CloudOff size={19}/>{waiting ? 'Knihovnu se zatím nepodařilo načíst. Po připojení to zkusíme znovu.' : sync === 'offline' ? 'Jste offline. Změny uložíme tady a odešleme po připojení.' : 'Synchronizace se nezdařila. Změny zůstávají na tomto zařízení a spojení zkusíme znovu.'}</div>}
        {sync === 'transfer' ? <section className="panel p-5"><h2>Přenos knihovny čeká na dokončení</h2><p className="muted mt-2" role="status">Přihlaste se v prohlížeči, ve kterém jste se registrovali. Tam je uložená knihovna připravená k přenosu.</p><button className="action outline mt-4" onClick={() => void signOut()}>Odhlásit se</button></section> : !waiting ? <Outlet/> : <>
          {sync === 'busy' && <p className="muted py-10" role="status">Načítáme vaši knihovnu…</p>}
          {sync !== 'busy' && <button className="action outline" onClick={() => void signOut()}>Odhlásit se</button>}
        </>}
      </main>
    </div>
  </div>;
}
