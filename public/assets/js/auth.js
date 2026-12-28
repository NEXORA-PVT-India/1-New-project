import { supabase } from '/src/supabaseClient.js';

const UNVERIFIED_MSG = 'Your email address is not verified. Please verify your email before continuing.';
const PENDING_EMAIL_KEY = 'able_pending_verify_email';
const VERIFY_REDIRECT_URL = `${window.location.origin}/auth.html?verified=1#verify`;
const RESEND_COOLDOWN_SEC = 60;

const tabsEl = document.querySelector('.tabs');
const signinTab = document.getElementById('signinTab');
const signupTab = document.getElementById('signupTab');
const signinPanel = document.getElementById('signinPanel');
const signupPanel = document.getElementById('signupPanel');
const verifyPanel = document.getElementById('verifyPanel');
const signinNote = document.getElementById('signinNote');
const signupNote = document.getElementById('signupNote');
const verifyNote = document.getElementById('verifyNote');
const verifyEmailDisplay = document.getElementById('verifyEmailDisplay');
const checkVerifyBtn = document.getElementById('checkVerifyBtn');
const resendVerifyBtn = document.getElementById('resendVerifyBtn');
const backToLoginBtn = document.getElementById('backToLoginBtn');
const signinResendWrap = document.getElementById('signinResendWrap');
const signinResendBtn = document.getElementById('signinResendBtn');
const signinResendTimer = document.getElementById('signinResendTimer');
const signinForm = document.getElementById('signinForm');
const signupForm = document.getElementById('signupForm');

let pendingVerifyEmail = '';
try {
  pendingVerifyEmail = sessionStorage.getItem(PENDING_EMAIL_KEY) || '';
} catch {}

let resendCooldownTimer = null;
let resendCooldownUntil = 0;

function setPendingEmail(email) {
  pendingVerifyEmail = (email || '').trim().toLowerCase();
  try {
    if (pendingVerifyEmail) sessionStorage.setItem(PENDING_EMAIL_KEY, pendingVerifyEmail);
    else sessionStorage.removeItem(PENDING_EMAIL_KEY);
  } catch {}
  if (verifyEmailDisplay) {
    verifyEmailDisplay.textContent = pendingVerifyEmail || 'your email address';
  }
}

function setNote(el, text, kind = '') {
  if (!el) return;
  el.textContent = text || '';
  el.classList.remove('error', 'ok');
  if (kind === 'error' || kind === 'ok') el.classList.add(kind);
}

function hideSigninResend() {
  if (signinResendWrap) signinResendWrap.hidden = true;
}

function showSigninResend(email) {
  if (email) setPendingEmail(email);
  if (signinResendWrap) signinResendWrap.hidden = false;
  updateResendButtons();
}

function getResendRemainingSec() {
  return Math.max(0, Math.ceil((resendCooldownUntil - Date.now()) / 1000));
}

function updateResendButtons() {
  const left = getResendRemainingSec();
  if (resendVerifyBtn) {
    resendVerifyBtn.disabled = left > 0;
    resendVerifyBtn.textContent = left > 0
      ? `Resend verification email (${left}s)`
      : 'Resend verification email';
  }
  if (signinResendBtn) {
    signinResendBtn.disabled = left > 0;
  }
  if (signinResendTimer) {
    signinResendTimer.textContent = left > 0 ? `Resend available in ${left}s` : '';
  }
}

function startResendCooldown(seconds = RESEND_COOLDOWN_SEC) {
  if (resendCooldownTimer) {
    clearInterval(resendCooldownTimer);
    resendCooldownTimer = null;
  }
  resendCooldownUntil = Date.now() + seconds * 1000;
  updateResendButtons();
  resendCooldownTimer = setInterval(() => {
    updateResendButtons();
    if (getResendRemainingSec() <= 0) {
      clearInterval(resendCooldownTimer);
      resendCooldownTimer = null;
    }
  }, 500);
}

