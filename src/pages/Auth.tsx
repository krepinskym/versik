import { useState } from 'react';
import { Auth } from '@supabase/auth-ui-react';
import { ThemeSupa } from '@supabase/auth-ui-shared';
import { BookOpen, ArrowLeft } from 'lucide-react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useSession } from '@/context/StudyContext';
import { StudyArt } from '@/components/StudyArt';
import { toast } from 'sonner';

const redirect = (path: string) => new URL(path, window.location.origin).href;
const translations = { variables: {
  sign_in: { email_label: 'E-mail', password_label: 'Heslo', email_input_placeholder: 'vas@email.cz', password_input_placeholder: 'Vaše heslo', button_label: 'Přihlásit se', loading_button_label: 'Přihlašování…' },
  sign_up: { email_label: 'E-mail', password_label: 'Heslo', email_input_placeholder: 'vas@email.cz', password_input_placeholder: 'Nejméně 6 znaků', button_label: 'Vytvořit účet', loading_button_label: 'Vytváření účtu…', confirmation_text: 'Potvrďte svůj e-mail odkazem, který jsme vám poslali.' },
  forgotten_password: { email_label: 'E-mail', email_input_placeholder: 'vas@email.cz', button_label: 'Odeslat odkaz', loading_button_label: 'Odesílání…', confirmation_text: 'Pokud účet existuje, přijde vám e-mail s odkazem pro obnovu hesla.' },
} };
const localization = {
  ...translations,
  variables: {
    ...translations.variables,
    sign_in: { ...translations.variables.sign_in, link_text: 'Máte účet? Přihlaste se' },
    sign_up: { ...translations.variables.sign_up, link_text: 'Nemáte účet? Zaregistrujte se' },
    forgotten_password: { ...translations.variables.forgotten_password, link_text: 'Zapomněli jste heslo?' },
  },
};

