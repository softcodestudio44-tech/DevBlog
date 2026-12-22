import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { formatAuthError } from '../lib/authErrors';
import { getSafeRedirect } from '../lib/redirect';
import { AlertCircle, Info, Loader2 } from 'lucide-react';
import SEO from '../components/SEO';
import Logo from '../components/Logo';

const AuthCallback = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { loading, isAuthenticated } = useAuth();

  const redirect = getSafeRedirect(searchParams.get('redirect'));

  // Capture provider/flow errors from BOTH the query string and the URL hash
  // (PKCE errors can arrive in either). Read once on mount, before supabase-js
  // cleans the auth params out of the URL.
  const [initialError] = useState(() => {
    const query = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    return (
      query.get('error_description') || hash.get('error_description')
      || query.get('error') || hash.get('error')
      || query.get('error_code') || hash.get('error_code')
    );
  });

  // Prefer the provider's human-readable description; otherwise map the error
  // code through the shared auth error rules (falling back to the raw code).
  const oauthError = initialError ? formatAuthError(initialError, initialError) : null;

  useEffect(() => {
    if (loading) return;
    if (isAuthenticated) navigate(redirect, { replace: true });
  }, [loading, isAuthenticated, navigate, redirect]);

  if (loading || isAuthenticated) {
    return (
      <>
        <SEO title="Signing in - DevBlog" description="Completing your DevBlog sign-in" />
        <div className="min-h-screen flex items-center justify-center px-4 py-20">
          <div className="glass-auth-card w-full max-w-md p-8 sm:p-10 text-center">
            <div className="flex flex-col items-center mb-8">
              <Logo size="auth" withName />
            </div>
            <div className="flex items-center justify-center gap-2 text-white/60">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span>{isAuthenticated ? 'Signed in — taking you to DevBlog…' : 'Completing sign-in…'}</span>
            </div>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <SEO title="Sign-in issue - DevBlog" description="There was a problem completing your DevBlog sign-in" />
      <div className="min-h-screen flex items-center justify-center px-4 py-20">
        <div className="glass-auth-card w-full max-w-md p-8 sm:p-10">
          <div className="flex flex-col items-center mb-8">
            <Logo size="auth" withName />
          </div>

          <h1 className="text-center text-2xl font-semibold text-white mb-2">Sign-in Incomplete</h1>

          {oauthError ? (
            <div className="mb-6 p-4 rounded-xl bg-red-500/10 border border-red-500/25 text-red-300 text-sm text-center">
              <AlertCircle className="w-5 h-5 inline-block mr-2 -mt-0.5" />
              {oauthError}
            </div>
          ) : (
            <div className="mb-6 p-4 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-300 text-sm text-center">
              <Info className="w-5 h-5 inline-block mr-2 -mt-0.5" />
              No active sign-in was found. The link may have expired or already been used.
            </div>
          )}

          <Link to="/login" className="btn-auth w-full">
            Back to Login
          </Link>
        </div>
      </div>
    </>
  );
};

export default AuthCallback;
