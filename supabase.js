/* ══════════════════════════════════════════════════════════════
   سكن (Sakan) — Supabase Client Singleton
   Backend-as-a-Service Connection Layer
   ══════════════════════════════════════════════════════════════ */

import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

// Validate credentials exist at startup
if (!supabaseUrl || !supabaseAnonKey) {
  console.error('❌ CRITICAL: Supabase credentials missing from .env!');
  console.error('   Required: VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY');
}

// Always create the real client — no null fallbacks
export const supabase = createClient(
  supabaseUrl || '',
  supabaseAnonKey || ''
);

// Connection is valid when both env vars are present
export const isSupabaseConnected = () => !!(supabaseUrl && supabaseAnonKey);

console.log(`🔌 Supabase client initialized — URL: ${supabaseUrl ? '✅' : '❌'}, Key: ${supabaseAnonKey ? '✅' : '❌'}`);
