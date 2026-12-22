import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Lock, Eye, EyeOff, ArrowLeft, CheckCircle2, AlertCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import SEO from '../components/SEO';
import Logo from '../components/Logo';

const ResetPassword = () => {
  const [searchParams] = useSearchParams();
  const { loading, isRecoveryMode, updatePassword, logout } = useAuth();
  const [status, setStatus] = useState('checking');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (loading) return undefined;

    let cancelled = false;
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const linkError = hashParams.get('error')
      || searchParams.get('error')
      || hashParams.get('error_code') === 'otp_expired';

    if (linkError) {
      setStatus('invalid');
      return undefined;
    }

    const isRecoveryLink = searchParams.get('recovery') === '1'
      || hashParams.get('type') === 'recovery'
      || isRecoveryMode;

    if (!isRecoveryLink) {
      setStatus('invalid');
      return undefined;
    }

    (async () => {
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      setStatus(data?.session?.user ? 'form' : 'invalid');
    })();

    return () => { cancelled = true; };
  }, [loading, isRecoveryMode, searchParams]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (password !== confirmPassword) {
      setError('Passwords do not match. Please try again.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    setSaving(true);
    try {
      const { error: updateError } = await updatePassword(password);
      if (updateError) throw new Error(updateError);
      await logout();
      setStatus('done');
    } catch (err) {
      setError(err.message || 'Unable to update your password. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <SEO title="Reset Password - DevBlog" description="Choose a new password for your DevBlog account" />
      <div className="min-h-screen flex items-center justify-center px-4 py-20">
        <div className="glass-auth-card w-full max-w-md p-8 sm:p-10">
          <div className="flex flex-col items-center mb-8">
            <Logo size="auth" withName />
          </div>

          <h1 className="text-center text-2xl font-semibold text-white mb-2">Reset Password</h1>
          <p className="text-center text-sm text-white/40 mb-8">Choose a new password for your account.</p>

          {status === 'checking' && (
            <p className="text-center text-sm text-white/50">Checking your reset link…</p>
          )}

          {status === 'invalid' && (
            <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/25 text-red-300 text-sm text-center">
              <AlertCircle className="w-5 h-5 inline-block mr-2 -mt-0.5" />
              This reset link is invalid or has expired.
            </div>
          )}

          {status === 'done' && (
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-sm text-center">
              <CheckCircle2 className="w-5 h-5 inline-block mr-2 -mt-0.5" />
              Your password has been updated. Please sign in again.
            </div>
          )}

          {status === 'form' && (
            <>
              {error && (
                <div className="mb-6 p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-red-400 text-sm text-center">
                  {error}
                </div>
              )}
              <form onSubmit={handleSubmit} className="space-y-5">
                <div>
                  <label className="block text-sm text-white/70 mb-2">New password</label>
                  <div className="relative">
                    <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 6 characters"
                      required
                      minLength={6}
                      autoComplete="new-password"
                      className="glass-input pl-10 pr-11"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-white/30 hover:text-white/60 transition-colors"
                      aria-label="Toggle password visibility"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-sm text-white/70 mb-2">Confirm new password</label>
                  <div className="relative">
                    <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repeat your new password"
                      required
                      minLength={6}
                      autoComplete="new-password"
                      className="glass-input pl-10"
                    />
                  </div>
                </div>

                <button type="submit" disabled={saving} className="btn-auth w-full">
                  {saving ? 'Updating password…' : 'Update Password'}
                </button>
              </form>
            </>
          )}

          <p className="text-center text-sm text-white/40 mt-8">
            {status === 'invalid' ? (
              <Link to="/forgot-password" className="inline-flex items-center gap-1.5 text-purple-400 font-semibold hover:text-purple-300 transition-colors">
                <ArrowLeft className="w-4 h-4" />
                Request a new link
              </Link>
            ) : (
              <Link to="/login" className="inline-flex items-center gap-1.5 text-purple-400 font-semibold hover:text-purple-300 transition-colors">
                <ArrowLeft className="w-4 h-4" />
                Back to Login
              </Link>
            )}
          </p>
        </div>
      </div>
    </>
  );
};

export default ResetPassword;