function showView(view, preserveNote = false) {
  const isVerify = view === 'verify';
  const signingIn = view === 'signin';

  if (tabsEl) tabsEl.hidden = isVerify;
  signinPanel.hidden = isVerify || !signingIn;
  signupPanel.hidden = isVerify || signingIn;
  if (verifyPanel) verifyPanel.hidden = !isVerify;

  signinTab.classList.toggle('active', !isVerify && signingIn);
  signupTab.classList.toggle('active', !isVerify && !signingIn);
  signinTab.setAttribute('aria-selected', String(!isVerify && signingIn));
  signupTab.setAttribute('aria-selected', String(!isVerify && !signingIn));

  if (isVerify) {
    if (verifyEmailDisplay) {
      verifyEmailDisplay.textContent = pendingVerifyEmail || 'your email address';
    }
    updateResendButtons();
  }

  if (!preserveNote) {
    if (isVerify) setNote(verifyNote, '');
    else if (signingIn) {
      setNote(signinNote, '');
      hideSigninResend();
    } else setNote(signupNote, '');
  }

  const targetHash = isVerify ? '#verify' : signingIn ? '#signin' : '#create-account';
  if (location.hash !== targetHash) {
    history.replaceState(null, '', window.location.pathname + targetHash);
  }
}

function isEmailValid(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function isNetworkError(err) {
  const msg = String(err?.message || err || '');
  return /failed to fetch|networkerror|network request failed|load failed|timed out/i.test(msg);
}

function formatAuthError(error, context = 'signin') {
  const msg = String(error?.message || '');
  const code = String(error?.code || '').toLowerCase();

  if (isNetworkError(error)) {
    return 'Unable to reach the authentication service. Check your internet connection and try again.';
  }
  if (/email logins are disabled/i.test(msg) || code === 'email_provider_disabled') {
    return 'Email sign-in is disabled in your Supabase project settings.';
  }
  if (/email not confirmed/i.test(msg) || code === 'email_not_confirmed') {
    return UNVERIFIED_MSG;
  }
  if (context === 'signup') {
    if (/already registered|already exists|duplicate/i.test(msg) || code === 'user_already_exists' || code === 'email_exists') {
      return 'An account with this email address already exists. Please sign in or reset your password.';
    }
    if (/weak password|password should be|password is too/i.test(msg) || code === 'weak_password') {
      return 'Please choose a stronger password (at least 8 characters, mixing letters and numbers).';
    }
    if (/invalid email|unable to validate email/i.test(msg) || code === 'email_address_invalid') {
      return 'Please enter a valid email address.';
    }
    if (/rate limit|too many requests|for security purposes/i.test(msg) || code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit') {
      return 'Too many attempts. Please wait a moment before trying again.';
    }
    return msg || 'Unable to create account. Please try again.';
  }
  if (context === 'resend') {
    if (/rate limit|too many requests|for security purposes|once every/i.test(msg) || code === 'over_email_send_rate_limit') {
      return 'A verification email was sent recently. Please wait before requesting another link.';
    }
    if (/invalid email/i.test(msg) || code === 'email_address_invalid') {
      return 'Please enter a valid email address.';
    }
    return msg || 'Unable to resend the verification email right now. Please try again.';
  }
  if (context === 'verify') {
    if (/expired|otp_expired/i.test(msg) || code === 'otp_expired') {
      return 'This verification link has expired. Enter your email or click Resend verification email to get a new link.';
    }
    if (/invalid|already been used|already used|access_denied|token/i.test(msg)) {
      return 'This verification link is invalid or has already been used. Try signing in or request a new verification email.';
    }
    return msg || 'Unable to verify your email link. Please request a new verification email.';
  }
  if (/invalid login credentials/i.test(msg) || code === 'invalid_credentials') {
    return 'Incorrect email or password. If you were added as a team member without a password, click Create account below using that same email first.';
  }
  if (/rate limit|too many requests/i.test(msg) || code === 'over_request_rate_limit') {
    return 'Too many sign-in attempts. Please wait a moment and try again.';
  }
  return msg || 'Unable to sign in. Please check your credentials and try again.';
}

async function getVerifiedUser() {
  try {
    const { data: userRes, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userRes?.user) {
      return { user: null, error: userErr || null };
    }
    return { user: userRes.user, error: null };
  } catch (err) {
    return { user: null, error: err };
  }
}

function redirectToWorkspace(toastMessage = 'Signed in successfully.') {
  try {
    sessionStorage.removeItem('able_signin_bounce');
    sessionStorage.removeItem('able_auth_error');
    sessionStorage.removeItem(PENDING_EMAIL_KEY);
    sessionStorage.setItem('able_auth_toast', JSON.stringify({
      t: toastMessage,
      ok: 1,
      durationMs: TOAST_DURATION_MS
    }));
  } catch {}
  showAuthLoader('Opening workspace...');
  window.location.replace('/workspace/');
}

async function sendVerificationResend(email, noteEl) {
  const targetEmail = (email || pendingVerifyEmail || '').trim().toLowerCase();
  if (!targetEmail || !isEmailValid(targetEmail)) {
    setNote(noteEl, 'Please enter a valid email address before requesting a verification link.', 'error');
    return;
  }
  if (getResendRemainingSec() > 0) {
    setNote(noteEl, `Please wait ${getResendRemainingSec()}s before requesting another email.`);
    return;
  }
  setPendingEmail(targetEmail);
  if (resendVerifyBtn) resendVerifyBtn.disabled = true;
  if (signinResendBtn) signinResendBtn.disabled = true;
  setNote(noteEl, 'Sending verification email...');
  try {
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: targetEmail,
      options: {
        emailRedirectTo: VERIFY_REDIRECT_URL
      }
    });
    if (error) {
      setNote(noteEl, formatAuthError(error, 'resend'), 'error');
      updateResendButtons();
      return;
    }
    startResendCooldown(RESEND_COOLDOWN_SEC);
    const okMsg = `Verification email sent to ${targetEmail}. Please check your inbox and spam folder.`;
    setNote(noteEl, okMsg, 'ok');
    showAuthToast('Verification email sent.', TOAST_DURATION_MS);
  } catch (err) {
    setNote(noteEl, formatAuthError(err, 'resend'), 'error');
    updateResendButtons();
  }
}

