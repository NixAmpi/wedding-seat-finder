/* Live data (Supabase): the published guest list, seat plan, event details and theme live in one
   database row, so the editor's "Publish" button updates the site without redeploying.
   Load this right after config.js. It needs config.js -> supabase: { url, key } (the publishable key,
   which is safe to show). Without those settings the site uses the JSON files as before.
   Pages that handle the data themselves (admin.html) load it with data-no-apply. */
(function () {
  'use strict';
  var cfg = window.SEAT_CONFIG || {};
  var sb = cfg.supabase || {};
  var enabled = !!(sb.url && sb.key);
  var base = enabled ? String(sb.url).replace(/\/+$/, '') : '';
  var CACHE_KEY = 'findYourSeat.live';
  var SESSION_KEY = 'findYourSeat.session';
  var DRAFT_KEY = 'findYourSeat.draft';
  var script = document.currentScript;
  var PREVIEW = /[?&#]preview=1\b/.test(location.search + location.hash);
  // In the editor's live preview the unsaved draft wins; the published data only fills in when there is none.
  function hasDraft() { try { return !!localStorage.getItem(DRAFT_KEY); } catch (e) { return false; } }
  var autoApply = enabled && !(script && script.hasAttribute('data-no-apply')) && !(PREVIEW && hasDraft());

  function readJSON(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function writeJSON(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } }

  function headers(token, extra) {
    var h = { apikey: sb.key };
    if (token) h.Authorization = 'Bearer ' + token;
    if (extra) for (var k in extra) h[k] = extra[k];
    return h;
  }
  function fail(r) {
    return r.json().catch(function () { return {}; }).then(function (j) {
      throw new Error(j.error_description || j.msg || j.message || ('HTTP ' + r.status));
    });
  }

  /* ---------- Reading the published site ---------- */
  var cached = enabled ? readJSON(CACHE_KEY) : null;
  function load() {
    if (!enabled) return Promise.resolve(null);
    return fetch(base + '/rest/v1/site_content?id=eq.main&select=data,updated_at', { headers: headers(), cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : fail(r); })
      .then(function (rows) {
        var row = rows && rows[0];
        if (!row || !row.data) return null;
        var d = row.data;
        d.updatedAt = row.updated_at;
        cached = d;
        writeJSON(CACHE_KEY, d);
        return d;
      });
  }

  function applyData(d) {
    if (!d) return;
    if (d.theme && window.Theme && window.Theme.setLive) window.Theme.setLive(d.theme);
    if (d.event && window.EventInfo) {
      var ev = window.EventInfo.normalize(d.event, cfg);
      if (JSON.stringify(ev) !== JSON.stringify(window.EventInfo.current)) window.EventInfo.apply(ev);
    }
  }

  // Fresh data from the database; falls back to the last copy this browser saw if it is unreachable.
  var ready = enabled
    ? load().catch(function (err) { console.warn('Could not load the published data from Supabase:', err.message); return cached; })
    : Promise.resolve(null);
  // Wait for the page's own scripts (theme.js, event.js) before applying.
  if (autoApply) ready.then(function (d) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { applyData(d); });
    else applyData(d);
  });

  /* ---------- Signing in (editor only) ---------- */
  function authRequest(grant, body) {
    return fetch(base + '/auth/v1/token?grant_type=' + grant, {
      method: 'POST', headers: headers(null, { 'Content-Type': 'application/json' }), body: JSON.stringify(body)
    }).then(function (r) { return r.ok ? r.json() : fail(r); }).then(function (j) {
      var s = {
        access_token: j.access_token, refresh_token: j.refresh_token,
        expires_at: j.expires_at || Math.floor(Date.now() / 1000) + (j.expires_in || 3600),
        user_id: j.user && j.user.id, email: j.user && j.user.email
      };
      writeJSON(SESSION_KEY, s);
      return s;
    });
  }
  function session() { return enabled ? readJSON(SESSION_KEY) : null; }
  function signIn(email, password) {
    return authRequest('password', { email: String(email).trim(), password: password }).catch(function (err) {
      throw new Error(/invalid login credentials/i.test(err.message) ? 'That email or password is not right.' : err.message);
    });
  }
  function signOut() {
    var s = session();
    writeJSON(SESSION_KEY, null);
    if (s) fetch(base + '/auth/v1/logout', { method: 'POST', headers: headers(s.access_token) }).catch(function () { /* ignore */ });
  }
  // A valid access token, refreshed when it is about to expire.
  function freshSession() {
    var s = session();
    if (!s) return Promise.reject(new Error('Please sign in again.'));
    if (s.expires_at - 60 > Date.now() / 1000) return Promise.resolve(s);
    return authRequest('refresh_token', { refresh_token: s.refresh_token }).catch(function () {
      writeJSON(SESSION_KEY, null);
      throw new Error('Your sign-in has expired. Reload the editor and sign in again (your draft is kept).');
    });
  }

  /* ---------- Publishing ---------- */
  function publish(data) {
    return freshSession().then(function (s) {
      return fetch(base + '/rest/v1/site_content?id=eq.main', {
        method: 'PATCH',
        headers: headers(s.access_token, { 'Content-Type': 'application/json', Prefer: 'return=representation' }),
        body: JSON.stringify({ data: data, updated_at: new Date().toISOString(), updated_by: s.user_id })
      });
    }).then(function (r) { return r.ok ? r.json() : fail(r); }).then(function (rows) {
      // Row-level security turns a refused update into "0 rows changed", not an error.
      if (!rows || !rows.length) throw new Error('This account is not allowed to publish. Ask the site owner to add it as an editor.');
      var d = rows[0].data;
      d.updatedAt = rows[0].updated_at;
      cached = d;
      writeJSON(CACHE_KEY, d);
      return d;
    });
  }

  // Earlier published versions, newest first (editors only).
  function versions(limit) {
    return freshSession().then(function (s) {
      return fetch(base + '/rest/v1/site_content_history?select=id,published_at,data&order=published_at.desc,id.desc&limit=' + (limit || 30), {
        headers: headers(s.access_token), cache: 'no-store'
      });
    }).then(function (r) { return r.ok ? r.json() : fail(r); });
  }

  window.SeatLive = {
    enabled: enabled, versions: versions,
    // What the page should show before the fresh copy arrives (only when this page applies live data).
    early: autoApply ? cached : null,
    ready: ready, load: load,
    session: session, signIn: signIn, signOut: signOut, publish: publish
  };
})();
