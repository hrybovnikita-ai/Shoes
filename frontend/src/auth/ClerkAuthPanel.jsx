import { useEffect, useRef, useState } from "react";
import { HandleSSOCallback, SignIn, SignUp, useClerk, useSignIn, useSignUp } from "@clerk/react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { motion as Motion, useReducedMotion } from "framer-motion";
import "./CustomAuth.css";
import { detectEmbeddedBrowser } from "./embeddedBrowser";
import OpenInBrowserModal from "./OpenInBrowserModal";

async function checked(promise) {
  const result = await promise;
  if (result?.error) throw result.error;
  return result;
}

function errorMessage(error) {
  const detail = error?.errors?.[0] || error;
  const messages = {
    form_password_incorrect: "We couldn't sign you in. Check your email and password, or reset your password.",
    form_identifier_not_found:
      "No Clerk account matches this email. If you created your account before Clerk, use “Sign in with your existing SHOES account” below or try Google.",
    form_identifier_exists: "This email is already registered. Sign in or continue with Google.",
    form_code_incorrect: "That code isn't correct. Please try again.",
    verification_expired: "This code has expired. Request a new code below.",
    form_password_pwned: "This password has appeared in a data breach. Please choose a different password.",
    strategy_for_user_invalid:
      "This account doesn't use email and password. Try Continue with Google, or sign in with your legacy SHOES account below.",
    form_param_format_invalid: "Please enter a valid email address.",
    user_locked: "This account is temporarily locked. Try again later or reset your password.",
    too_many_requests: "Too many attempts. Please wait a moment and try again.",
    network_error: "Unable to connect. Check your connection and try again.",
    protect_check_script_load_failed:
      "Security verification couldn't load. Refresh the page, disable ad blockers for this site, and try again.",
  };
  if (detail?.code === "form_password_length_too_short") {
    return detail.longMessage || detail.message || "Password doesn't meet your account security requirements.";
  }
  return messages[detail?.code] || detail.longMessage || detail?.message || "Something went wrong. Please try again.";
}

function PasswordField({ name, label, value, onChange, creating, disabled }) {
  const [visible, setVisible] = useState(false);
  return <div className="auth-field">
    <label htmlFor={`custom-${name}`}>{label}</label>
    <div className="auth-password">
      <input id={`custom-${name}`} name={name} type={visible ? "text" : "password"}
        value={value} onChange={onChange} required disabled={disabled}
        autoComplete={creating ? "new-password" : "current-password"}
        placeholder={name === "confirm" ? "Confirm your password" : creating ? "Create a strong password" : "Enter your password"} />
      <button className="auth-eye" type="button" onClick={() => setVisible(!visible)}
        aria-label={`${visible ? "Hide" : "Show"} ${label.toLowerCase()}`} aria-pressed={visible}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />
          {visible && <path d="m3 3 18 18" />}
        </svg>
      </button>
    </div>
  </div>;
}

export default function ClerkAuthPanel({ mode }) {
  const location = useLocation();
  // A route change remounts all form state, including passwords and visibility.
  return <CustomAuth key={location.pathname} mode={mode} />;
}

