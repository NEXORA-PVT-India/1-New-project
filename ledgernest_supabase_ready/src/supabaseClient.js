import { createClient } from '@supabase/supabase-js';

// Replace these values with your Supabase project URL and public key
const SUPABASE_URL = 'https://bigknczwovdktaflevys.supabase.co/rest/v1/';
const SUPABASE_PUBLIC_KEY = 'sb_publishable_Ul4syMelw_NXQX-_Fn0vEg_cgNkdDK1';

const supabaseBaseUrl = SUPABASE_URL.replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');

export const supabase = createClient(supabaseBaseUrl, SUPABASE_PUBLIC_KEY);
