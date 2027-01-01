import { supabase } from '@/integrations/supabase/client';
import { snapshotSchema } from '@/lib/versik';
import { readGuestStudy } from '@/services/guestStudy';
import { hashInitialSyncSecret } from '@/services/registration';

const draftKey = (hash: string) => `versik:v3:registration:${hash}`;

export async function registerStudyAccount(email: string, password: string, emailRedirectTo: string) {
  if (new URL(emailRedirectTo).origin !== 'https://versik.vercel.app') throw new Error('Registrace musí používat produkční callback.');
  const snapshot = snapshotSchema.parse(readGuestStudy());
  const secret = Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2, '0')).join('');
  const hash = await hashInitialSyncSecret(`study:${secret}`);
  if (!hash) throw new Error('Could not prepare registration');
  // Each attempt keeps its own snapshot; an uncertain response must not discard an earlier one.
  localStorage.setItem(draftKey(hash), JSON.stringify({ secret, snapshot }));
  return supabase.auth.signUp({ email, password, options: { emailRedirectTo, data: { study_signup_hash: hash } } });
}

export async function transferStudyRegistration(userId: string, signal: AbortSignal): Promise<'ready' | 'missing'> {
  const { data: hash, error } = await supabase.rpc('pending_study_registration', { p_user_id: userId }).abortSignal(AbortSignal.any([signal, AbortSignal.timeout(15_000)]));
  signal.throwIfAborted();
  if (error) throw error;
  if (!hash) return 'ready';

  const raw = localStorage.getItem(draftKey(hash));
  if (!raw) return 'missing';
  const draft = JSON.parse(raw);
  const snapshot = snapshotSchema.parse(draft.snapshot);
  const { data: completed, error: transferError } = await supabase.rpc('complete_study_registration', {
    p_user_id: userId, p_secret: draft.secret, p_snapshot: snapshot,
  }).abortSignal(AbortSignal.any([signal, AbortSignal.timeout(15_000)]));
  signal.throwIfAborted();
  if (transferError || !completed) throw transferError ?? new Error('Registration transfer not complete');
  localStorage.removeItem(draftKey(hash));
  return 'ready';
}