function CustomAuth({ mode }) {
  const { signIn, fetchStatus: signInStatus } = useSignIn();
  const { signUp, fetchStatus: signUpStatus } = useSignUp();
  const clerk = useClerk();
  const navigate = useNavigate();
  const location = useLocation();
  const reducedMotion = useReducedMotion();
  const register = mode === "register";
  const [step, setStep] = useState("credentials");
  const [form, setForm] = useState({ email: "", password: "", confirm: "", code: "" });
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState("");
  const [browserHelp, setBrowserHelp] = useState(false);
  const [notice, setNotice] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [factor, setFactor] = useState("");
  const heading = useRef(null);
  const disabled = busy || !clerk.loaded || signInStatus === "fetching" || signUpStatus === "fetching";
  const creating = (register && step === "credentials") || step === "new-password";
  const codeStep = ["verify", "reset-code", "mfa"].includes(step);

  useEffect(() => {
    if (!cooldown) return undefined;
    const timer = setTimeout(() => setCooldown(cooldown - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [step]);

  function change(event) {
    setForm(previous => ({ ...previous, [event.target.name]: event.target.value }));
    setError("");
  }
  function clearPasswords() {
    setForm(previous => ({ ...previous, password: "", confirm: "", code: "" }));
  }
  async function run(action) {
    if (lock.current || disabled) return;
    lock.current = true;
    setBusy(true); setError(""); setNotice("");
    try { await action(); } catch (err) { setError(errorMessage(err)); }
    finally { lock.current = false; setBusy(false); }
  }
  function navigateToApp({ session, decorateUrl }) {
    const destination = decorateUrl(session?.currentTask ? "/login/tasks" : "/account");
    if (destination.startsWith("http")) window.location.assign(destination);
    else navigate(destination, { replace: true });
  }
  async function finish(resource) {
    if (resource.status === "complete") {
      clearPasswords();
      await checked(resource.finalize({ navigate: navigateToApp }));
      return;
    }
    if (resource.status === "needs_new_password") {
      clearPasswords(); setStep("new-password"); return;
    }
    if (["needs_second_factor", "needs_client_trust"].includes(resource.status)) {
      clearPasswords();
      const factors = resource.supportedSecondFactors || [];
      const chosen = ["email_code", "totp", "phone_code", "backup_code"].find(strategy => factors.some(f => f.strategy === strategy));
      if (!chosen) { setStep("security"); return; }
      setFactor(chosen); setStep("mfa");
      if (chosen === "email_code") {
        const pending = signIn.secondFactorVerification?.status !== "verified";
        if (pending) await checked(signIn.mfa.sendEmailCode());
      }
      if (chosen === "phone_code") await checked(signIn.mfa.sendPhoneCode());
      setCooldown(30);
      setNotice(
        chosen === "email_code" && /\+clerk_test@/i.test(form.email)
          ? "For test addresses ending in +clerk_test, use code 424242."
          : "Enter the verification code sent to you."
      );
      return;
    }
    throw new Error("Additional account information is required. Please return to sign in and try again.");
  }
  async function resend() {
    if (cooldown) return;
    await run(async () => {
      if (step === "verify") await checked(signUp.verifications.sendEmailCode());
      else if (step === "reset-code") await checked(signIn.resetPasswordEmailCode.sendCode());
      else if (factor === "email_code") await checked(signIn.mfa.sendEmailCode());
      else if (factor === "phone_code") await checked(signIn.mfa.sendPhoneCode());
      setCooldown(30); setNotice("A new code has been sent. Check your inbox and spam folder.");
    });
  }
  function submit(event) {
    event.preventDefault();
    run(async () => {
      const email = form.email.trim().toLowerCase();
      if (["credentials", "forgot"].includes(step) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Please enter a valid email address.");
      if (creating && form.password !== form.confirm) throw new Error("Passwords do not match.");
      if (codeStep && !(factor === "backup_code" && step === "mfa") && !/^\d{6}$/.test(form.code.trim())) throw new Error("Enter the 6-digit verification code.");
      if (step === "credentials" && register) {
        await checked(signUp.reset());
        await checked(signIn.reset());
        await checked(signUp.password({ emailAddress: email, password: form.password }));
        clearPasswords();
        if (signUp.status === "complete") return finish(signUp);
        if ((signUp.missingFields || []).includes("protect_check")) {
          throw new Error(
            "Complete Clerk's security check (the dialog over this page). If you don't see it, refresh and try again."
          );
        }
        setStep("verify");
        await checked(signUp.verifications.sendEmailCode());
        setCooldown(30);
      } else if (step === "credentials") {
        await checked(signIn.reset());
        await checked(signUp.reset());
        await checked(signIn.password({ identifier: email, password: form.password }));
        await finish(signIn);
      } else if (step === "verify") {
        await checked(signUp.verifications.verifyEmailCode({ code: form.code.trim() }));
        await finish(signUp);
      } else if (step === "forgot") {
        await checked(signIn.create({ identifier: email }));
        await checked(signIn.resetPasswordEmailCode.sendCode());
        clearPasswords(); setStep("reset-code"); setCooldown(30);
      } else if (step === "reset-code") {
        await checked(signIn.resetPasswordEmailCode.verifyCode({ code: form.code.trim() }));
        clearPasswords(); setStep("new-password");
      } else if (step === "new-password") {
        await checked(signIn.resetPasswordEmailCode.submitPassword({ password: form.password, signOutOfOtherSessions: true }));
        await finish(signIn);
      } else if (step === "mfa") {
        const methods = { email_code: "verifyEmailCode", phone_code: "verifyPhoneCode", totp: "verifyTOTP", backup_code: "verifyBackupCode" };
        await checked(signIn.mfa[methods[factor]]({ code: form.code.trim() }));
        await finish(signIn);
      }
    });
  }
  async function restart() {
    await run(async () => {
      await checked(signIn.reset()); await checked(signUp.reset());
      clearPasswords(); setStep("credentials"); setCooldown(0);
    });
  }
  const titles = { credentials: register ? "Create account" : "Welcome back", verify: "Check your inbox", forgot: "Forgot password?", "reset-code": "Verify your email", "new-password": "A fresh start", mfa: "Verify it's you", security: "Secure your account" };
  const subtitles = {
    credentials: register ? "Join the SHOES community" : "Sign in to your account",
    verify: `Enter the code sent to ${form.email.trim()}.`,
    forgot: "We'll email you a code to reset your password.",
    "reset-code": `Enter the reset code sent to ${form.email.trim()}.`,
    "new-password": "Choose a new password for your account.",
    mfa: factor === "totp" ? "Enter the code from your authenticator app." : factor === "backup_code" ? "Enter one of your backup codes." : "Enter the verification code sent to you.",
  };
  if (location.pathname.endsWith("/sso-callback")) return <section className="auth-card custom-auth">
    <p role="status">Completing Google sign-in…</p>
    <HandleSSOCallback navigateToApp={navigateToApp} navigateToSignIn={() => navigate("/login/security", { replace: true })} navigateToSignUp={() => navigate("/register/security", { replace: true })} />
  </section>;
  // Clerk owns uncommon policy/session tasks; never bypass a required challenge.
  if (step === "security" || /\/(security|tasks)$/.test(location.pathname)) return register ? <SignUp routing="hash" forceRedirectUrl="/account" signInUrl="/login" /> : <SignIn routing="hash" forceRedirectUrl="/account" signUpUrl="/register" />;
  return <Motion.section className="auth-card custom-auth" aria-labelledby="custom-auth-title"
    initial={reducedMotion ? false : { opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
    <div className="auth-top">
      <span className="auth-eyebrow">YOUR NEXT CHAPTER STARTS HERE</span>
      <h1 id="custom-auth-title" ref={heading} tabIndex={-1}>{titles[step]}</h1>
      <p>{subtitles[step]}</p>
    </div>
    <form className="auth-form" onSubmit={submit} aria-busy={disabled}>
      {["credentials", "forgot"].includes(step) && <div className="auth-field">
        <label htmlFor="custom-email">Email address</label>
        <input id="custom-email" name="email" type="email" value={form.email} onChange={change}
          autoComplete="email" placeholder="Enter your email" maxLength={254} required disabled={disabled} />
      </div>}
      {(step === "credentials" || step === "new-password") && <PasswordField name="password" label={step === "new-password" ? "New password" : "Password"} value={form.password} onChange={change} creating={creating} disabled={disabled} />}
      {creating && <PasswordField name="confirm" label="Confirm password" value={form.confirm} onChange={change} creating disabled={disabled} />}
      {codeStep && <div className="auth-field">
        <label htmlFor="custom-code">{factor === "backup_code" && step === "mfa" ? "Backup code" : "Verification code"}</label>
        <input id="custom-code" className="auth-code" name="code" value={form.code} onChange={change}
          inputMode={factor === "backup_code" && step === "mfa" ? "text" : "numeric"} autoComplete="one-time-code"
          maxLength={factor === "backup_code" && step === "mfa" ? 32 : 6} placeholder="Enter your code" required disabled={disabled} />
      </div>}
      {step === "credentials" && !register && <button className="auth-link auth-forgot" type="button" disabled={disabled}
        onClick={() => { clearPasswords(); setError(""); setStep("forgot"); }}>Forgot password?</button>}
      {error && <p className="auth-error" role="alert">{error}</p>}
      {notice && <p className="auth-success" role="status">{notice}</p>}
      <div id="clerk-captcha" />
      <button className="auth-submit" type="submit" disabled={disabled}>
        {disabled ? "Please wait…" : step === "credentials" ? register ? "Create account" : "Sign in" : step === "forgot" ? "Send reset code" : step === "new-password" ? "Save password and sign in" : "Verify and continue"}
        <span aria-hidden="true"> ↗</span>
      </button>
      {codeStep && (step !== "mfa" || ["email_code", "phone_code"].includes(factor)) && <button className="auth-link" type="button" onClick={resend} disabled={disabled || cooldown > 0}>
        {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
      </button>}
    </form>
    {step === "credentials" ? <>
      <div className="auth-divider"><span>or</span></div>
      <button type="button" className="auth-google" disabled={disabled} onClick={() => {
        if (detectEmbeddedBrowser().embedded) { setBrowserHelp(true); return; }
        run(async () => {
        clearPasswords();
        await checked((register ? signUp : signIn).sso({ strategy: "oauth_google", redirectUrl: "/account", redirectCallbackUrl: "/login/sso-callback" }));
      });
      }}><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-2 3.02v2.51h3.24c1.9-1.75 2.98-4.33 2.98-7.36ZM12 22c2.7 0 4.96-.9 6.62-2.41l-3.24-2.51c-.9.6-2.05.97-3.38.97-2.6 0-4.81-1.76-5.6-4.12H3.05v2.59A10 10 0 0 0 12 22ZM6.4 13.93a6 6 0 0 1 0-3.86V7.48H3.05a10 10 0 0 0 0 9.04l3.35-2.59ZM12 5.95c1.47 0 2.79.5 3.82 1.5l2.87-2.87A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.95 5.48l3.35 2.59A5.99 5.99 0 0 1 12 5.95Z" /></svg>Continue with Google</button>
      <p className="auth-switch">{register ? "Already registered?" : "New to SHOES?"} <Link aria-disabled={disabled} onClick={e => { if (disabled) e.preventDefault(); }} to={register ? "/login" : "/register"}>{register ? "Sign in" : "Sign up"}</Link></p>
    </> : <button className="auth-link auth-back" type="button" onClick={restart} disabled={disabled}>← Back to {register ? "sign up" : "sign in"}</button>}
      <OpenInBrowserModal open={browserHelp} onClose={() => setBrowserHelp(false)} />
  </Motion.section>;
}

