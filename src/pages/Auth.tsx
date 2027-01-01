import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { BookOpen, ArrowLeft } from 'lucide-react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useSession } from '@/context/StudyContext';
import { StudyArt } from '@/components/StudyArt';
import { registerStudyAccount } from '@/services/studyRegistration';
import { publicAuthCallbackUrl, publicPasswordResetUrl, authErrorFromLocation } from '@/services/authRedirect';
import { toast } from 'sonner';

const redirect = (path: string) => path === '/auth/callback' ? publicAuthCallbackUrl() : publicPasswordResetUrl();
const errorMessage = (message: string) => {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) return 'E-mail nebo heslo nesouhlasí.';
  if (lower.includes('email not confirmed')) return 'Nejprve potvrďte svůj e-mail.';
  if (lower.includes('already registered')) return 'Tento e-mail je již zaregistrován.';
  if (lower.includes('rate limit')) return 'Příliš mnoho pokusů. Zkuste to za chvíli.';
  if (lower.includes('password')) return 'Zkontrolujte heslo a požadavky na jeho délku.';
  return 'Akci se nepodařilo provést. Zkontrolujte připojení a údaje.';
};

type View = 'sign_in' | 'sign_up' | 'forgotten_password';

export function Login() {
  const {session, recovery} = useSession();
  const [view, setView] = useState<View>('sign_in');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const title = view === 'sign_up' ? 'Vytvořte si účet' : view === 'forgotten_password' ? 'Obnova hesla' : 'Vítejte zpátky';

  if (recovery) return <Navigate to="/obnovit-heslo" replace/>;
  if (session) return <Navigate to="/" replace/>;

  const changeView = (next: View) => { setView(next); setMessage(null); setSuccess(null); };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true); setMessage(null); setSuccess(null);
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');
    try {
      if (view === 'forgotten_password') {
        const {error} = await supabase.auth.resetPasswordForEmail(email, {redirectTo: redirect('/obnovit-heslo')});
        if (error) throw error;
        setSuccess('Pokud účet existuje, přijde vám e-mail s odkazem pro obnovu hesla.');
      } else if (view === 'sign_up') {
        const {data, error} = await registerStudyAccount(email, password, redirect('/auth/callback'));
        if (error) throw error;
        setSuccess(data.session ? 'Účet byl vytvořen.' : 'Potvrďte svůj e-mail. Odkaz otevřete ve stejném prohlížeči, aby se přenesla vaše knihovna.');
      } else {
        const {error} = await supabase.auth.signInWithPassword({email, password});
        if (error) throw error;
      }
    } catch (error) {
      setMessage(errorMessage(error instanceof Error ? error.message : 'unknown'));
    } finally { setBusy(false); }
  };

  return <AuthFrame title={title}>
    <p className="muted mb-5">{view === 'forgotten_password' ? 'Pošleme vám odkaz pro nastavení nového hesla.' : 'S účtem budete mít verše i pokrok na všech svých zařízeních.'}</p>
    <form className="grid gap-4" onSubmit={submit} aria-label={view === 'sign_up' ? 'Registrace' : view === 'forgotten_password' ? 'Obnova hesla' : 'Přihlášení'}>
      <label>E-mail<input className="field mt-1" type="email" name="email" placeholder="vas@email.cz" autoComplete="email" required /></label>
      {view !== 'forgotten_password' && <label>Heslo<input className="field mt-1" type="password" name="password" placeholder={view === 'sign_up' ? 'Nejméně 6 znaků' : 'Vaše heslo'} autoComplete={view === 'sign_up' ? 'new-password' : 'current-password'} minLength={6} required /></label>}
      {message && <p className="auth-error" role="alert">{message}</p>}
      {success && <p className="auth-success" role="status">{success}</p>}
      <button className="action primary" type="submit" disabled={busy}>{busy ? 'Zpracování…' : view === 'sign_up' ? 'Vytvořit účet' : view === 'forgotten_password' ? 'Odeslat odkaz' : 'Přihlásit se'}</button>
    </form>
    <div className="mt-5 flex flex-wrap gap-4 text-sm">
      {view !== 'sign_in' && <button className="text-link" type="button" onClick={() => changeView('sign_in')}>Přihlásit se</button>}
      {view !== 'sign_up' && <button className="text-link" type="button" onClick={() => changeView('sign_up')}>Vytvořit účet</button>}
      {view === 'sign_in' && <button className="text-link" type="button" onClick={() => changeView('forgotten_password')}>Zapomněli jste heslo?</button>}
    </div>
  </AuthFrame>;
}

