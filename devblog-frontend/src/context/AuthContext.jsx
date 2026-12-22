import React, { createContext, useState, useContext, useEffect, useRef, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { formatAuthError } from '../lib/authErrors';
import { mergeAuthUser } from '../lib/redirect';
import { clearChatAttachmentCache, setChatAttachmentCacheScope } from '../lib/chatAttachments';

const AuthContext = createContext();

const EDITABLE_PROFILE_FIELDS = [
  'name', 'avatar', 'bio', 'github', 'twitter', 'linkedin',
  'website', 'tiktok', 'facebook', 'location', 'cover_url',
];

const PROFILE_SELECT = [
  'id', 'name', 'avatar', 'bio', 'github', 'twitter', 'linkedin',
  'website', 'tiktok', 'facebook', 'location', 'cover_url', 'role',
  'last_seen', 'created_at', 'updated_at',
].join(', ');

// Attach the authenticated access token to the Realtime socket so that
// RLS-protected postgres_changes subscriptions (DMs, notifications) receive
// events for the current user. Realtime v1 authorizes channels at JOIN time,
// so we always reconnect after binding the token to force channels to re-join
// with the authenticated claims.
const applyRealtimeAuth = async (session) => {
  const token = session?.access_token || null;
  if (token) {
    supabase.realtime.setAuth(token);
    supabase.realtime.disconnect();
    supabase.realtime.connect();
  } else {
    supabase.realtime.setAuth('');
    supabase.realtime.disconnect();
    supabase.realtime.connect();
  }
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isRecoveryMode, setIsRecoveryMode] = useState(false);
  const [loading, setLoading] = useState(true);

  // Refs mirroring auth state so async helpers can read the latest value
  // without stale closures and without triggering re-renders.
  const authStateRef = useRef({ isAuthenticated: false, user: null });
  const authReadyResolversRef = useRef([]);

  // Resolve all waiters once authentication state + profile are established.
  const notifyAuthReady = useCallback(() => {
    const resolvers = authReadyResolversRef.current;
    authReadyResolversRef.current = [];
    resolvers.forEach((resolve) => resolve());
  }, []);

  // Race-safe: resolves { ok: true } only when auth state has actually been
  // established (after profile init), otherwise resolves { ok: false, error }
  // on timeout. A timeout is always an explicit failure — never a false success.
  const waitForAuthenticated = useCallback((timeoutMs = 10000) => {
    if (authStateRef.current.isAuthenticated) {
      return Promise.resolve({ ok: true });
    }
    return new Promise((resolve) => {
      let settled = false;
      let timer = null;
      const settle = (result) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        resolve(result);
      };
      const onReady = () => settle({ ok: true });
      timer = setTimeout(() => {
        // Remove this waiter so a late auth event cannot resolve it afterwards.
        authReadyResolversRef.current = authReadyResolversRef.current.filter((r) => r !== onReady);
        settle({ ok: false, error: 'Sign-in took too long. Please try again.' });
      }, timeoutMs);
      authReadyResolversRef.current.push(onReady);
    });
  }, []);

  // Fetch profile from Supabase
  const fetchProfile = async (userId) => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select(PROFILE_SELECT)
        .eq('id', userId)
        .single();
      if (error) throw error;
      return data;
    } catch (err) {
      console.error('Error fetching profile:', err);
      return null;
    }
  };

  // Create the profile row for a user if it doesn't exist yet (e.g. social login)
  const ensureProfile = async (authUser) => {
    if (!authUser) return null;

    const existing = await fetchProfile(authUser.id);
    if (existing) return existing;

    const metadata = authUser.user_metadata || {};
    const email = authUser.email || metadata.email || (metadata.user_name || authUser.id) + '@devblog.local';
    const name = metadata.full_name || metadata.name || metadata.user_name || (authUser.email ? authUser.email.split('@')[0] : 'Developer');
    const avatar = metadata.avatar_url || metadata.picture || null;

    try {
      const { data, error } = await supabase
        .from('profiles')
        .upsert({ id: authUser.id, email, name, avatar }, { onConflict: 'id' })
        .select(PROFILE_SELECT)
        .single();
      if (error) throw error;
      return data;
    } catch (err) {
      console.error('Error creating profile:', err);
      return null;
    }
  };

  useEffect(() => {
    let disposed = false;

    // Establish user + profile from a session and signal waiters once done.
    const establishSession = async (session) => {
      setChatAttachmentCacheScope(session.user.id);
      await applyRealtimeAuth(session);
      const profile = await ensureProfile(session.user);
      if (disposed) return;
      setUser(mergeAuthUser(session.user, profile));
      setProfile(profile);
      setIsAuthenticated(true);
      authStateRef.current = { isAuthenticated: true, user: session.user };
      notifyAuthReady();
    };

    // Check for existing session
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (disposed) return;
      if (session?.user) {
        await establishSession(session);
      }
      setLoading(false);
    });

    // Listen for auth state changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (event, session) => {
        if (disposed) return;
        if (event === 'PASSWORD_RECOVERY') {
          clearChatAttachmentCache();
          await applyRealtimeAuth(session);
          if (disposed) return;
          setIsRecoveryMode(true);
          setLoading(false);
          if (session?.user) {
            setUser(session.user);
            authStateRef.current = { isAuthenticated: false, user: session.user };
          }
          return;
        }
        if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session?.user) {
          await establishSession(session);
        } else if (event === 'USER_UPDATED' && session?.user) {
          // Email/password changes refresh the auth user without re-fetching the profile.
          setUser((prev) => ({ ...prev, ...session.user }));
          authStateRef.current = { ...authStateRef.current, user: session.user };
        } else if (event === 'SIGNED_OUT' || event === 'USER_DELETED') {
          clearChatAttachmentCache();
          await applyRealtimeAuth(null);
          if (disposed) return;
          setUser(null);
          setProfile(null);
          setIsAuthenticated(false);
          setIsRecoveryMode(false);
          authStateRef.current = { isAuthenticated: false, user: null };
        }
      }
    );

    return () => {
      disposed = true;
      subscription?.unsubscribe();
      authReadyResolversRef.current = [];
    };
  }, [notifyAuthReady]);

  const signUp = async (email, password, name) => {
    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { name },
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (error) throw error;
      return { data, error: null };
    } catch (err) {
      return { data: null, error: formatAuthError(err) };
    }
  };

  const signIn = async (email, password) => {
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (error) throw error;
      return { data, error: null };
    } catch (err) {
      return { data: null, error: formatAuthError(err) };
    }
  };

  const signInWithOAuth = async (provider) => {
    try {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider,
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) throw error;
      return { data, error: null };
    } catch (err) {
      return { data: null, error: formatAuthError(err) };
    }
  };

  const logout = async () => {
    try {
      const { error } = await supabase.auth.signOut({ scope: 'global' });
      if (error) throw error;
      return { error: null };
    } catch (err) {
      return { error: formatAuthError(err, 'Unable to sign out. Please try again.') };
    } finally {
      clearChatAttachmentCache();
      setUser(null);
      setProfile(null);
      setIsAuthenticated(false);
      setIsRecoveryMode(false);
      authStateRef.current = { isAuthenticated: false, user: null };
    }
  };

  const updateProfile = async (updates) => {
    if (!user?.id) return { data: null, error: 'You must be signed in to update your profile.' };
    const safeUpdates = Object.fromEntries(
      Object.entries(updates || {}).filter(([key]) => EDITABLE_PROFILE_FIELDS.includes(key))
    );
    if (!Object.keys(safeUpdates).length) {
      return { data: null, error: 'No supported profile changes were provided.' };
    }

    try {
      const { data, error } = await supabase
        .from('profiles')
        .update(safeUpdates)
        .eq('id', user.id)
        .select(PROFILE_SELECT)
        .single();
      if (error) throw error;
      setProfile(data);
      setUser(prev => ({ ...prev, ...data }));
      return { data, error: null };
    } catch (err) {
      return { data: null, error: formatAuthError(err, 'Unable to save your profile. Please try again.') };
    }
  };

  const updatePassword = async (newPassword) => {
    try {
      const { data, error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      if (data?.user) setUser(data.user);
      setIsRecoveryMode(false);
      return { data, error: null };
    } catch (err) {
      return { data: null, error: formatAuthError(err, 'Unable to update your password. Please try again.') };
    }
  };

  const sendPasswordReset = async (email) => {
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password?recovery=1`,
      });
      if (error) throw error;
      return { error: null };
    } catch (err) {
      return { error: formatAuthError(err, 'Unable to send the reset link. Please try again.') };
    }
  };

  const resendVerification = async (email) => {
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) throw error;
      return { error: null };
    } catch (err) {
      return { error: formatAuthError(err, 'Unable to resend the confirmation email. Please try again.') };
    }
  };

  const changePassword = async (currentPassword, newPassword) => {
    try {
      // Always verify against the current authenticated email, never a stale
      // profile copy (the profile row can lag after an email change).
      const { data: { session } } = await supabase.auth.getSession();
      const authEmail = session?.user?.email || user?.email;
      if (!authEmail) return { data: null, error: 'Unable to verify your account. Please sign in again.' };
      const { error: verifyError } = await supabase.auth.signInWithPassword({
        email: authEmail,
        password: currentPassword,
      });
      if (verifyError) throw verifyError;

      const { data, error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      if (data?.user) setUser((prev) => ({ ...prev, ...data.user }));
      return { data, error: null };
    } catch (err) {
      return { data: null, error: formatAuthError(err, 'Unable to change your password. Please try again.') };
    }
  };

  const changeEmail = async (currentPassword, newEmail) => {
    try {
      // Always verify against the current authenticated email, never a stale
      // profile copy (the profile row can lag after an email change).
      const { data: { session } } = await supabase.auth.getSession();
      const authEmail = session?.user?.email || user?.email;
      if (!authEmail) return { data: null, error: 'Unable to verify your account. Please sign in again.' };
      const { error: verifyError } = await supabase.auth.signInWithPassword({
        email: authEmail,
        password: currentPassword,
      });
      if (verifyError) throw verifyError;

      const { data, error } = await supabase.auth.updateUser({ email: newEmail });
      if (error) throw error;
      if (data?.user) setUser((prev) => ({ ...prev, ...data.user }));
      return { data, error: null };
    } catch (err) {
      return { data: null, error: formatAuthError(err, 'Unable to change your email. Please try again.') };
    }
  };

  const identities = user?.identities;
  const hasPasswordLogin = Array.isArray(identities) && identities.some((identity) => identity.provider === 'email');

  return (
    <AuthContext.Provider value={{
      user,
      profile,
      isAuthenticated,
      isRecoveryMode,
      hasPasswordLogin,
      loading,
      signUp,
      signIn,
      signInWithOAuth,
      logout,
      updateProfile,
      updatePassword,
      sendPasswordReset,
      resendVerification,
      changePassword,
      changeEmail,
      waitForAuthenticated,
      endRecovery: () => setIsRecoveryMode(false),
      fetchProfile,
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);