signinTab.addEventListener('click', () => showView('signin'));
signupTab.addEventListener('click', () => showView('signup'));

window.addEventListener('hashchange', () => {
  if (location.hash === '#verify') showView('verify', true);
  else if (location.hash === '#create-account') showView('signup');
  else showView('signin');
});

document.querySelectorAll('[data-switch]').forEach((link) => {
  link.addEventListener('click', (event) => {
    event.preventDefault();
    showView(link.dataset.switch);
  });
});

document.querySelectorAll('.show-password').forEach((button) => {
  button.addEventListener('click', () => {
    const input = document.getElementById(button.dataset.target);
    const visible = input.type === 'password';
    input.type = visible ? 'text' : 'password';
    button.textContent = visible ? 'Hide' : 'Show';
    button.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
  });
});

const TOAST_DURATION_MS = 8000;
let toastHost = null;
let toastCloseTimer = null;
let toastTickTimer = null;

function clearAuthToast() {
  if (toastCloseTimer) {
    clearTimeout(toastCloseTimer);
    toastCloseTimer = null;
  }
  if (toastTickTimer) {
    clearInterval(toastTickTimer);
    toastTickTimer = null;
  }
  if (toastHost) {
    toastHost.hidden = true;
    toastHost.innerHTML = '';
  }
}

function showAuthToast(message, durationMs = TOAST_DURATION_MS) {
  clearAuthToast();
  if (!toastHost) {
    toastHost = document.createElement('div');
    toastHost.className = 'auth-toast-host';
    toastHost.hidden = true;
    document.body.appendChild(toastHost);
  }
  const expiresAt = Date.now() + durationMs;
  const durSec = (durationMs / 1000).toFixed(2) + 's';
  toastHost.hidden = false;

  const toastEl = document.createElement('div');
  toastEl.className = 'auth-toast';
  toastEl.setAttribute('role', 'status');
  toastEl.setAttribute('aria-live', 'polite');

  const bodyEl = document.createElement('div');
  bodyEl.className = 'auth-toast-body';

  const msgEl = document.createElement('span');
  msgEl.className = 'auth-toast-msg';
  msgEl.textContent = message;

  const timingEl = document.createElement('span');
  timingEl.className = 'auth-toast-timing';
  timingEl.append('Auto-closes in ');

  const countdownEl = document.createElement('strong');
  countdownEl.className = 'auth-toast-countdown';
  countdownEl.textContent = Math.ceil(durationMs / 1000) + 's';
  timingEl.appendChild(countdownEl);

  bodyEl.append(msgEl, timingEl);

  const dismissBtn = document.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.className = 'auth-toast-dismiss';
  dismissBtn.textContent = 'Dismiss';
  dismissBtn.addEventListener('click', clearAuthToast);

  const barEl = document.createElement('span');
  barEl.className = 'auth-toast-bar';
  barEl.style.animationDuration = durSec;

  toastEl.append(bodyEl, dismissBtn, barEl);
  toastHost.appendChild(toastEl);

  toastTickTimer = setInterval(() => {
    const left = Math.max(1, Math.ceil((expiresAt - Date.now()) / 1000));
    countdownEl.textContent = left + 's';
  }, 250);

  toastCloseTimer = setTimeout(clearAuthToast, durationMs);
}

