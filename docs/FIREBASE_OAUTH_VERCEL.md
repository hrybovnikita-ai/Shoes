# Firebase Google OAuth on Vercel (Safari / Chrome)

SHOES hosts on Vercel, not Firebase Hosting. Browsers that partition third-party storage break `signInWithRedirect` when `authDomain` is `*.firebaseapp.com` while the app runs on `*.vercel.app`.

We follow [Firebase redirect best practices — Option 3](https://firebase.google.com/docs/auth/web/redirect-best-practices):

1. **Same-origin `authDomain`** — production builds set `authDomain` to `window.location.hostname` (`firebase.js` → `resolveAuthDomain`).
2. **Transparent proxy** — `frontend/vercel.json` rewrites `/__/auth/*` and `/__/firebase/*` to `https://shoes-store-5606a.firebaseapp.com/__/…` (no 302).
3. **IndexedDB persistence** — `initializeAuth` uses `indexedDBLocalPersistence` then `browserLocalPersistence`.
4. **`getRedirectResult` before ready** — `AuthContext` awaits the redirect result so `/account` is not sent back to `/login` mid-flow.

## One-time Google Cloud / Firebase Console steps

These cannot be done from the repo; without them Google returns `redirect_uri_mismatch` or silent failure:

1. **Firebase Console → Authentication → Settings → Authorized domains**  
   Add:
   - `shoes-red-alpha.vercel.app`
   - `shoes.is-a.dev` (when live)
   - any stable preview host you use for OAuth testing

2. **Google Cloud Console → APIs & Services → Credentials → OAuth 2.0 Web client**  
   Project number `487011622803`. Client id ends with `…p60q.apps.googleusercontent.com` (Firebase “Web client”).

   Authorized JavaScript origins:
   - `https://shoes-red-alpha.vercel.app`

   Authorized redirect URIs (exact match required; trailing `/__/auth/handler` is required):
   - `https://shoes-red-alpha.vercel.app/__/auth/handler`
   - `https://shoes-store-5606a.firebaseapp.com/__/auth/handler` (keep the default)

   Without the Vercel handler URI, Google shows **Error 400: redirect_uri_mismatch** (verified 2026-12-01 against production after the same-origin proxy shipped).

3. Confirm **Google** is enabled under Authentication → Sign-in method.

## Verify after deploy

```bash
curl -sI "https://shoes-red-alpha.vercel.app/__/auth/handler" | head
# Expect 200 from Firebase helper HTML, not text/html SPA shell only via index.html

curl -s "https://shoes-red-alpha.vercel.app/__/auth/handler" | head -c 200
# Should mention Firebase / Identity Toolkit, not "SHOES."
```

Browser: open `/login` in Safari and Chrome → Continue with Google → land on **My Account**.  
Telegram / Instagram: expect the “Open in Safari / Chrome” modal; email/password still works inside the webview.
