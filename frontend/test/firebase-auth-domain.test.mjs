import test from "node:test";
import assert from "node:assert/strict";
import { firebaseHandlerHost, resolveAuthDomain } from "../src/auth/resolveAuthDomain.js";
import {
  rememberOAuthRedirect,
  takeOAuthRedirect,
  hasOAuthPending,
  clearOAuthPending,
} from "../src/auth/oauthSession.js";

test("resolveAuthDomain uses the app host on Vercel and firebaseapp.com locally", () => {
  const handler = firebaseHandlerHost("shoes-store-5606a");
  assert.equal(handler, "shoes-store-5606a.firebaseapp.com");
  assert.equal(
    resolveAuthDomain({
      hostname: "shoes-red-alpha.vercel.app",
      envAuthDomain: handler,
      handlerHost: handler,
    }),
    "shoes-red-alpha.vercel.app"
  );
  assert.equal(
    resolveAuthDomain({
      hostname: "127.0.0.1",
      envAuthDomain: handler,
      handlerHost: handler,
    }),
    handler
  );
  assert.equal(
    resolveAuthDomain({
      hostname: "localhost",
      envAuthDomain: handler,
      handlerHost: handler,
    }),
    handler
  );
});

test("oauth session remembers account destination and clears pending", () => {
  const store = new Map();
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
  });
  rememberOAuthRedirect("/account");
  assert.equal(hasOAuthPending(), true);
  assert.equal(takeOAuthRedirect(), "/account");
  assert.equal(hasOAuthPending(), false);
  rememberOAuthRedirect("/login");
  assert.equal(takeOAuthRedirect(), "/account");
  clearOAuthPending();
});
