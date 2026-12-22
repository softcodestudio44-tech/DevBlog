import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowLeft, KeyRound, Mail, ShieldCheck, UserCog, CheckCircle2, Info } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import SEO from '../components/SEO';

const Settings = () => {
  const { user, hasPasswordLogin, changePassword, changeEmail } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [pwError, setPwError] = useState('');
  const [pwLoading, setPwLoading] = useState(false);
  const [pwSuccess, setPwSuccess] = useState(false);

  const [emailForm, setEmailForm] = useState({ current: '', next: '' });
  const [emailError, setEmailError] = useState('');
  const [emailLoading, setEmailLoading] = useState(false);
  const [emailSent, setEmailSent] = useState(false);

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    setPwError('');
    setPwSuccess(false);

    if (pw.next !== pw.confirm) { setPwError('Passwords do not match.'); return; }
    if (pw.next.length < 6) { setPwError('Password must be at least 6 characters long.'); return; }

    setPwLoading(true);
    const { error } = await changePassword(pw.current, pw.next);
    setPwLoading(false);

    if (error) { setPwError(error); return; }
    setPwSuccess(true);
    setPw({ current: '', next: '', confirm: '' });
    toast({ type: 'success', title: 'Password updated', body: 'Your password has been changed.' });
  };

  const handleEmailChange = async (e) => {
    e.preventDefault();
    setEmailError('');
    setEmailSent(false);

    if (!/\S+@\S+\.\S+/.test(emailForm.next || '')) { setEmailError('Please enter a valid email address.'); return; }

    setEmailLoading(true);
    const { error } = await changeEmail(emailForm.current, emailForm.next);
    setEmailLoading(false);

    if (error) { setEmailError(error); return; }
    setEmailSent(true);
    setEmailForm({ current: '', next: '' });
    toast({ type: 'success', title: 'Confirmation sent', body: 'Confirm from both your current and new inboxes.' });
  };

  const providers = Array.isArray(user?.identities)
    ? user.identities.map((i) => i.provider).filter(Boolean)
    : [];

  return (
    <>
      <SEO title="Account Settings - DevBlog" description="Manage your DevBlog account security settings" />
      <div className="min-h-screen pt-24 pb-12 px-4">
        <div className="max-w-2xl mx-auto space-y-6">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="glass-strong p-8">
            <button
              onClick={() => navigate(-1)}
              className="flex items-center gap-2 text-white/50 hover:text-primary-300 transition-colors mb-6"
            >
              <ArrowLeft className="w-4 h-4" /> Back
            </button>

            <div className="text-center mb-6">
              <h1 className="text-3xl font-bold">Account Settings</h1>
              <p className="text-white/50 mt-1">Manage your sign-in methods and security</p>
            </div>

            <div className="flex flex-col gap-3 text-sm">
              <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                <span className="text-white/50 flex items-center gap-2 flex-shrink-0">
                  <Mail className="w-4 h-4" /> Email
                </span>
                <span className="text-white/90 truncate ml-4">{user?.email || '—'}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                <span className="text-white/50 flex items-center gap-2 flex-shrink-0">
                  <ShieldCheck className="w-4 h-4" /> Sign-in methods
                </span>
                <span className="text-white/90 capitalize truncate ml-4">{providers.length ? providers.join(', ') : '—'}</span>
              </div>
            </div>
          </motion.div>

          {hasPasswordLogin ? (
            <>
              <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="glass-strong p-8">
                <div className="flex items-center gap-3 mb-6">
                  <div className="w-10 h-10 rounded-xl bg-primary-500/15 border border-primary-500/30 flex items-center justify-center">
                    <KeyRound className="w-5 h-5 text-primary-400" />
                  </div>
                  <div>
                    <h2 className="text-lg font-semibold">Change Password</h2>
                    <p className="text-xs text-white/40">You'll need your current password to verify this change.</p>
                  </div>
                </div>

                {pwError && (
                  <div className="mb-5 p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-red-400 text-sm text-center">
                    {pwError}
                  </div>
                )}
                {pwSuccess && (
                  <div className="mb-5 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-sm text-center">
                    <CheckCircle2 className="w-4 h-4 inline-block mr-1 -mt-0.5" /> Password updated successfully.
                  </div>
                )}

                <form onSubmit={handlePasswordChange} className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium mb-2 text-white/70">Current password</label>
                    <input type="password" required autoComplete="current-password" className="input-glass" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-2 text-white/70">New password</label>
                    <input type="password" required minLength={6} autoComplete="new-password" placeholder="At least 6 characters" className="input-glass" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-2 text-white/70">Confirm new password</label>
                    <input type="password" required minLength={6} autoComplete="new-password" className="input-glass" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} />
                  </div>
                  <button type="submit" disabled={pwLoading} className="btn-neon w-full px-5 py-3 flex items-center justify-center gap-2 text-sm font-medium disabled:opacity-50">
                    {pwLoading ? (
                      <span className="w-5 h-5 border-2 border-primary-300 border-t-transparent rounded-full animate-spin" />
                    ) : 'Update Password'}
                  </button>
                </form>
              </motion.div>

              <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="glass-strong p-8">
                <div className="flex items-center gap-3 mb-6">
                  <div className="w-10 h-10 rounded-xl bg-primary-500/15 border border-primary-500/30 flex items-center justify-center">
                    <Mail className="w-5 h-5 text-primary-400" />
                  </div>
                  <div>
                    <h2 className="text-lg font-semibold">Change Email</h2>
                    <p className="text-xs text-white/40">A confirmation link will be sent to your current and new addresses.</p>
                  </div>
                </div>

                {emailError && (
                  <div className="mb-5 p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-red-400 text-sm text-center">
                    {emailError}
                  </div>
                )}
                {emailSent && (
                  <div className="mb-5 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-sm text-center">
                    <CheckCircle2 className="w-4 h-4 inline-block mr-1 -mt-0.5" /> Confirmation emails sent. Please verify to complete the change.
                  </div>
                )}

                <form onSubmit={handleEmailChange} className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium mb-2 text-white/70">Current password</label>
                    <input type="password" required autoComplete="current-password" className="input-glass" value={emailForm.current} onChange={(e) => setEmailForm({ ...emailForm, current: e.target.value })} />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-2 text-white/70">New email address</label>
                    <input type="email" required autoComplete="email" placeholder="you@example.com" className="input-glass" value={emailForm.next} onChange={(e) => setEmailForm({ ...emailForm, next: e.target.value })} />
                  </div>
                  <button type="submit" disabled={emailLoading} className="btn-neon w-full px-5 py-3 flex items-center justify-center gap-2 text-sm font-medium disabled:opacity-50">
                    {emailLoading ? (
                      <span className="w-5 h-5 border-2 border-primary-300 border-t-transparent rounded-full animate-spin" />
                    ) : 'Change Email'}
                  </button>
                </form>
              </motion.div>

            </>
          ) : (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="glass-strong p-8">
              <div className="flex items-start gap-3">
                <Info className="w-5 h-5 text-primary-400 mt-0.5 flex-shrink-0" />
                <div>
                  <h2 className="text-lg font-semibold mb-1">Password & email are managed by your provider</h2>
                  <p className="text-sm text-white/50">
                    Your account was created with {providers.join(' or ') || 'a social sign-in'}, so password and email
                    changes are handled by that provider.
                  </p>
                </div>
              </div>
            </motion.div>
          )}

          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="glass-strong p-8">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-primary-500/15 border border-primary-500/30 flex items-center justify-center">
                <UserCog className="w-5 h-5 text-primary-400" />
              </div>
              <div>
                <h2 className="text-lg font-semibold">Public Profile</h2>
                <p className="text-xs text-white/40">Avatar, bio, social links, and display name.</p>
              </div>
            </div>
            <Link to="/edit-profile" className="btn-secondary w-full px-5 py-3 flex items-center justify-center text-sm font-medium">
              Edit Profile
            </Link>
          </motion.div>
        </div>
      </div>
    </>
  );
};

export default Settings;
