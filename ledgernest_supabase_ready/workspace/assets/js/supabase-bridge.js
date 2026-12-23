import { supabase } from '/src/supabaseClient.js';
import { supabaseData } from '/src/supabaseData.js';

async function applySession(session) {
  const bridge = window.__LEDGERNEST_BRIDGE__;
  window.__SUPABASE_CLIENT__ = supabase;
  window.__SUPABASE_DATA__ = supabaseData;
  window.__SUPABASE_SESSION__ = session || null;
  window.__SUPABASE_BRIDGE_READY__ = true;

  if (!bridge || !bridge.B) return;

  try {
    if (session && session.user) {
      const defaults = typeof bridge.B.defaultAccounts === 'function' ? bridge.B.defaultAccounts() : [];
      const loaded = await supabaseData.loadWorkspaceData(session.user, defaults);
      bridge.B.hydrateSupabaseSession(session, loaded);
      if (loaded && loaded.schemaReady === false && bridge.notify) {
        bridge.notify('Run database/supabase_schema.sql in your Supabase SQL Editor to enable database saving.', 0, 8000);
      }
    } else {
      bridge.B.clearSessionState();
    }
  } catch (err) {
    if (session && session.user) {
      bridge.B.hydrateSupabaseSession(session, null);
    } else {
      bridge.B.clearSessionState();
    }
    if (bridge.notify && err && err.message) {
      bridge.notify(err.message, 0, 8000);
    }
  } finally {
    if (bridge.lpHideLoader) bridge.lpHideLoader();
    bridge.render();
  }
}

async function boot() {
  const bridge = window.__LEDGERNEST_BRIDGE__;
  if (bridge && bridge.lpShowLoader) bridge.lpShowLoader('Connecting workspace...');
  try {
    const { data } = await supabase.auth.getSession();
    await applySession(data ? data.session : null);
  } catch {
    await applySession(null);
  }

  supabase.auth.onAuthStateChange((_event, nextSession) => {
    if (_event === 'SIGNED_OUT') {
      applySession(null);
      return;
    }
    if (_event === 'TOKEN_REFRESHED' && nextSession) {
      window.__SUPABASE_SESSION__ = nextSession;
      return;
    }
    if (_event === 'SIGNED_IN' || _event === 'USER_UPDATED') {
      applySession(nextSession);
    }
  });
}

boot();
