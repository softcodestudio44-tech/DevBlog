import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import SEO from '../components/SEO';
import Logo from '../components/Logo';

const ForgotPassword = () => {
  const { sendPasswordReset } = useAuth();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const doSend = async () => {
    setError('');
    setLoading(true);
    const { error: sendError } = await sendPasswordReset(email);
    setLoading(false);
    if (sendError) {
      setError(sendError);
    } else {
      setSent(true);
      setCooldown(30);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    await doSend();
  };

  return (
    <>
      <SEO title="Forgot Password - DevBlog" description="Reset your DevBlog password" />
      <div className="min-h-screen flex items-center justify-center px-4 py-20">
        <div className="glass-auth-card w-full max-w-md p-8 sm:p-10">
          <div className="flex flex-col items-center mb-8">
            <Logo size="auth" withName />
          </div>

          <h1 className="text-center text-2xl font-semibold text-white mb-2">Forgot Password?</h1>
          <p className="text-center text-sm text-white/40 mb-8">
            Enter your email and we'll send you a reset link.
          </p>

          {error && (
            <div className="mb-6 p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-red-400 text-sm text-center">
              {error}
            </div>
          )}

          {sent ? (
            <div className="mb-6 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-sm text-center">
              <CheckCircle2 className="w-5 h-5 inline-block mr-2 -mt-0.5" />
              Reset link sent! Check your inbox — the link is valid for a limited time.
              <div className="mt-3">
                <button
                  type="button"
                  onClick={doSend}
                  disabled={loading || cooldown > 0}
                  className="text-sm text-emerald-200 underline underline-offset-2 hover:text-emerald-100 transition-colors disabled:opacity-50 disabled:no-underline disabled:cursor-not-allowed"
                >
                  {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend link'}
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label className="block text-sm text-white/70 mb-2">Email address</label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    required
                    className="glass-input pl-10"
                  />
                </div>
              </div>

              <button type="submit" disabled={loading} className="btn-auth w-full">
                {loading ? 'Sending link...' : 'Send Reset Link'}
              </button>
            </form>
          )}

          <p className="text-center text-sm text-white/40 mt-8">
            <Link to="/login" className="inline-flex items-center gap-1.5 text-purple-400 font-semibold hover:text-purple-300 transition-colors">
              <ArrowLeft className="w-4 h-4" />
              Back to Login
            </Link>
          </p>
        </div>
      </div>
    </>
  );
};

export default ForgotPassword;