function AuthFrame({title, children}: {title: string; children: ReactNode}) {
  return <main className="auth-page"><section className="panel auth-panel"><Link to="/" className="brand"><span className="brand-icon"><BookOpen size={22}/></span> Veršík<span className="brand-dot">.</span></Link><h1 className="page-title mt-8">{title}</h1>{children}<Link to="/" className="text-link inline-flex items-center gap-2 mt-7"><ArrowLeft size={16}/> Zpět do Veršíku</Link></section><aside className="auth-art"><StudyArt className="w-full max-w-sm"/><p>Slovo, které<br/>zůstává.</p></aside></main>;
}

export function AuthCallback() {
  const {session, loading, recovery} = useSession();
  const location = useLocation();
  const [processing, setProcessing] = useState(true);
  const [callbackError, setCallbackError] = useState<{code: string; description: string} | null>(null);
  const [resendEmail, setResendEmail] = useState('');
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);

  useEffect(() => {
    let active = true;
    const error = authErrorFromLocation(window.location);
    const code = new URLSearchParams(window.location.search).get('code');
    const marker = code ? `versik:auth-callback:${code}` : null;
    const exchange = async () => {
      try {
        if (error) {
          if (active) setCallbackError(error);
          return;
        }
        if (code && !sessionStorage.getItem(marker!)) {
          const result = await supabase.auth.exchangeCodeForSession(code);
          if (result.error) throw result.error;
          sessionStorage.setItem(marker, '1');
          window.history.replaceState({}, document.title, '/auth/callback');
        }
        if (active) setCallbackError(null);
      } catch (caught) {
        if (active) setCallbackError({code: 'callback_failed', description: caught instanceof Error ? caught.message : ''});
      } finally {
        if (active) setProcessing(false);
      }
    };
    void exchange();
    return () => { active = false; };
  }, [location.search, session]);

  const resend = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setResending(true); setResent(false);
    const {error} = await supabase.auth.resend({type: 'signup', email: resendEmail.trim(), options: {emailRedirectTo: publicAuthCallbackUrl()}});
    if (error) setCallbackError({code: error.code ?? 'resend_failed', description: error.message});
    else setResent(true);
    setResending(false);
  };

  if (processing || loading) return <main className="loading-page">Ověřujeme potvrzovací odkaz…</main>;
  if (recovery) return <Navigate to="/obnovit-heslo" replace/>;
  if (session && !callbackError) return <Navigate to="/" replace/>;
  const expired = callbackError?.code === 'otp_expired' || callbackError?.code === 'access_denied' || callbackError?.code === 'callback_failed';
  return <AuthFrame title="Potvrzení e-mailu se nepodařilo dokončit">
    <p className="muted">{expired ? 'Odkaz je neplatný, vypršel nebo už byl použit. Požádejte o nový potvrzovací e-mail.' : 'Potvrzovací odkaz se nepodařilo zpracovat.'}</p>
    <form className="grid gap-3 mt-5" onSubmit={resend} aria-label="Nový potvrzovací e-mail">
      <label>E-mail<input className="field mt-1" type="email" value={resendEmail} onChange={event => setResendEmail(event.target.value)} required autoComplete="email"/></label>
      <button className="action primary" disabled={resending}>{resending ? 'Odesílání…' : 'Poslat nový potvrzovací e-mail'}</button>
    </form>
    {resent && <p className="auth-success mt-3" role="status">Nový potvrzovací e-mail byl odeslán. Použijte nejnovější odkaz.</p>}
    <Link to="/prihlaseni" className="text-link inline-block mt-5">Zpět k přihlášení</Link>
  </AuthFrame>;
}

export function Recovery() {
  const {session, loading, signOut} = useSession();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  if (loading) return <main className="loading-page">Ověřujeme odkaz…</main>;
  return <AuthFrame title="Nastavte nové heslo">{session ? <form className="grid gap-4 mt-5" onSubmit={async e => {
    e.preventDefault(); const password = String(new FormData(e.currentTarget).get('password')); setBusy(true);
    const {error} = await supabase.auth.updateUser({password});
    if (error) { toast.error(errorMessage(error.message)); setBusy(false); return; }
    const signedOut = await signOut();
    toast.success('Heslo bylo změněno.');
    navigate(signedOut ? '/prihlaseni' : '/', {replace: true});
  }}><label>Nové heslo<input className="field mt-1" type="password" name="password" required minLength={6} autoComplete="new-password"/></label><button className="action primary" disabled={busy}>{busy ? 'Ukládání…' : 'Změnit heslo'}</button></form> : <p className="muted mt-3">Odkaz není platný. <Link className="text-link" to="/prihlaseni">Vyžádejte si nový při přihlášení.</Link></p>}</AuthFrame>;
}
