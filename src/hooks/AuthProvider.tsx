import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured } from '@/config/env';
import { AuthContext } from '@/hooks/auth-context';
import { clearSignedPdfCache } from '@/services/access';
import { clearPdfCache } from '@/services/pdfCache';
import { getSupabaseClient } from '@/services/supabase';
import { forgetBookAccess } from '@/hooks/useBookAccess';
import { authRedirectTo, rememberHasAccount } from '@/utils/auth';
import i18n from '@/i18n';

async function loadIsAdmin(user: User | null) {
  if (!user) return false;
  const supabase = getSupabaseClient();
  if (!supabase) return false;
  const { data } = await supabase.from('admins').select('user_id').eq('user_id', user.id).maybeSingle();
  return Boolean(data);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminReady, setAdminReady] = useState(!isSupabaseConfigured());
  const [isLoading, setIsLoading] = useState(isSupabaseConfigured());

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setIsLoading(false);
      return;
    }

    let active = true;
    const userIdRef = { current: null as string | null };

    void supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      const nextUser = data.session?.user ?? null;
      userIdRef.current = nextUser?.id ?? null;
      if (nextUser) rememberHasAccount();
      setSession(data.session);
      setUser(nextUser);
      setIsAdmin(await loadIsAdmin(nextUser));
      setAdminReady(true);
      setIsLoading(false);
    });

    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      const nextUser = nextSession?.user ?? null;
      setSession(nextSession);
      setUser(nextUser);

      if (event === 'TOKEN_REFRESHED' || event === 'INITIAL_SESSION') return;

      if (!nextUser) {
        userIdRef.current = null;
        clearSignedPdfCache();
        clearPdfCache();
        forgetBookAccess();
        setIsAdmin(false);
        setAdminReady(true);
        return;
      }

      // Tab focus / session recover fires SIGNED_IN for the same user.
      // Reloading the admin flag would unmount /admin/books/new and wipe the form.
      if (nextUser.id === userIdRef.current) return;

      userIdRef.current = nextUser.id;
      rememberHasAccount();
      setAdminReady(false);
      void loadIsAdmin(nextUser).then((admin) => {
        if (!active) return;
        setIsAdmin(admin);
        setAdminReady(true);
      });
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  // Account emails (password reset etc.) are sent in the language saved on the account.
  // Keep it in step with the language the reader picks on the site.
  const userId = user?.id;
  const savedLocale = user?.user_metadata?.locale as string | undefined;
  useEffect(() => {
    if (!userId) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;
    const sync = (language?: string) => {
      const next = language || i18n.resolvedLanguage;
      if (!next || next === savedLocale) return;
      void supabase.auth.updateUser({ data: { locale: next } }).catch(() => undefined);
    };
    sync();
    i18n.on('languageChanged', sync);
    return () => {
      i18n.off('languageChanged', sync);
    };
  }, [userId, savedLocale]);

  const signIn = useCallback(async (email: string, password: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) throw new Error('Supabase is not configured');

    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error) throw error;
  }, []);

  const signUp = useCallback(async (email: string, password: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) throw new Error('Supabase is not configured');

    const { data, error } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      // The language of the confirmation / reset emails our server sends.
      options: { emailRedirectTo: authRedirectTo(), data: { locale: i18n.resolvedLanguage ?? i18n.language ?? 'en' } },
    });
    if (error) throw error;
    return { needsConfirmation: !data.session };
  }, []);

  const sendEmailLink = useCallback(async (email: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) throw new Error('Supabase is not configured');

    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: {
        emailRedirectTo: authRedirectTo(),
        shouldCreateUser: true,
        data: { locale: i18n.resolvedLanguage ?? i18n.language ?? 'en' },
      },
    });
    if (error) throw error;
  }, []);

  const verifyEmailCode = useCallback(async (email: string, code: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) throw new Error('Supabase is not configured');

    const { error } = await supabase.auth.verifyOtp({
      email: email.trim().toLowerCase(),
      token: code.replace(/\s+/g, ''),
      type: 'email',
    });
    if (error) throw error;
  }, []);

  const signInWithGoogleToken = useCallback(async (credential: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) throw new Error('Supabase is not configured');

    const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: credential });
    if (error) throw error;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) throw new Error('Supabase is not configured');

    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: authRedirectTo() },
    });
    if (error) throw error;
  }, []);

  const signOut = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    clearSignedPdfCache();
    clearPdfCache();
    forgetBookAccess();
    setIsAdmin(false);
    setAdminReady(true);
  }, []);

  const value = useMemo(
    () => ({
      user,
      session,
      isLoading,
      isAdmin,
      adminReady,
      isConfigured: isSupabaseConfigured(),
      signIn,
      signUp,
      signInWithGoogle,
      signInWithGoogleToken,
      sendEmailLink,
      verifyEmailCode,
      signOut,
    }),
    [adminReady, isAdmin, isLoading, sendEmailLink, session, signIn, signInWithGoogle, signInWithGoogleToken, signOut, signUp, user, verifyEmailCode],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