let siteLoaderEl = null;
let siteBarEl = null;
let siteNavTimer = null;

function showAuthLoader(label = 'Loading...') {
  if (!siteBarEl) {
    siteBarEl = document.createElement('div');
    siteBarEl.className = 'site-progress-bar';
    siteBarEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(siteBarEl);
  }
  if (!siteLoaderEl) {
    siteLoaderEl = document.createElement('div');
    siteLoaderEl.className = 'site-page-loader';
    siteLoaderEl.setAttribute('aria-live', 'polite');
    siteLoaderEl.setAttribute('aria-busy', 'false');
    siteLoaderEl.innerHTML = '<div class="site-loader-emblem" aria-hidden="true"><span class="site-loader-ring"></span><span class="site-loader-cross"></span></div><div class="site-loader-text">Loading...</div>';
    document.body.appendChild(siteLoaderEl);
  }
  const txt = siteLoaderEl.querySelector('.site-loader-text');
  if (txt) txt.textContent = label;
  siteBarEl.classList.remove('done');
  siteBarEl.classList.add('active');
  siteLoaderEl.classList.add('show');
  siteLoaderEl.setAttribute('aria-busy', 'true');
}

function hideAuthLoader() {
  if (siteNavTimer) {
    clearTimeout(siteNavTimer);
    siteNavTimer = null;
  }
  if (siteBarEl) {
    siteBarEl.classList.remove('active', 'done');
  }
  if (siteLoaderEl) {
    siteLoaderEl.classList.remove('show');
    siteLoaderEl.setAttribute('aria-busy', 'false');
  }
}

window.addEventListener('pageshow', hideAuthLoader);

document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target.closest('a[href]');
  if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
  const rawHref = link.getAttribute('href') || '';
  if (!rawHref || rawHref.startsWith('#') || /^(mailto:|tel:|javascript:)/i.test(rawHref)) return;
  let url;
  try { url = new URL(rawHref, window.location.origin); } catch { return; }
  if (url.origin !== window.location.origin) return;
  if (url.pathname === window.location.pathname && url.search === window.location.search) return;
  if (!siteBarEl) {
    siteBarEl = document.createElement('div');
    siteBarEl.className = 'site-progress-bar';
    siteBarEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(siteBarEl);
  }
  siteBarEl.classList.remove('done');
  siteBarEl.classList.add('active');
});

signinForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  setNote(signinNote, '');
  hideSigninResend();

  const email = document.getElementById('signinEmail').value.trim().toLowerCase();
  const password = document.getElementById('signinPassword').value;
  const submitBtn = signinForm.querySelector('.submit');

  if (!isEmailValid(email)) {
    setNote(signinNote, 'Please enter a valid email address.', 'error');
    return;
  }

  submitBtn.disabled = true;
  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      const msg = error.message || '';
      const isUnverified = /email not confirmed/i.test(msg) || error.code === 'email_not_confirmed';
      if (isUnverified) {
        setNote(signinNote, UNVERIFIED_MSG, 'error');
        showSigninResend(email);
      } else {
        setNote(signinNote, formatAuthError(error, 'signin'), 'error');
      }
      return;
    }

    if (!data || !data.session || !data.session.access_token || !data.session.user) {
      setNote(signinNote, 'Sign-in did not return an active session. Please try again.', 'error');
      return;
    }

    // Confirm latest verification state from Supabase Auth server before granting access
    const { user: freshUser, error: freshErr } = await getVerifiedUser();
    if (freshErr || !freshUser) {
      setNote(signinNote, formatAuthError(freshErr || new Error('Session expired. Please sign in again.'), 'signin'), 'error');
      return;
    }

    if (!freshUser.email_confirmed_at) {
      await supabase.auth.signOut().catch(() => {});
      setNote(signinNote, UNVERIFIED_MSG, 'error');
      showSigninResend(email);
      return;
    }

    const storedCheck = await supabase.auth.getSession().catch(() => null);
    const storedSession = storedCheck && storedCheck.data && storedCheck.data.session;
    if (!storedSession || !storedSession.access_token) {
      setNote(signinNote, 'Your browser blocked session storage. Allow site storage/cookies for this app and try signing in again.', 'error');
      return;
    }

    redirectToWorkspace('Signed in successfully.');
  } catch (err) {
    setNote(signinNote, formatAuthError(err, 'signin'), 'error');
  } finally {
    submitBtn.disabled = false;
  }
});

signupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  setNote(signupNote, '');

  const firstName = document.getElementById('firstName').value.trim();
  const lastName = document.getElementById('lastName').value.trim();
  const businessName = document.getElementById('businessName').value.trim();
  const email = document.getElementById('signupEmail').value.trim().toLowerCase();
  const password = document.getElementById('signupPassword').value;
  const submitBtn = signupForm.querySelector('.submit');

  if (!isEmailValid(email)) {
    setNote(signupNote, 'Please enter a valid email address.', 'error');
    return;
  }
  if (password.length < 8) {
    setNote(signupNote, 'Password must be at least 8 characters long.', 'error');
    return;
  }

  submitBtn.disabled = true;
  try {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: VERIFY_REDIRECT_URL,
        data: {
          first_name: firstName,
          last_name: lastName,
          business_name: businessName
        }
      }
    });

    if (error) {
      setNote(signupNote, formatAuthError(error, 'signup'), 'error');
      return;
    }

    // Supabase returns an empty identities array when duplicate signups are obfuscated
    if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      setNote(signupNote, 'An account with this email address already exists. Please sign in or reset your password.', 'error');
      return;
    }

    signupForm.reset();

    if (data?.user?.email_confirmed_at) {
      // Occurs only when "Confirm email" is turned OFF in Supabase Dashboard
      await supabase.auth.signOut().catch(() => {});
      document.getElementById('signinEmail').value = email;
      document.getElementById('signinPassword').value = '';
      setNote(
        signinNote,
        'Account created. Note: Email confirmation is currently disabled in Supabase Dashboard (Authentication → Providers → Email → Confirm email). You can sign in now.',
        'ok'
      );
      showView('signin', true);
      showAuthToast('Account created. Enable "Confirm email" in Supabase to require verification.', TOAST_DURATION_MS);
      document.getElementById('signinPassword').focus();
      return;
    }

    // Never grant dashboard access until email_confirmed_at is present
    if (data?.session) {
      await supabase.auth.signOut().catch(() => {});
    }

    setPendingEmail(email);
    setNote(verifyNote, 'We sent a verification link to your email address. Click the link to verify your account.', 'ok');
    showView('verify', true);
    startResendCooldown(RESEND_COOLDOWN_SEC);
    showAuthToast('Verification email sent. Please check your inbox.', TOAST_DURATION_MS);
  } catch (err) {
    setNote(signupNote, formatAuthError(err, 'signup'), 'error');
  } finally {
    submitBtn.disabled = false;
  }
});

if (signinResendBtn) {
  signinResendBtn.addEventListener('click', () => {
    const typedEmail = document.getElementById('signinEmail').value.trim().toLowerCase();
    sendVerificationResend(typedEmail || pendingVerifyEmail, signinNote);
  });
}

if (resendVerifyBtn) {
  resendVerifyBtn.addEventListener('click', () => {
    sendVerificationResend(pendingVerifyEmail, verifyNote);
  });
}

