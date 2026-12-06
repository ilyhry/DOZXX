import { useState } from 'react';
import { signInWithPopup, signInWithRedirect, signOut, type User } from 'firebase/auth';
import { Lock, LogOut, ShieldAlert, X } from 'lucide-react';
import { auth, googleProvider, isVerifiedOwner, OWNER_EMAIL } from '../lib/firebase';

interface OwnerAuthModalProps {
  open: boolean;
  user: User | null;
  onClose: () => void;
  onOwnerAuthenticated: () => void;
}

export function OwnerAuthModal({
  open,
  user,
  onClose,
  onOwnerAuthenticated,
}: OwnerAuthModalProps) {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [offerRedirect, setOfferRedirect] = useState(false);

  if (!open) return null;

  const isOwner = isVerifiedOwner(user);

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setErrorMsg(null);
    setOfferRedirect(false);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (isVerifiedOwner(result.user)) {
        onOwnerAuthenticated();
      } else {
        setErrorMsg(
          `Signed in as ${result.user.email || 'visitor'}. Only the verified owner (${OWNER_EMAIL}) can upload images and manage DOZXX.`,
        );
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-blocked' || code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setErrorMsg('Google sign-in popup was blocked or closed. Allow popups or try redirect sign-in below.');
        setOfferRedirect(true);
      } else if (code === 'auth/unauthorized-domain') {
        setErrorMsg(
          `Domain "${window.location.hostname}" is not yet authorized in Firebase Authentication. Add it under Firebase Console → Authentication → Settings → Authorized domains, or open the app on an authorized domain.`,
        );
      } else {
        const msg = err instanceof Error ? err.message : 'Sign-in could not be completed.';
        setErrorMsg(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRedirectSignIn = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Redirect sign-in failed.');
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    setLoading(true);
    try {
      await signOut(auth);
      setErrorMsg(null);
      setOfferRedirect(false);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Owner Authentication"
    >
      <div className="w-full max-w-md bg-[#121216] border border-zinc-800 p-6 space-y-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 border border-zinc-800 bg-zinc-900 flex items-center justify-center">
              <Lock className="w-4 h-4 text-zinc-200" />
            </div>
            <div>
              <h2 className="text-lg font-medium text-white tracking-tight">DOZXX Owner Portal</h2>
              <p className="text-xs text-zinc-400">
                Sign in with {OWNER_EMAIL} to upload images and edit pages
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication modal"
            className="p-2 text-zinc-400 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {user && !isOwner && (
          <div className="border border-zinc-800 bg-zinc-900/60 p-4 flex items-start gap-3">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs text-zinc-300">
              <p className="font-medium text-white">Visitor Session Active</p>
              <p className="text-zinc-400">
                Signed in as <span className="text-zinc-200">{user.email}</span>. Administrator
                permissions and image uploads are restricted strictly to {OWNER_EMAIL}.
              </p>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="border border-red-900/60 bg-red-950/30 p-3 text-xs text-red-200 space-y-2">
            <p>{errorMsg}</p>
            {offerRedirect && (
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleRedirectSignIn()}
                className="underline text-white hover:text-zinc-200 cursor-pointer"
              >
                Try Redirect Sign-In instead
              </button>
            )}
          </div>
        )}

        <div className="space-y-3">
          {!isOwner ? (
            <button
              type="button"
              disabled={loading}
              onClick={handleGoogleSignIn}
              className="w-full py-2.5 px-4 bg-white text-zinc-950 text-sm font-medium hover:bg-zinc-200 disabled:opacity-50 transition-colors cursor-pointer"
            >
              {loading ? 'Authenticating…' : 'Sign in with Google'}
            </button>
          ) : (
            <button
              type="button"
              onClick={onOwnerAuthenticated}
              className="w-full py-2.5 px-4 bg-white text-zinc-950 text-sm font-medium hover:bg-zinc-200 transition-colors cursor-pointer"
            >
              Open Owner Studio
            </button>
          )}

          {user && (
            <button
              type="button"
              disabled={loading}
              onClick={handleSignOut}
              className="w-full py-2.5 px-4 border border-zinc-800 text-zinc-300 text-sm hover:text-white hover:border-zinc-700 transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
