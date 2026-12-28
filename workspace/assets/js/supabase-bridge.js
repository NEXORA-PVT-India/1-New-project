import { supabase, createIsolatedAuthClient } from '/src/supabaseClient.js';
import { supabaseData } from '/src/supabaseData.js';
import { supabaseStorage } from '/src/supabaseStorage.js';

let activeUserId = null;
let hydratingPromise = null;

const UNVERIFIED_EMAIL_MSG = 'Your email address is not verified. Please verify your email before continuing.';

function isExpiringSoon(session) {
  if (!session || !session.expires_at) return false;
  return session.expires_at * 1000 < Date.now() + 60_000;
}

async function resolvePersistentSession() {
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    window.__SUPABASE_AUTH_ERROR__ = error.message || 'Could not restore your session.';
    return null;
  }
  window.__SUPABASE_AUTH_ERROR__ = '';
  let session = data && data.session ? data.session : null;
  if (session && isExpiringSoon(session)) {
    try {
      const refreshed = await supabase.auth.refreshSession();
      if (refreshed && refreshed.data && refreshed.data.session) {
        session = refreshed.data.session;
      }
    } catch {
      // Keep current session reference if offline/transient error
    }
  }
  if (session && session.access_token) {
    try {
      const { data: userRes, error: userErr } = await supabase.auth.getUser();
      if (userErr || !userRes || !userRes.user) {
        await supabase.auth.signOut().catch(() => {});
        window.__SUPABASE_AUTH_ERROR__ = 'Your session has expired. Please sign in again.';
        return null;
      }
      if (!userRes.user.email_confirmed_at) {
        await supabase.auth.signOut().catch(() => {});
        window.__SUPABASE_AUTH_ERROR__ = UNVERIFIED_EMAIL_MSG;
        return null;
      }
      session = { ...session, user: userRes.user };
    } catch {
      // Allow local fallback only if already verified on token object
      if (!session.user || !session.user.email_confirmed_at) {
        window.__SUPABASE_AUTH_ERROR__ = UNVERIFIED_EMAIL_MSG;
        return null;
      }
    }
  }
  return session;
}

function waitForWorkspaceBridge(timeoutMs = 15000) {
  if (window.__LEDGERNEST_BRIDGE__ && window.__LEDGERNEST_BRIDGE__.B) {
    return Promise.resolve(window.__LEDGERNEST_BRIDGE__);
  }
  return new Promise((resolve) => {
    const startedAt = Date.now();
    let settled = false;
    const finish = (bridge) => {
      if (settled) return;
      settled = true;
      resolve(bridge || null);
    };
    window.__SUPABASE_ON_BRIDGE_READY__ = () => {
      if (window.__LEDGERNEST_BRIDGE__ && window.__LEDGERNEST_BRIDGE__.B) {
        finish(window.__LEDGERNEST_BRIDGE__);
      }
    };
    const timer = setInterval(() => {
      if (window.__LEDGERNEST_BRIDGE__ && window.__LEDGERNEST_BRIDGE__.B) {
        clearInterval(timer);
        finish(window.__LEDGERNEST_BRIDGE__);
      } else if (Date.now() - startedAt > timeoutMs) {
        clearInterval(timer);
        finish(null);
      }
    }, 25);
  });
}

