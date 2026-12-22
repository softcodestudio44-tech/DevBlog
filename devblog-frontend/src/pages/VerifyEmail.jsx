import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Mail, RefreshCw, CheckCircle2, ArrowLeft, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import SEO from '../components/SEO';
import Logo from '../components/Logo';

const VerifyEmail = () => {
  const [searchParams] = useSearchParams();
  const { resendVerification } = useAuth();

  const [email, setEmail] = useState(searchParams.get('email') || '');
  const [status, setStatus] = useState('idle');
  const [message, setMessage] = useState('');
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const handleResend = async (e) => {
    e.preventDefault();
    if (cooldown > 0) return;

    if (!email || !/\S+@\S+\.\S+/.test(email)) {
      setStatus('error');
      setMessage('Please enter a valid email address.');
      return;
    }

    setStatus('sending');
    setMessage('');
    const { error } = await resendVerification(email);
    if (error) {
      setStatus('error');
      setMessage(error);
    } else {
      setStatus('sent');
      setMessage('Verification email sent! Check your inbox (and spam folder).');
      setCooldown(30);
    }
  };

  return (
    <>
      <SEO title="Verify Email - DevBlog" description="Confirm your email address to finish creating your DevBlog account" />
      <div className="min-h-screen flex items-center justify-center px-4 py-20">
        <div className="glass-auth-card w-full max-w-md p-8 sm:p-10">
          <div className="flex flex-col items-center mb-8">
            <Logo size="auth" withName />
          </div>

          <h1 className="text-center text-2xl font-semibold text-white mb-2">Verify Your Email</h1>
          <p className="text-center text-sm text-white/40 mb-8">
            We sent a confirmation link to your inbox. Click it to activate your account.
          </p>

          {(status === 'sent' || status === 'error') && (
            <div
              className={`mb-6 p-3 rounded-xl text-sm text-center ${
                status === 'sent'
                  ? 'bg-emerald-500/10 border border-emerald-500/25 text-emerald-300'
                  : 'bg-red-500/10 border border-red-500/25 text-red-400'
              }`}
            >
              {status === 'sent'
                ? <CheckCircle2 className="w-5 h-5 inline-block mr-2 -mt-0.5" />
                : <AlertCircle className="w-5 h-5 inline-block mr-2 -mt-0.5" />}
              {message}
            </div>
          )}

          <form onSubmit={handleResend} className="space-y-5">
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

            <button type="submit" disabled={cooldown > 0 || status === 'sending'} className="btn-auth w-full">
              {status === 'sending' ? 'Sending…' : cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend Verification Email'}
            </button>
          </form>

          <div className="mt-6 p-3 rounded-xl bg-white/[0.03] border border-white/[0.06] text-xs text-white/40 text-center">
            <RefreshCw className="w-4 h-4 inline-block mr-1 -mt-0.5" />
            Didn't get the email? Check your spam folder or resend after a short wait.
          </div>

          <p className="text-center text-sm text-white/40 mt-8">
            Already verified?{' '}
            <Link to="/login" className="inline-flex items-center gap-1.5 text-purple-400 font-semibold hover:text-purple-300 transition-colors">
              <ArrowLeft className="w-4 h-4" /> Back to Login
            </Link>
          </p>
        </div>
      </div>
    </>
  );
};

export default VerifyEmail;
