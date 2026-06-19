/* ══════════════════════════════════════════════════════════════
   سكن (Sakan) — Auth Module
   Google OAuth via Supabase — NO SIMULATION FALLBACKS
   ══════════════════════════════════════════════════════════════ */

import { supabase } from './supabase.js';

// ── Auth state cache ──
let currentUser = null;
let currentSession = null;

/**
 * Sign in with Google OAuth via Supabase.
 * ALWAYS triggers the real OAuth redirect — no simulation.
 */
export async function signInWithGoogle() {
  console.log('🔐 signInWithGoogle() — triggering real Google OAuth...');

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: window.location.origin,
      queryParams: {
        access_type: 'offline',
        prompt: 'consent',
      }
    }
  });

  if (error) {
    console.error('❌ Google OAuth error:', error.message);
    throw error;
  }

  console.log('✅ OAuth redirect URL generated:', data?.url);
  return data;
}

/**
 * Sign out the current user.
 */
export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) console.error('❌ Sign out error:', error.message);
  currentUser = null;
  currentSession = null;
}

/**
 * Get the current session.
 */
export async function getSession() {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error) {
    console.error('❌ getSession error:', error.message);
    return null;
  }
  currentSession = session;
  return session;
}

/**
 * Get the user's role from public.users table.
 * Defaults to 'student' if not found (new signups).
 */
export async function getUserRole(userId) {
  const { data, error } = await supabase
    .from('users')
    .select('role')
    .eq('id', userId)
    .single();

  if (error || !data) {
    console.warn('⚠️ Could not fetch user role (table may not exist yet), defaulting to student');
    return 'student';
  }

  return data.role;
}

/**
 * Upgrade a student to host role in public.users table.
 */
export async function upgradeToHost(userId) {
  const { error } = await supabase
    .from('users')
    .update({ role: 'host' })
    .eq('id', userId);

  if (error) {
    console.error('❌ Role upgrade error:', error.message);
    throw error;
  }

  return { success: true };
}

/**
 * Initialize the auth state change listener.
 * Calls the provided callback with { event, session, user, role }.
 * 
 * @param {function} onAuthChange - Callback: ({ event, session, user, role }) => void
 */
export function initAuthListener(onAuthChange) {
  console.log('🔐 Initializing Supabase auth listener...');

  const { data: { subscription } } = supabase.auth.onAuthStateChange(
    async (event, session) => {
      console.log(`🔐 Auth event: ${event}`);
      currentSession = session;
      currentUser = session?.user || null;

      let role = 'student';
      if (currentUser) {
        role = await getUserRole(currentUser.id);
      }

      onAuthChange({
        event,
        session,
        user: currentUser,
        role,
      });
    }
  );

  return subscription;
}

/**
 * Get the current cached user.
 */
export function getCurrentUser() {
  return currentUser;
}

/**
 * Get display name from user metadata.
 */
export function getUserDisplayName(user) {
  if (!user) return 'مستخدم';
  return user.user_metadata?.full_name 
    || user.user_metadata?.name 
    || user.email?.split('@')[0] 
    || 'مستخدم';
}

/**
 * Get avatar URL from user metadata (Google profile picture).
 */
export function getUserAvatar(user) {
  if (!user) return null;
  return user.user_metadata?.avatar_url 
    || user.user_metadata?.picture 
    || null;
}
