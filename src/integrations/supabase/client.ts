import { createClient } from "@supabase/supabase-js";

const useConfiguredProject = Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY && import.meta.env.VITE_SUPABASE_URL !== 'https://your-project.supabase.co');
export const isSupabaseConfigured = true;

export const supabase = createClient(
  useConfiguredProject ? import.meta.env.VITE_SUPABASE_URL : 'https://bkaaigpbgwtecxkzgies.supabase.co',
  useConfiguredProject ? import.meta.env.VITE_SUPABASE_ANON_KEY : 'sb_publishable_T1U4rWVgVNLEOPIkeoxC4g_bvRPmmvp',
  { auth: { persistSession: true, autoRefreshToken: true, flowType: 'implicit' } },
);
