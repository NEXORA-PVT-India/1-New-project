import { createClient } from '@supabase/supabase-js';

// Replace these values with your Supabase project URL and public key
const SUPABASE_URL = 'https://bigknczwovdktaflevys.supabase.co/rest/v1/';
const SUPABASE_PUBLIC_KEY = 'sb_publishable_Ul4syMelw_NXQX-_Fn0vEg_cgNkdDK1';

const supabaseBaseUrl = SUPABASE_URL.replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');

function getBrowserStorage() {
  if (typeof window === 'undefined') return undefined;
  try {
    // Clear any legacy persistent auth token from localStorage so closed tabs/visits
    // never bypass the email & password sign-in screen.
    if (window.localStorage) {
      for (let i = window.localStorage.length - 1; i >= 0; i--) {
        const key = window.localStorage.key(i);
        if (key && /^sb-.*-auth-token$/i.test(key)) {
          window.localStorage.removeItem(key);
        }
      }
    }
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

export const supabase = createClient(supabaseBaseUrl, SUPABASE_PUBLIC_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storage: getBrowserStorage()
  }
});

export function createIsolatedAuthClient() {
  return createClient(supabaseBaseUrl, SUPABASE_PUBLIC_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false
    }
  });
}