function withTimeout(promise, ms, fallbackMessage) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(fallbackMessage)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function applySession(session, forceReload = false) {
  window.__SUPABASE_CLIENT__ = supabase;
  window.__CREATE_ISOLATED_AUTH_CLIENT__ = createIsolatedAuthClient;
  window.__SUPABASE_DATA__ = supabaseData;
  window.__SUPABASE_STORAGE__ = supabaseStorage;
  window.__SUPABASE_SESSION__ = session || null;
  if (session && session.user) {
    window.__SUPABASE_AUTH_ERROR__ = '';
  }

  const bridge = await waitForWorkspaceBridge();
  if (!bridge || !bridge.B) {
    window.__SUPABASE_AUTH_ERROR__ = window.__SUPABASE_AUTH_ERROR__ || 'Workspace failed to initialize. Please try again.';
    return;
  }

  const nextUserId = session && session.user ? session.user.id : null;
  if (!forceReload && nextUserId && nextUserId === activeUserId && bridge.B.signedIn()) {
    window.__SUPABASE_BRIDGE_READY__ = true;
    if (bridge.lpHideLoader) bridge.lpHideLoader();
    bridge.render();
    return;
  }

  if (hydratingPromise) {
    await hydratingPromise;
    if (nextUserId && nextUserId !== activeUserId) {
      return applySession(session, true);
    }
    return;
  }

  hydratingPromise = (async () => {
    try {
      if (session && session.user) {
        window.__SUPABASE_SESSION__ = session;
        const defaults = typeof bridge.B.defaultAccounts === 'function' ? bridge.B.defaultAccounts() : [];
        const loaded = await withTimeout(
          supabaseData.loadWorkspaceData(session.user, defaults),
          20000,
          'Workspace data took too long to load. Please try signing in again.'
        );
        activeUserId = session.user.id;
        bridge.B.hydrateSupabaseSession(session, loaded);
        if (loaded && loaded.schemaReady === false && bridge.notify) {
          bridge.notify('Run database/01_schema.sql in your Supabase SQL Editor to enable database saving.', 0, 8000);
        }
      } else {
        activeUserId = null;
        supabaseStorage.clearCache();
        bridge.B.clearSessionState();
      }
    } catch (err) {
      activeUserId = null;
      supabaseStorage.clearCache();
      bridge.B.clearSessionState();
      const msg = (err && err.message)
        ? err.message
        : 'Unable to load your workspace and assigned role. Please try again.';
      window.__SUPABASE_AUTH_ERROR__ = msg;
      if (bridge.notify) {
        bridge.notify(msg, 0, 10000);
      }
    } finally {
      window.__SUPABASE_BRIDGE_READY__ = true;
      hydratingPromise = null;
      if (bridge.lpHideLoader) bridge.lpHideLoader();
      bridge.render();
    }
  })();

  await hydratingPromise;
}

window.__SUPABASE_APPLY_SESSION__ = (session) => applySession(session, true);

async function boot() {
  window.__SUPABASE_CLIENT__ = supabase;
  window.__SUPABASE_DATA__ = supabaseData;
  window.__SUPABASE_STORAGE__ = supabaseStorage;
  window.__SUPABASE_AUTH_ERROR__ = '';

  const bridgeNow = window.__LEDGERNEST_BRIDGE__;
  if (bridgeNow && bridgeNow.lpShowLoader) bridgeNow.lpShowLoader('Restoring your session...');

  let initialApplied = false;
  supabase.auth.onAuthStateChange((event, nextSession) => {
    if (event === 'SIGNED_OUT') {
      activeUserId = null;
      if (initialApplied) applySession(null, true);
      return;
    }
    if (event === 'TOKEN_REFRESHED' && nextSession) {
      window.__SUPABASE_SESSION__ = nextSession;
      return;
    }
    if (event === 'INITIAL_SESSION') {
      if (nextSession && !activeUserId) {
        if (!nextSession.user || !nextSession.user.email_confirmed_at) {
          window.__SUPABASE_AUTH_ERROR__ = UNVERIFIED_EMAIL_MSG;
          supabase.auth.signOut().catch(() => {});
          initialApplied = true;
          applySession(null, true);
          return;
        }
        initialApplied = true;
        applySession(nextSession, true);
      }
      return;
    }
    if ((event === 'SIGNED_IN' || event === 'USER_UPDATED') && nextSession) {
      if (!nextSession.user || !nextSession.user.email_confirmed_at) {
        window.__SUPABASE_AUTH_ERROR__ = UNVERIFIED_EMAIL_MSG;
        supabase.auth.signOut().catch(() => {});
        activeUserId = null;
        initialApplied = true;
        applySession(null, true);
        return;
      }
      const changedUser = !activeUserId || (nextSession.user && nextSession.user.id !== activeUserId);
      initialApplied = true;
      applySession(nextSession, changedUser);
    }
  });

  try {
    if (supabase.auth.startAutoRefresh) {
      supabase.auth.startAutoRefresh();
    }
    const session = await resolvePersistentSession();
    if (!initialApplied || (session && !activeUserId)) {
      initialApplied = true;
      await applySession(session, true);
    }
  } catch (err) {
    window.__SUPABASE_AUTH_ERROR__ = (err && err.message) ? err.message : 'Unable to connect to authentication service.';
    if (!activeUserId) {
      initialApplied = true;
      await applySession(null, true);
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (supabase.auth.startAutoRefresh) supabase.auth.startAutoRefresh();
      resolvePersistentSession().then((session) => {
        if (session) {
          window.__SUPABASE_SESSION__ = session;
          if (!activeUserId) applySession(session, true);
        }
      }).catch(() => {});
    }
  });
}

boot();