if (checkVerifyBtn) {
  checkVerifyBtn.addEventListener('click', async () => {
    checkVerifyBtn.disabled = true;
    setNote(verifyNote, 'Checking verification status...');
    try {
      await supabase.auth.refreshSession().catch(() => null);
      const { user, error } = await getVerifiedUser();
      if (error || !user) {
        setNote(verifyNote, 'Your email is not verified yet in this browser. Open the link from your email, then sign in.', 'error');
        return;
      }
      if (!user.email_confirmed_at) {
        setNote(verifyNote, UNVERIFIED_MSG, 'error');
        return;
      }
      const verifiedEmail = user.email || pendingVerifyEmail || '';
      await supabase.auth.signOut().catch(() => {});
      setPendingEmail('');
      if (verifiedEmail) document.getElementById('signinEmail').value = verifiedEmail;
      document.getElementById('signinPassword').value = '';
      showView('signin', true);
      setNote(signinNote, 'Email verified successfully. Please sign in with your email and password.', 'ok');
      showAuthToast('Email verified. Sign in with your email and password to continue.', TOAST_DURATION_MS);
      document.getElementById('signinPassword').focus();
    } catch (err) {
      setNote(verifyNote, formatAuthError(err, 'verify'), 'error');
    } finally {
      checkVerifyBtn.disabled = false;
    }
  });
}

if (backToLoginBtn) {
  backToLoginBtn.addEventListener('click', async () => {
    await supabase.auth.signOut().catch(() => {});
    setPendingEmail('');
    showView('signin');
    document.getElementById('signinEmail').focus();
  });
}

document.getElementById('forgotLink').addEventListener('click', async (event) => {
  event.preventDefault();
  setNote(signinNote, '');
  hideSigninResend();
  const email = document.getElementById('signinEmail').value.trim().toLowerCase();
  if (!email || !isEmailValid(email)) {
    setNote(signinNote, 'Enter your email address above first to receive a reset link.', 'error');
    return;
  }
  try {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth.html#signin`
    });
    if (error) {
      setNote(signinNote, formatAuthError(error, 'resend'), 'error');
      return;
    }
    setNote(signinNote, 'Password reset instructions sent if this email is registered.', 'ok');
  } catch (err) {
    setNote(signinNote, formatAuthError(err, 'resend'), 'error');
  }
});

