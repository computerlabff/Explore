import { useState, type FormEvent } from 'react';
import { X, Mail, Lock, User as UserIcon, ArrowRight } from 'lucide-react';
import {
  formatAuthError,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
  type AppUser,
} from '../firebase';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (user: AppUser) => void;
  onContinueGuest: () => void;
  allowClose?: boolean;
}

export function AuthModal({
  open,
  onClose,
  onAuthenticated,
  onContinueGuest,
  allowClose = true,
}: AuthModalProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleGoogle = async () => {
    setError(null);
    setBusy(true);
    try {
      const user = await signInWithGoogle();
      onAuthenticated(user);
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError('Please enter your email and password.');
      return;
    }
    if (mode === 'signup' && password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    setBusy(true);
    try {
      const user =
        mode === 'signin'
          ? await signInWithEmail(email, password)
          : await signUpWithEmail(name || email.split('@')[0], email, password);
      onAuthenticated(user);
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1A0D0A]/68 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="animate-panel-in relative w-full max-w-md rounded-2xl bg-[#2B1712]/95 border border-[#F5C431]/25 p-6 sm:p-7 shadow-2xl text-[#FFF8EC]">
        {allowClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="absolute right-4 top-4 rounded-full p-2 text-[#E5C9B0] hover:bg-white/10 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5C431]"
          >
            <X className="h-5 w-5" />
          </button>
        )}

        <div className="mb-5">
          <h2 id="auth-modal-title" className="font-display text-2xl font-bold tracking-tight">
            {mode === 'signin' ? 'Sign in to explorar' : 'Create your rider account'}
          </h2>
          <p className="mt-1 text-sm text-[#E5C9B0]">
            Save your best times, stars, and climb the canyon leaderboard.
          </p>
        </div>

        {/* Mode switch */}
        <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-black/25 p-1">
          <button
            type="button"
            onClick={() => {
              setMode('signin');
              setError(null);
            }}
            className={`rounded-lg py-2 text-sm font-semibold transition-colors whitespace-nowrap ${
              mode === 'signin'
                ? 'bg-[#F5C431] text-[#2B1712]'
                : 'text-[#E5C9B0] hover:text-white'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
            className={`rounded-lg py-2 text-sm font-semibold transition-colors whitespace-nowrap ${
              mode === 'signup'
                ? 'bg-[#F5C431] text-[#2B1712]'
                : 'text-[#E5C9B0] hover:text-white'
            }`}
          >
            Create Account
          </button>
        </div>

        {/* Google Sign-In */}
        <button
          type="button"
          onClick={handleGoogle}
          disabled={busy}
          className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-[#FFF8EC] px-4 py-2.5 text-sm font-semibold text-[#231410] hover:bg-white transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5C431]"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
            <path
              fill="#EA4335"
              d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.2.8 3.9 1.5l2.7-2.6C16.9 3.3 14.7 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z"
            />
          </svg>
          <span>Continue with Google</span>
        </button>

        <div className="my-4 flex items-center gap-3 text-xs text-[#C7A78F]">
          <div className="h-px flex-1 bg-white/12" />
          <span>or with email</span>
          <div className="h-px flex-1 bg-white/12" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === 'signup' && (
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-[#E5C9B0]">Rider Name</span>
              <div className="relative">
                <UserIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#C7A78F]" />
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex"
                  className="w-full rounded-xl border border-white/14 bg-black/28 py-2.5 pl-9 pr-3 text-sm text-white placeholder-[#B29179] focus:border-[#F5C431] focus:outline-none"
                />
              </div>
            </label>
          )}

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[#E5C9B0]">Email</span>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#C7A78F]" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                className="w-full rounded-xl border border-white/14 bg-black/28 py-2.5 pl-9 pr-3 text-sm text-white placeholder-[#B29179] focus:border-[#F5C431] focus:outline-none"
              />
            </div>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[#E5C9B0]">Password</span>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#C7A78F]" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                className="w-full rounded-xl border border-white/14 bg-black/28 py-2.5 pl-9 pr-3 text-sm text-white placeholder-[#B29179] focus:border-[#F5C431] focus:outline-none"
              />
            </div>
          </label>

          {error && (
            <div className="rounded-xl border border-[#F87171]/35 bg-[#7F1D1D]/45 px-3 py-2 text-xs leading-relaxed text-[#FFE4E4]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#D63333] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#E03F3F] transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5C431]"
          >
            <span>{busy ? 'Please wait...' : mode === 'signin' ? 'Sign In' : 'Create Account'}</span>
            {!busy && <ArrowRight className="h-4 w-4" />}
          </button>
        </form>

        <div className="mt-4 pt-4 border-t border-white/10 text-center">
          <button
            type="button"
            onClick={onContinueGuest}
            className="text-sm font-medium text-[#F5C431] hover:text-[#FFE074] transition-colors"
          >
            Play as Guest instead
          </button>
        </div>
      </div>
    </div>
  );
}
