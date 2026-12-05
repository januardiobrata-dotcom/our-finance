import { createClient } from '@supabase/supabase-js';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './config';
import { RemoteError, type Profile, type Remote } from './sync';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
});
const isNetwork = (m: string) => /fetch|network|load failed|timeout|offline/i.test(m);
const fail = (e: { message?: string }) => { const m = e.message ?? String(e); return new RemoteError(isNetwork(m) ? 'network' : 'rejected', m); };

export const supabaseRemote: Remote = {
  async postTx(p) {
    const { data, error } = await supabase.rpc('post_transaction', { p_tx: p });
    if (error) throw fail(error);
    return data as string;
  },
  async pull(since) {
    const { data, error } = await supabase.rpc('pull_changes', { p_since: since });
    if (error) throw fail(error);
    return data as { rows: never[]; max_seq: number };
  },
};
/** Profil pengguna terdaftar; null = akun Google ini tidak terdaftar; 'offline' = tidak bisa memastikan. */
export async function fetchProfile(): Promise<Profile | null | 'offline'> {
  const { data, error } = await supabase.rpc('my_profile');
  if (error) return isNetwork(error.message ?? '') ? 'offline' : null;
  return (data as Profile | null) ?? null;
}
export const signInGoogle = () => supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
export const signOut = () => supabase.auth.signOut();
