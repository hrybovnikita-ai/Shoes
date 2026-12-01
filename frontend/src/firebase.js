import { initializeApp, getApps } from "firebase/app";
import {
  connectAuthEmulator,
  getAuth,
  GoogleAuthProvider,
  initializeAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  browserPopupRedirectResolver,
} from "firebase/auth";
import { firebaseHandlerHost, resolveAuthDomain as resolveHostAuthDomain } from "./auth/resolveAuthDomain.js";

// Firebase Authentication (existing SHOES accounts). If the VITE_FIREBASE_*
// variables are missing the app still loads; Firebase sign-in is simply
// reported as unavailable instead of crashing the whole storefront.
const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;
const envAuthDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN;
const emulatorHost = import.meta.env.VITE_FIREBASE_AUTH_EMULATOR_HOST;

/** Firebase Hosting helper origin — proxied via vercel.json `/__/auth/*`. */
export const firebaseAuthHandlerHost = firebaseHandlerHost(
  projectId,
  import.meta.env.VITE_FIREBASE_AUTH_HANDLER_HOST
);

export function resolveAuthDomain(hostname = typeof window !== "undefined" ? window.location.hostname : "") {
  return resolveHostAuthDomain({
    hostname,
    envAuthDomain,
    handlerHost: firebaseAuthHandlerHost,
    emulatorHost,
  });
}

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: resolveAuthDomain(),
  projectId,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const firebaseEnabled = Boolean(
  firebaseConfig.projectId &&
    firebaseConfig.apiKey &&
    (emulatorHost || firebaseConfig.apiKey.startsWith("AIza"))
);

let app = null;
let authInstance = null;
let provider = null;

if (firebaseEnabled) {
  app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
  try {
    authInstance = initializeAuth(app, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    authInstance = getAuth(app);
  }
  if (emulatorHost) {
    connectAuthEmulator(authInstance, `http://${emulatorHost}`, { disableWarnings: true });
  }
  provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  provider.addScope("email");
  provider.addScope("profile");
} else if (import.meta.env.DEV) {
  console.warn("SHOES: Firebase is not configured (frontend/.env.local). Firebase sign-in is disabled.");
}

export const auth = authInstance;
export const googleProvider = provider;
export default app;