export function Login() {
  const {session, recovery} = useSession();
  const [view, setView] = useState<'sign_in' | 'sign_up' | 'forgotten_password'>('sign_in');
  const observer = (element: HTMLDivElement | null) => {
    if (!element) return;
    const translate = () => {
      for (const el of element.querySelectorAll<HTMLElement>('.auth-message')) {
        const raw = el.textContent ?? '';
        if (!/[a-z]/i.test(raw) || /[ěščřžýáíéůúťďňó]/i.test(raw)) continue;
        if (/invalid login credentials/i.test(raw)) el.textContent = 'E-mail nebo heslo nesouhlasí.';
        else if (/email not confirmed/i.test(raw)) el.textContent = 'Nejprve potvrďte svůj e-mail.';
        else if (/password/i.test(raw)) el.textContent = 'Zkontrolujte heslo a požadavky na jeho délku.';
        else if (/rate limit/i.test(raw)) el.textContent = 'Příliš mnoho pokusů. Zkuste to za chvíli.';
        else if (/already registered/i.test(raw)) el.textContent = 'Tento e-mail je již zaregistrován.';
        else el.textContent = 'Akci se nepodařilo provést. Zkontrolujte připojení a údaje.';
      }
    };
    const watcher = new MutationObserver(translate); watcher.observe(element, {childList: true, subtree: true, characterData: true});
    return () => watcher.disconnect();
  };
  if (recovery) return <Navigate to="/obnovit-heslo" replace/>;
  if (session) return <Navigate to="/" replace/>;
  return <AuthFrame title={view === 'sign_up' ? 'Vytvořte si účet' : view === 'forgotten_password' ? 'Obnova hesla' : 'Vítejte zpátky'}>
    <p className="muted mb-5">{view === 'forgotten_password' ? 'Pošleme vám odkaz pro nastavení nového hesla.' : 'S účtem budete mít verše i pokrok na všech svých zařízeních.'}</p>
    <div ref={observer}>
      <Auth key={view} supabaseClient={supabase} view={view} showLinks={false} providers={[]} redirectTo={redirect(view === 'forgotten_password' ? '/obnovit-heslo' : '/auth/callback')} localization={localization} theme="light" appearance={{ theme: ThemeSupa, className: { message: 'auth-message' }, variables: { default: { colors: { brand: '#6a3bc1', brandAccent: '#5930a8', brandButtonText: 'white' }, radii: { borderRadiusButton: '12px', inputBorderRadius: '12px' }, space: { buttonPadding: '12px 16px', inputPadding: '12px' } } } }}/>
    </div>
    <div className="mt-5 flex flex-wrap gap-4 text-sm">
      {view !== 'sign_in' && <button className="text-link" onClick={() => setView('sign_in')}>Přihlásit se</button>}
      {view !== 'sign_up' && <button className="text-link" onClick={() => setView('sign_up')}>Vytvořit účet</button>}
      {view === 'sign_in' && <button className="text-link" onClick={() => setView('forgotten_password')}>Zapomněli jste heslo?</button>}
    </div>
  </AuthFrame>;
}
function AuthFrame({title, children}: {title: string; children: React.ReactNode}) {
  return <main className="auth-page"><section className="panel auth-panel"><Link to="/" className="brand"><span className="brand-icon"><BookOpen size={22}/></span> Veršík<span className="brand-dot">.</span></Link><h1 className="page-title mt-8">{title}</h1>{children}<Link to="/" className="text-link inline-flex items-center gap-2 mt-7"><ArrowLeft size={16}/> Zpět do Veršíku</Link></section><aside className="auth-art"><StudyArt className="w-full max-w-sm"/><p>Slovo, které<br/>zůstává.</p></aside></main>;
}
export function AuthCallback() {
  const {session, loading, recovery} = useSession();
  const {search} = useLocation();
  const hasError = new URLSearchParams(`${search.slice(1)}&${window.location.hash.slice(1)}`).has('error');
  if (loading) return <main className="loading-page">Ověřujeme odkaz…</main>;
  if (recovery) return <Navigate to="/obnovit-heslo" replace/>;
  if (session && !hasError) return <Navigate to="/" replace/>;
  return <AuthFrame title="Odkaz se nepodařilo ověřit"><p className="muted">Platnost odkazu možná vypršela nebo již byl použit.</p><Link to="/prihlaseni" className="action primary mt-5">Přejít k přihlášení</Link></AuthFrame>;
}
export function Recovery() {
  const {session, loading, finishRecovery} = useSession();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  if (loading) return <main className="loading-page">Ověřujeme odkaz…</main>;
  return <AuthFrame title="Nastavte nové heslo">{session ? <form className="grid gap-4 mt-5" onSubmit={async e => {
    e.preventDefault(); const password = String(new FormData(e.currentTarget).get('password')); setBusy(true);
    const {error} = await supabase.auth.updateUser({password});
    if (error) { const messages: Record<string, string> = { same_password: 'Nové heslo musí být jiné než staré.', weak_password: 'Zvolte silnější heslo.' }; toast.error(messages[error.code ?? ''] ?? 'Heslo se nepodařilo změnit. Zkuste to znovu.'); setBusy(false); return; }
    const {error: signOutError} = await supabase.auth.signOut({scope: 'local'}); finishRecovery();
    toast.success(signOutError ? 'Heslo bylo změněno.' : 'Heslo bylo změněno. Přihlaste se novým heslem.');
    navigate(signOutError ? '/' : '/prihlaseni', {replace: true});
  }}><label>Nové heslo<input className="field mt-1" type="password" name="password" required minLength={6} autoComplete="new-password"/></label><button className="action primary" disabled={busy}>{busy ? 'Ukládání…' : 'Změnit heslo'}</button></form> : <p className="muted mt-3">Odkaz není platný. <Link className="text-link" to="/prihlaseni">Vyžádejte si nový při přihlášení.</Link></p>}</AuthFrame>;
}
