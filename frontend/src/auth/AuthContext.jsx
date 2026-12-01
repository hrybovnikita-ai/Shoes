import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { getRedirectResult, onAuthStateChanged, signOut as firebaseSignOut } from "firebase/auth";
import { auth as firebaseAuth, firebaseEnabled } from "../firebase";
import { clearOAuthPending, hasOAuthPending, takeOAuthRedirect } from "./oauthSession";

// One auth state for the whole app, backed by:
//  - Firebase Authentication (existing accounts; default), and/or
//  - Clerk (new sign-in UI), only when VITE_CLERK_PUBLISHABLE_KEY is set.
// If both sessions exist, Clerk is used for API calls; the backend maps
// both identities to one SHOES profile only after an explicit link.
// Firebase Google redirect is resolved here before ready=true so /account
// is not bounced back to /login while getRedirectResult is still running.

import { clerkEnabled } from "./config";
const ClerkRoot = clerkEnabled ? lazy(() => import("./ClerkRoot.jsx")) : null;

const AuthContext = createContext(null);

function fromFirebase(u) {
  if (!u) return null;
  return {
    provider: "firebase",
    uid: u.uid,
    displayName: u.displayName || "",
    email: u.email || "",
    photoURL: u.photoURL || "",
    emailVerified: Boolean(u.emailVerified),
    methods: (u.providerData || []).map((p) =>
      p.providerId === "google.com" ? "Google" : p.providerId === "password" ? "Email / Password" : p.providerId
    ),
  };
}

function redirectFailureMessage(err) {
  if (!err) {
    return "Google sign-in did not finish. Storage may be blocked — try Safari/Chrome outside Telegram, or use email and password.";
  }
  const code = err.code || "";
  if (code === "auth/unauthorized-domain") {
    return "This site address is not authorized for Google sign-in yet. Use the main SHOES URL or email and password.";
  }
  if (code === "auth/missing-or-invalid-nonce" || code === "auth/invalid-credential") {
    return "Google sign-in expired. Please try Continue with Google again.";
  }
  if (code === "auth/account-exists-with-different-credential") {
    return "This email already uses another sign-in method. Try email and password, or the method you used before.";
  }
  if (code === "auth/web-storage-unsupported") {
    return "Your browser blocks storage needed for Google sign-in. Enable cookies for this site, or use email and password.";
  }
  return err.message || `Google sign-in failed${code ? ` (${code})` : ""}. Try again or use email and password.`;
}

export function AuthProvider({ children }) {
  const [fbUser, setFbUser] = useState(null);
  const [fbReady, setFbReady] = useState(!firebaseEnabled);
  const [oauthError, setOauthError] = useState("");
  const [oauthDestination, setOauthDestination] = useState(null);
  const [clerkState, setClerkState] = useState({ ready: !clerkEnabled, user: null });
  const clerkApi = useRef({ getToken: null, signOut: null, clerk: null });

  useEffect(() => {
    if (!firebaseEnabled || !firebaseAuth) return undefined;
    let cancelled = false;
    let unsub = () => {};

    (async () => {
      try {
        const result = await Promise.race([
          getRedirectResult(firebaseAuth),
          new Promise((resolve) => setTimeout(() => resolve({ __timeout: true }), 15000)),
        ]);
        if (result?.__timeout) {
          if (hasOAuthPending()) {
            clearOAuthPending();
            setOauthError(redirectFailureMessage(null));
          }
        } else if (result?.user) {
          setFbUser(result.user);
          setOauthDestination(takeOAuthRedirect());
          setOauthError("");
        } else if (hasOAuthPending()) {
          clearOAuthPending();
          setOauthError(redirectFailureMessage(null));
        }
      } catch (err) {
        clearOAuthPending();
        console.error("SHOES Google redirect:", err?.code || err);
        setOauthError(redirectFailureMessage(err));
      }

      if (cancelled) return;

      unsub = onAuthStateChanged(
        firebaseAuth,
        (u) => {
          setFbUser(u);
          setFbReady(true);
        },
        (err) => {
          console.error("Firebase auth state error:", err?.code || err);
          setFbReady(true);
        }
      );
    })();

    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  const onClerkState = useCallback((state) => {
    clerkApi.current = { getToken: state.getToken, signOut: state.signOut, clerk: state.clerk };
    setClerkState({ ready: state.ready, user: state.user });
  }, []);

  const getFirebaseToken = useCallback(async (forceRefresh = false) => {
    const u = firebaseAuth?.currentUser;
    return u ? u.getIdToken(forceRefresh) : null;
  }, []);

  const getClerkToken = useCallback(async () => {
    const fn = clerkApi.current.getToken;
    return fn ? fn() : null;
  }, []);

  const clerkUser = clerkState.user;
  const firebaseUser = fromFirebase(fbUser);
  // Prefer Firebase while a Google redirect just completed so Clerk (if enabled)
  // cannot shadow the new session until the shopper lands on My Account.
  const user = oauthDestination && firebaseUser ? firebaseUser : clerkUser || firebaseUser;

  const getToken = useCallback(async () => {
    if (oauthDestination && fbUser) return getFirebaseToken();
    if (clerkUser) return getClerkToken();
    if (fbUser) return getFirebaseToken();
    return null;
  }, [oauthDestination, clerkUser, fbUser, getClerkToken, getFirebaseToken]);

  const signOut = useCallback(async () => {
    const tasks = [];
    if (firebaseAuth?.currentUser) tasks.push(firebaseSignOut(firebaseAuth));
    if (clerkApi.current.signOut && clerkUser) tasks.push(clerkApi.current.signOut());
    await Promise.all(tasks);
  }, [clerkUser]);

  const clearOauthError = useCallback(() => setOauthError(""), []);
  const consumeOauthDestination = useCallback(() => {
    const next = oauthDestination || "/account";
    setOauthDestination(null);
    return next;
  }, [oauthDestination]);

  const value = useMemo(
    () => ({
      ready: fbReady && clerkState.ready,
      user,
      firebaseUser,
      clerkUser,
      firebaseEnabled,
      clerkEnabled,
      oauthError,
      oauthDestination,
      clearOauthError,
      consumeOauthDestination,
      getToken,
      getFirebaseToken,
      getClerkToken,
      signOut,
      signOutFirebase: () => (firebaseAuth?.currentUser ? firebaseSignOut(firebaseAuth) : Promise.resolve()),
      openClerkProfile: () => clerkApi.current.clerk?.openUserProfile?.(),
      rawFirebaseUser: fbUser,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fbReady, clerkState, fbUser, oauthError, oauthDestination, getToken, getFirebaseToken, getClerkToken, signOut, clearOauthError, consumeOauthDestination]
  );

  const tree = <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
  if (!ClerkRoot) return tree;
  return (
    <Suspense fallback={<div className="app-loading" role="status">Loading SHOES…</div>}>
      <ClerkRoot onState={onClerkState}>{tree}</ClerkRoot>
    </Suspense>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