function parseCallbackParams() {
  const search = new URLSearchParams(window.location.search || '');
  const rawHash = (window.location.hash || '').replace(/^#/, '');
  const hashLooksLikeQuery = rawHash.includes('=');
  const hashParams = new URLSearchParams(hashLooksLikeQuery ? rawHash : '');

  const get = (key) => search.get(key) || hashParams.get(key) || '';
  return {
    error: get('error'),
    errorCode: get('error_code'),
    errorDescription: get('error_description'),
    type: get('type'),
    code: search.get('code') || '',
    accessToken: hashParams.get('access_token') || '',
    refreshToken: hashParams.get('refresh_token') || '',
    verifiedFlag: search.get('verified') === '1'
  };
}

function cleanCallbackUrl(targetHash) {
  const cleanHash = targetHash || (location.hash === '#verify' ? '#verify' : location.hash === '#create-account' ? '#create-account' : '#signin');
  history.replaceState(null, '', `${window.location.pathname}${cleanHash}`);
}

const cb = parseCallbackParams();
const hasErrorCallback = Boolean(cb.error || cb.errorCode || cb.errorDescription);
const isVerifyCallback = cb.verifiedFlag || cb.type === 'signup' || cb.type === 'email' || Boolean(cb.code) || Boolean(cb.accessToken);

const initialHashView = hasErrorCallback || isVerifyCallback || location.hash === '#verify'
  ? 'verify'
  : location.hash === '#create-account'
    ? 'signup'
    : 'signin';

if (!hasErrorCallback && !isVerifyCallback) {
  showView(initialHashView, initialHashView === 'verify');
} else {
  if (tabsEl) tabsEl.hidden = true;
  signinPanel.hidden = true;
  signupPanel.hidden = true;
  if (verifyPanel) verifyPanel.hidden = false;
  if (verifyEmailDisplay) verifyEmailDisplay.textContent = pendingVerifyEmail || 'your email address';
}

try {
  const forwardedErr = sessionStorage.getItem('able_auth_error');
  if (forwardedErr) {
    sessionStorage.removeItem('able_auth_error');
    if (initialHashView !== 'signup') {
      setNote(signinNote, forwardedErr, 'error');
      if (forwardedErr === UNVERIFIED_MSG) {
        showSigninResend(pendingVerifyEmail);
      }
    }
  }
} catch {}

(async () => {
  if (hasErrorCallback) {
    const errText = formatAuthError(
      { code: cb.errorCode || cb.error, message: cb.errorDescription || cb.error },
      'verify'
    );
    showView('verify', true);
    setNote(verifyNote, errText, 'error');
    cleanCallbackUrl('#verify');
    return;
  }

  if (isVerifyCallback) {
    showAuthLoader('Verifying your email...');
    try {
      if (cb.code && typeof supabase.auth.exchangeCodeForSession === 'function') {
        const { error: exErr } = await supabase.auth.exchangeCodeForSession(cb.code);
        if (exErr) {
          hideAuthLoader();
          showView('verify', true);
          setNote(verifyNote, formatAuthError(exErr, 'verify'), 'error');
          cleanCallbackUrl('#verify');
          return;
        }
      } else if (cb.accessToken && cb.refreshToken && typeof supabase.auth.setSession === 'function') {
        const { error: setErr } = await supabase.auth.setSession({
          access_token: cb.accessToken,
          refresh_token: cb.refreshToken
        });
        if (setErr) {
          hideAuthLoader();
          showView('verify', true);
          setNote(verifyNote, formatAuthError(setErr, 'verify'), 'error');
          cleanCallbackUrl('#verify');
          return;
        }
      }

      // Refresh session and retrieve latest user object to verify email_confirmed_at
      await supabase.auth.refreshSession().catch(() => null);
      const { user, error: userErr } = await getVerifiedUser();
      cleanCallbackUrl('#verify');

      if (!errorIsTransient(userErr) && user && user.email_confirmed_at) {
        const verifiedEmail = user.email || pendingVerifyEmail || '';
        await supabase.auth.signOut().catch(() => {});
        setPendingEmail('');
        hideAuthLoader();
        if (verifiedEmail) document.getElementById('signinEmail').value = verifiedEmail;
        document.getElementById('signinPassword').value = '';
        showView('signin', true);
        setNote(signinNote, 'Email verified successfully. Please sign in with your email and password.', 'ok');
        showAuthToast('Email verified. Sign in with your email and password to continue.', TOAST_DURATION_MS);
        document.getElementById('signinPassword').focus();
        return;
      }

      hideAuthLoader();
      if (user && !user.email_confirmed_at) {
        await supabase.auth.signOut().catch(() => {});
        setPendingEmail(user.email || pendingVerifyEmail);
        showView('verify', true);
        setNote(verifyNote, UNVERIFIED_MSG, 'error');
        return;
      }

      showView('signin', true);
      setNote(signinNote, 'Email verification link processed. Please sign in with your email and password.', 'ok');
      showAuthToast('If your email is confirmed, you can sign in now.', TOAST_DURATION_MS);
    } catch (err) {
      hideAuthLoader();
      showView('verify', true);
      setNote(verifyNote, formatAuthError(err, 'verify'), 'error');
      cleanCallbackUrl('#verify');
    }
    return;
  }

  try {
    if (location.hash === '#create-account' || location.hash === '#verify' || location.search.includes('stay=1')) return;
    let bouncedRecently = false;
    try {
      const bounceTs = Number(sessionStorage.getItem('able_signin_bounce') || 0);
      if (bounceTs && Date.now() - bounceTs < 5000) {
        bouncedRecently = true;
        sessionStorage.removeItem('able_signin_bounce');
      }
    } catch {}
    if (bouncedRecently && !signinNote.textContent) {
      setNote(signinNote, 'Please sign in with your email and password to open the workspace.', 'error');
    }
    // Always stay on the sign-in screen until the user explicitly submits email & password.
  } catch {}
})();

function errorIsTransient(err) {
  return Boolean(err && isNetworkError(err));
}

supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'USER_UPDATED' && session?.user?.email_confirmed_at && !verifyPanel.hidden) {
    const verifiedEmail = session.user.email || pendingVerifyEmail || '';
    supabase.auth.signOut().catch(() => {});
    setPendingEmail('');
    if (verifiedEmail) document.getElementById('signinEmail').value = verifiedEmail;
    document.getElementById('signinPassword').value = '';
    showView('signin', true);
    setNote(signinNote, 'Email verified successfully. Please sign in with your email and password.', 'ok');
    showAuthToast('Email verified. Sign in with your email and password to continue.', TOAST_DURATION_MS);
  }
});