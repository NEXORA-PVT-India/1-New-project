import { supabase } from '/src/supabaseClient.js';

const signinTab = document.getElementById('signinTab');
const signupTab = document.getElementById('signupTab');
const signinPanel = document.getElementById('signinPanel');
const signupPanel = document.getElementById('signupPanel');
const signinNote = document.getElementById('signinNote');
const signupNote = document.getElementById('signupNote');
const signinForm = document.getElementById('signinForm');
const signupForm = document.getElementById('signupForm');

function showView(view, preserveNote = false) {
  const signingIn = view === 'signin';
  signinPanel.hidden = !signingIn;
  signupPanel.hidden = signingIn;
  signinTab.classList.toggle('active', signingIn);
  signupTab.classList.toggle('active', !signingIn);
  signinTab.setAttribute('aria-selected', String(signingIn));
  signupTab.setAttribute('aria-selected', String(!signingIn));
  if (!preserveNote) {
    if (signingIn) signinNote.textContent = '';
    else signupNote.textContent = '';
  }
  history.replaceState(null, '', signingIn ? '#signin' : '#create-account');
}

signinTab.addEventListener('click', () => showView('signin'));
signupTab.addEventListener('click', () => showView('signup'));

window.addEventListener('hashchange', () => {
  showView(location.hash === '#create-account' ? 'signup' : 'signin');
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
  event.preventDefault();
  showAuthLoader('Loading page...');
  if (siteNavTimer) clearTimeout(siteNavTimer);
  siteNavTimer = setTimeout(() => { window.location.assign(url.href); }, 160);
});

signinForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  signinNote.textContent = '';

  const email = document.getElementById('signinEmail').value.trim();
  const password = document.getElementById('signinPassword').value;
  const submitBtn = signinForm.querySelector('.submit');

  submitBtn.disabled = true;
  try {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      const msg = error.message || 'Unable to sign in. Please check your credentials.';
      if (/email logins are disabled/i.test(msg) || error.code === 'email_provider_disabled') {
        signinNote.textContent = 'Email provider is disabled in Supabase. In Supabase Dashboard → Authentication → Providers → Email, turn ON "Enable Email provider" and turn OFF "Confirm email", then click Save.';
      } else if (/email not confirmed/i.test(msg) || error.code === 'email_not_confirmed') {
        signinNote.textContent = 'Your Supabase project still has "Confirm email" enabled. Disable it in Supabase Dashboard → Authentication → Providers → Email (and confirm existing users in Authentication → Users) to sign in without email verification.';
      } else {
        signinNote.textContent = msg;
      }
      return;
    }
    try {
      sessionStorage.setItem('able_auth_toast', JSON.stringify({
        t: 'Signed in successfully.',
        ok: 1,
        durationMs: TOAST_DURATION_MS
      }));
    } catch {}
    showAuthLoader('Opening workspace...');
    setTimeout(() => {
      window.location.assign('/workspace/');
    }, 150);
  } catch (err) {
    signinNote.textContent = err?.message || 'Unable to sign in right now.';
  } finally {
    submitBtn.disabled = false;
  }
});

signupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  signupNote.textContent = '';

  const firstName = document.getElementById('firstName').value.trim();
  const lastName = document.getElementById('lastName').value.trim();
  const businessName = document.getElementById('businessName').value.trim();
  const email = document.getElementById('signupEmail').value.trim();
  const password = document.getElementById('signupPassword').value;
  const submitBtn = signupForm.querySelector('.submit');

  submitBtn.disabled = true;
  try {
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          first_name: firstName,
          last_name: lastName,
          business_name: businessName
        }
      }
    });
    if (error) {
      const msg = error.message || 'Unable to create account.';
      if (/email logins are disabled/i.test(msg) || error.code === 'email_provider_disabled') {
        signupNote.textContent = 'Email provider is disabled in Supabase. In Supabase Dashboard → Authentication → Providers → Email, turn ON "Enable Email provider" and turn OFF "Confirm email", then click Save.';
      } else {
        signupNote.textContent = msg;
      }
      return;
    }
    signupForm.reset();
    document.getElementById('signinEmail').value = email;
    document.getElementById('signinPassword').value = '';
    signinNote.textContent = 'Account created. Sign in with your email and password.';
    showView('signin', true);
    showAuthToast('Account created. Sign in with your email and password.', TOAST_DURATION_MS);
    document.getElementById('signinPassword').focus();
  } catch (err) {
    signupNote.textContent = err?.message || 'Unable to create account right now.';
  } finally {
    submitBtn.disabled = false;
  }
});

document.getElementById('forgotLink').addEventListener('click', async (event) => {
  event.preventDefault();
  signinNote.textContent = '';
  const email = document.getElementById('signinEmail').value.trim();
  if (!email) {
    signinNote.textContent = 'Enter your email address above first to receive a reset link.';
    return;
  }
  try {
    const { error } = await supabase.auth.resetPasswordForEmail(email);
    if (error) {
      signinNote.textContent = error.message || 'Unable to send password reset email.';
      return;
    }
    signinNote.textContent = 'Password reset instructions sent if this email is registered.';
  } catch (err) {
    signinNote.textContent = err?.message || 'Unable to send password reset email.';
  }
});

showView(location.hash === '#create-account' ? 'signup' : 'signin');