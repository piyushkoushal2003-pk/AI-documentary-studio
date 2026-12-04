import { useState, type FormEvent } from 'react';
import { Clapperboard, KeyRound, Loader2, Lock, ShieldCheck } from 'lucide-react';
import { api, setAuthSession } from '../lib/api';

interface PrivateGateProps {
  requiresSetup: boolean;
  source: 'env' | 'claimed' | 'unclaimed';
  onAuthenticated: () => void;
}

export function PrivateGate({ requiresSetup, source, onAuthenticated }: PrivateGateProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (requiresSetup) {
      if (password.length < 8) {
        setError('Please choose a private owner password of at least 8 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    } else if (!password.trim()) {
      setError('Enter your private studio password.');
      return;
    }

    setSubmitting(true);
    try {
      const res = requiresSetup
        ? await api.setupOwnerPassword(password)
        : await api.login(password);
      setAuthSession(res.token, res.mediaToken);
      setPassword('');
      setConfirmPassword('');
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#09090b] text-[#f4f2ec] flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-[#121217] border border-white/[0.08] rounded-xl overflow-hidden shadow-2xl">
        <div className="px-7 pt-8 pb-6 border-b border-white/[0.08] space-y-3">
          <div className="flex items-center gap-2.5">
            <Clapperboard className="w-5 h-5 text-[#c8a45d]" />
            <span className="font-display text-xl font-semibold tracking-tight text-[#f4f2ec]">
              AI Documentary Studio
            </span>
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium text-[#c8a45d]">
              {requiresSetup ? 'First-Run Owner Lock' : 'Private Owner Access'}
            </p>
            <h1 className="font-display text-2xl font-semibold text-[#f4f2ec]">
              {requiresSetup ? 'Claim Your Private Studio' : 'Unlock Your Studio'}
            </h1>
            <p className="text-xs text-zinc-400 leading-relaxed">
              {requiresSetup
                ? 'Set a private owner password so only you can access your documentary projects, rendered videos, Gemini quotas, and OmniRoute gateway.'
                : source === 'env'
                  ? 'Protected by your server STUDIO_ADMIN_PASSCODE secret. Sign in to access your documentary studio.'
                  : 'Enter your private studio password to unlock your projects and media.'}
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-7 space-y-5">
          {error && (
            <div className="p-3.5 rounded-lg bg-red-950/40 border border-red-500/30 text-xs text-red-200">
              {error}
            </div>
          )}

          <div className="space-y-2">
            <label htmlFor="owner-pass" className="block text-xs font-medium text-zinc-300">
              {requiresSetup ? 'Create Owner Password' : 'Owner Password'}
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="owner-pass"
                type="password"
                autoComplete={requiresSetup ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={requiresSetup ? 'Minimum 8 characters' : 'Enter studio password'}
                className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-[#09090b] border border-white/[0.12] text-sm text-[#f4f2ec] placeholder:text-zinc-600 focus:outline-none focus:border-[#c8a45d]"
                autoFocus
              />
            </div>
          </div>

          {requiresSetup && (
            <div className="space-y-2">
              <label htmlFor="owner-pass-confirm" className="block text-xs font-medium text-zinc-300">
                Confirm Owner Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="owner-pass-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-[#09090b] border border-white/[0.12] text-sm text-[#f4f2ec] placeholder:text-zinc-600 focus:outline-none focus:border-[#c8a45d]"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#c8a45d] hover:bg-[#d8b874] disabled:opacity-50 text-[#09090b] font-semibold text-sm transition-colors"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ShieldCheck className="w-4 h-4" />
            )}
            {requiresSetup ? 'Lock Studio & Continue' : 'Unlock Studio'}
          </button>

          <p className="text-[11px] text-zinc-500 leading-relaxed">
            Your password is verified server-side with salted scrypt hashing, and session tokens
            remain strictly in browser memory. You can also set{' '}
            <span className="font-mono-tabular text-zinc-400">STUDIO_ADMIN_PASSCODE</span> in
            Settings &gt; Secrets at any time to override the passcode.
          </p>
        </form>
      </div>
    </div>
  );
}
