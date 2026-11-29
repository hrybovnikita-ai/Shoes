import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { clerkSetup, setupClerkTestingToken } from '@clerk/testing/playwright';
import { DEFAULT_E2E_FRONTEND, assertLocalE2eBase } from './local-dev-host.mjs';
const require = createRequire(import.meta.url);
const dotenv = require('../backend/node_modules/dotenv');
const config = dotenv.parse(fs.readFileSync(new URL('../frontend/.env.local', import.meta.url)));
const backendEnv = dotenv.parse(fs.readFileSync(new URL('../backend/.env', import.meta.url)));
assert.ok(config.VITE_CLERK_PUBLISHABLE_KEY?.startsWith('pk_test_'), 'Only run against a Clerk DEVELOPMENT instance');
process.env.VITE_CLERK_PUBLISHABLE_KEY = config.VITE_CLERK_PUBLISHABLE_KEY;
process.env.CLERK_SECRET_KEY = backendEnv.CLERK_SECRET_KEY;
assert.ok(process.env.CLERK_SECRET_KEY?.startsWith('sk_test_'), 'CLERK_SECRET_KEY must be set in backend/.env');
await clerkSetup({ publishableKey: config.VITE_CLERK_PUBLISHABLE_KEY, secretKey: process.env.CLERK_SECRET_KEY, debug: false });
const BASE = process.env.E2E_BASE_URL || DEFAULT_E2E_FRONTEND;
assertLocalE2eBase(BASE);
const output = new URL('./test-results/', import.meta.url);
fs.mkdirSync(output, { recursive: true });
const email = `shoes-auth-${Date.now()}+clerk_test@example.com`;
// Passwords stay in memory: never written to reports, traces, or storage.
const password = randomBytes(24).toString('base64url');
const replacement = randomBytes(24).toString('base64url');
const browser = await chromium.launch({ channel: process.env.E2E_BROWSER_CHANNEL || 'msedge' });
const results = [];
let page;
async function step(name, fn) {
  try { await fn(); results.push({ name, passed: true }); console.log(`PASS ${name}`); }
  catch (err) { results.push({ name, passed: false, error: err.message }); throw err; }
}
async function fresh() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await setupClerkTestingToken({ context });
  // Exercise real Clerk, but isolate commerce API calls so tests cannot mutate Neon.
  await context.route('**/api/**', route => route.fulfill({ json: {
    success: true, user: { id: 'auth-test', email, providers: { clerk: true, firebase: false } },
    orders: [], favorites: [], products: [], count: 0, features: {}, notifications: [], designs: [],
  } }));
  const next = await context.newPage();
  next.setDefaultTimeout(20000);
  return next;
}
async function ready(path) {
  await page.goto(BASE + path);
  await page.locator('.custom-auth .auth-submit:not([disabled])').waitFor();
}
async function submit() { await page.locator('.custom-auth .auth-submit').click(); }
async function verifyIfNeeded() {
  const target = page.getByRole('heading', { name: "Verify it's you", exact: true });
  await Promise.race([page.waitForURL('**/account'), target.waitFor()]);
  if (new URL(page.url()).pathname !== '/account') {
    await page.getByLabel('Verification code', { exact: true }).fill('424242');
    await submit();
  }
  await page.waitForURL('**/account');
}
try {
  page = await fresh();
  await step('Login has email/password together; show/hide works', async () => {
    await ready('/login');
    assert.equal(await page.getByLabel('Email address', { exact: true }).count(), 1);
    await page.getByLabel('Password', { exact: true }).fill('visibility-check');
    await page.getByRole('button', { name: 'Show password', exact: true }).click();
    assert.equal(await page.getByLabel('Password', { exact: true }).getAttribute('type'), 'text');
    await page.getByRole('button', { name: 'Hide password', exact: true }).click();
    assert.equal(await page.getByLabel('Password', { exact: true }).getAttribute('type'), 'password');
    await page.getByLabel('Password', { exact: true }).fill('');
    await page.screenshot({ path: fileURLToPath(new URL('auth-login-desktop.png', output)), fullPage: true });
  });
  await step('Registration validates confirmation and Clerk password policy', async () => {
    await ready('/register');
    await page.getByLabel('Email address', { exact: true }).fill(email);
    const shortPolicy = randomBytes(6).toString('base64url').slice(0, 12);
    await page.getByLabel('Password', { exact: true }).fill(shortPolicy);
    await page.getByLabel('Confirm password', { exact: true }).fill(shortPolicy);
    await submit();
    await page.getByRole('alert').filter({ hasText: /Passwords must be|security requirements|data breach/i }).waitFor();
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByLabel('Confirm password', { exact: true }).fill('different');
    await submit();
    await page.getByRole('alert').filter({ hasText: 'Passwords do not match' }).waitFor();
  });
  await step('Real Clerk signup, invalid OTP, resend, verified session', async () => {
    await page.getByLabel('Confirm password', { exact: true }).fill(password);
    await submit();
    await page.getByRole('heading', { name: 'Check your inbox', exact: true }).waitFor();
    await page.getByLabel('Verification code', { exact: true }).fill('111111');
    await submit();
    await page.getByRole('alert').waitFor();
    await page.getByRole('button', { name: 'Resend code', exact: true }).click({ timeout: 40000 });
    await page.getByRole('status').filter({ hasText: 'A new code has been sent' }).waitFor();
    await page.getByLabel('Verification code', { exact: true }).fill('424242');
    await submit();
    await page.waitForURL('**/account');
    assert.ok(await page.evaluate(() => window.Clerk?.session?.id), 'Clerk session is active');
    const storage = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
    assert.ok(!storage.includes(password));
  });
  await page.context().close(); page = await fresh();
  await step('Wrong password displays an error', async () => {
    await ready('/login');
    await page.getByLabel('Email address', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill('not-the-right-password');
    await submit();
    await page.getByRole('alert').waitFor();
    assert.equal(new URL(page.url()).pathname, '/login');
  });
  await step('Real Clerk password login and new-device verification', async () => {
    await page.getByLabel('Password', { exact: true }).fill(password);
    await submit(); await verifyIfNeeded();
    await page.goto(BASE + '/login'); await page.waitForURL('**/account');
  });
  await page.context().close(); page = await fresh();
  await step('Password recovery verifies email before accepting new password', async () => {
    await ready('/login');
    await page.getByLabel('Email address', { exact: true }).fill(email);
    await page.getByRole('button', { name: 'Forgot password?', exact: true }).click();
    await submit();
    await page.getByRole('heading', { name: 'Verify your email', exact: true }).waitFor();
    await page.getByLabel('Verification code', { exact: true }).fill('111111'); await submit();
    await page.getByRole('alert').waitFor();
    await page.getByLabel('Verification code', { exact: true }).fill('424242'); await submit();
    await page.getByRole('heading', { name: 'A fresh start', exact: true }).waitFor();
    await page.getByLabel('New password', { exact: true }).fill(replacement);
    await page.getByLabel('Confirm password', { exact: true }).fill(replacement);
    await submit(); await verifyIfNeeded();
  });
  await page.context().close(); page = await fresh();
  await step('Old password is rejected; replacement password signs in', async () => {
    await ready('/login');
    await page.getByLabel('Email address', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password); await submit();
    await page.getByRole('alert').waitFor();
    await page.getByLabel('Password', { exact: true }).fill(replacement); await submit(); await verifyIfNeeded();
  });
  await page.context().close(); page = await fresh();
  await step('Responsive dark/light layouts and legacy Firebase access', async () => {
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      for (const theme of ['dark', 'light']) {
        for (const path of ['/login', '/register']) {
          await ready(path);
          await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width} ${theme} ${path} overflows`);
          await page.screenshot({ path: fileURLToPath(new URL(`auth-${path.slice(1)}-${theme}-${width}.png`, output)), fullPage: true });
        }
      }
    }
    await page.getByRole('button', { name: 'Sign in with your existing SHOES account' }).click();
    await page.getByText('Using your existing SHOES account (Firebase).', { exact: false }).waitFor();
    assert.equal(new URL(page.url()).search, '?method=firebase');
    assert.equal(await page.locator('input[name="password"]').count(), 1);
  });
  await step('Google button starts real OAuth redirect', async () => {
    await ready('/login');
    await page.getByRole('button', { name: 'Continue with Google', exact: true }).click();
    await page.waitForURL(url => url.hostname === 'accounts.google.com', { timeout: 30000 });
  });
} catch (err) {
  console.error(err.message);
  console.log('Page:', page?.url());
  if (page) console.log(await page.locator('main').innerText().catch(() => '')); 
  if (page) console.log('Visible error:', await page.locator('.auth-error').allTextContents().catch(() => []));
  process.exitCode = 1;
} finally {
  fs.writeFileSync(new URL('auth-results.json', output), JSON.stringify({ email, results, note: 'Live Clerk development auth; commerce API mocked to preserve Neon. Google tested through redirect only.' }, null, 2));
  await browser.close();
}


