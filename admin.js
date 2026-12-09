/* Seat Plan Editor (admin.html): edits layout.json + guests.json in the browser.
   Nothing is uploaded anywhere: work autosaves to this browser's localStorage,
   and "Export" downloads the files you then put in the project and redeploy. */
(function () {
  'use strict';

  var CFG = window.SEAT_CONFIG || {};
  var P = window.SeatPlan;
  var $ = function (id) { return document.getElementById(id); };
  var E = window.EventInfo; // fills every [data-event] element (brand, PIN card, header preview)

  var SEATABLE = P.SEATABLE;
  var TYPE_NAMES = { round: 'Round table', long: 'Long table', rect: 'VIP table', stage: 'Stage', dancefloor: 'Dance floor', buffet: 'Buffet', decor: 'Decor', aisle: 'Aisle', wall: 'Wall', sketch: 'Sketch', label: 'Label' };

  /* ======================= PIN gate / sign-in ======================= */
  var PIN = CFG.adminPin == null ? '' : String(CFG.adminPin);
  var UNLOCK_KEY = 'findYourSeat.adminUnlocked';
  // With Supabase set up (config.js + live.js), the editor needs a real sign-in and "Publish" saves to the live site.
  var Live = window.SeatLive && window.SeatLive.enabled ? window.SeatLive : null;
  function unlock() { $('pinGate').hidden = true; $('app').hidden = false; setupLive(); start(); }
  function setupLive() {
    if (!Live) return;
    $('publishBtn').hidden = false;
    $('versionsBtn').hidden = false;
    $('signOutBtn').hidden = false;
    var s = Live.session();
    if (s && s.email) $('signOutBtn').title = 'Signed in as ' + s.email;
    $('exportBtn').classList.remove('btn-primary');
    $('exportBtn').classList.add('btn-ghost');
    $('exportBtn').textContent = 'Download';
    $('exportBtn').title = 'Download the files instead (only needed for a backup or a manual redeploy)';
    $('resetBtn').title = 'Discard the draft and reload what is published';
  }
  function gateLogin() {
    $('pinSub').textContent = 'Sign in to edit and publish.';
    $('emailInput').hidden = false;
    $('pinLabel').textContent = 'Password';
    var pw = $('pinInput');
    pw.placeholder = 'Password';
    pw.removeAttribute('inputmode');
    pw.setAttribute('autocomplete', 'current-password');
    pw.classList.add('is-password');
    $('pinForm').setAttribute('autocomplete', 'on');
    $('pinSubmit').textContent = 'Sign in';
    $('pinGate').hidden = false;
    $('emailInput').focus();
    $('pinForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = $('pinSubmit');
      btn.disabled = true;
      $('pinMsg').textContent = '';
      Live.signIn($('emailInput').value, pw.value).then(function () {
        pw.value = '';
        unlock();
      }, function (err) {
        $('pinMsg').textContent = err.message;
        pw.value = '';
        pw.focus();
      }).then(function () { btn.disabled = false; });
    });
  }
  // Runs at the very end of this file, once everything below is set up.
  function gate() {
  if (Live) { if (Live.session()) unlock(); else gateLogin(); return; }
  var unlocked = false;
  try { unlocked = sessionStorage.getItem(UNLOCK_KEY) === '1'; } catch (e) { /* ignore */ }
  if (!PIN || unlocked) unlock();
  else {
    $('pinGate').hidden = false;
    $('pinInput').focus();
    $('pinForm').addEventListener('submit', function (e) {
      e.preventDefault();
      if ($('pinInput').value === PIN) {
        try { sessionStorage.setItem(UNLOCK_KEY, '1'); } catch (err) { /* ignore */ }
        unlock();
      } else {
        $('pinMsg').textContent = 'That PIN is not right. Please try again.';
        $('pinInput').value = '';
        var f = $('pinInput');
        f.classList.remove('shake'); void f.offsetWidth; f.classList.add('shake');
        f.focus();
      }
    });
  }
  }

  /* ======================= State ======================= */
  var S = {
    layout: P.normalizeLayout({}), guests: [],
    selected: null, sel: [], tool: 'select', toolLock: false, lastBoxType: 'long', guides: [], draft: null, pathDraft: null, bgAdjust: false, dropId: null, zoom: 1, snap: true, grid: 10,
    history: [], future: [],
    sort: 'name', q: '', newIdx: -1,
    theme: window.Theme.normalize(window.Theme.DEFAULT), themes: [], publishedIds: [], configText: '', publishedThemeKey: '',
    event: E.normalize(CFG.event, CFG), publishedEventKey: '', indexText: '', fitted: false
  };
  function getObj(id) { for (var i = 0; i < S.layout.objects.length; i++) if (S.layout.objects[i].id === id) return S.layout.objects[i]; return null; }
  function seatables() { return S.layout.objects.filter(P.isSeatable); }
  function isNum(s) { return /^\d+$/.test(String(s).trim()); }
  function round1(v) { return Math.round(v * 10) / 10; }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function cleanGuests(arr) {
    return (Array.isArray(arr) ? arr : []).filter(function (g) { return g && g.name != null; })
      .map(function (g) { return { name: String(g.name).trim(), table: g.table == null ? '' : String(g.table).trim() }; });
  }
  function time() { return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }

  /* ======================= History & autosave ======================= */
  function snapshot() { return JSON.stringify({ layout: S.layout, guests: S.guests, selected: S.selected, sel: S.sel, theme: S.theme, themes: S.themes, event: S.event }); }
  function pushHistory() {
    S.history.push(snapshot());
    if (S.history.length > 150) S.history.shift();
    S.future = [];
    updateUndo();
  }
  function restore(str) {
    var d = JSON.parse(str);
    S.layout = d.layout; S.guests = d.guests;
    if (d.theme) S.theme = d.theme;
    if (d.themes) S.themes = d.themes;
    if (d.event) S.event = d.event;
    if (d.sel) S.sel = d.sel.filter(getObj);
    else S.sel = d.selected && getObj(d.selected) ? [d.selected] : [];
    S.selected = S.sel.length ? S.sel[S.sel.length - 1] : null;
    renderAll();
    save();
  }
  function undo() { if (!S.history.length) return; S.future.push(snapshot()); restore(S.history.pop()); updateUndo(); setStatus('Undone'); }
  function redo() { if (!S.future.length) return; S.history.push(snapshot()); restore(S.future.pop()); updateUndo(); setStatus('Redone'); }
  function updateUndo() { $('undoBtn').disabled = !S.history.length; $('redoBtn').disabled = !S.future.length; }

  // Every edit goes through change(): history + re-render + autosave.
  function change(fn, what) {
    pushHistory();
    fn();
    renderAll(what);
    save();
  }

  var saveTimer;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try {
        localStorage.setItem(P.DRAFT_KEY, JSON.stringify({ layout: S.layout, guests: S.guests, theme: S.theme, themes: S.themes, event: S.event, savedAt: Date.now() }));
        setStatus('Draft autosaved at ' + time() + (Live ? ' · Publish to update the live site' : ' · Export when you are done'));
        window.dispatchEvent(new Event('editordraft'));
      } catch (e) {
        setStatus('Could not autosave (browser storage is full or blocked). Export to keep your work.');
      }
    }, 250);
  }
  function setStatus(t) { $('status').textContent = t; }
  function banner(text, isError) {
    var b = $('banner');
    b.textContent = '';
    if (!text) { b.hidden = true; return; }
    b.appendChild(document.createTextNode(text + ' '));
    var x = el('button', 'btn-text btn-text-sm', 'Dismiss');
    x.type = 'button';
    x.addEventListener('click', function () { b.hidden = true; });
    b.appendChild(x);
    b.classList.toggle('is-error', !!isError);
    b.hidden = false;
  }

  /* ======================= Loading ======================= */
  function readDraft() { try { return JSON.parse(localStorage.getItem(P.DRAFT_KEY) || 'null'); } catch (e) { return null; } }
  function getJSON(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error(url + ' (HTTP ' + r.status + ')'); return r.json(); });
  }
  // The published site from the database, fetched once even when several loaders ask for it at the same time.
  var livePending = null;
  function liveData() {
    if (!Live) return Promise.resolve(null);
    if (!livePending) {
      livePending = Live.load().catch(function (err) {
        banner('Could not reach the database (' + err.message + '). Showing the files on the server instead; Publish will not work until the connection is back.', true);
        return null;
      });
      livePending.then(function () { setTimeout(function () { livePending = null; }, 0); });
    }
    return livePending;
  }
  function loadPublished() {
    return liveData().then(function (d) {
      if (d && d.layout && d.guests) {
        S.layout = P.normalizeLayout(d.layout);
        S.guests = cleanGuests(d.guests);
        return;
      }
      return loadPublishedFiles();
    });
  }
  function loadPublishedFiles() {
    return Promise.all([getJSON('layout.json'), getJSON('guests.json')]).then(function (r) {
      S.layout = P.normalizeLayout(r[0]);
      S.guests = cleanGuests(r[1]);
    });
  }
  function start() {
    loadThemeSources().then(startData);
  }
  function startData() {
    var d = readDraft();
    if (d && d.layout && d.guests) {
      S.layout = P.normalizeLayout(d.layout);
      S.guests = cleanGuests(d.guests);
      if (d.theme) S.theme = window.Theme.normalize(d.theme);
      if (Array.isArray(d.themes) && d.themes.length) S.themes = d.themes.map(window.Theme.normalize);
      if (d.event) S.event = E.normalize(d.event, CFG);
      if (!Live) banner('Restored your unsaved draft from ' + new Date(d.savedAt || Date.now()).toLocaleString() + '. Export to keep it, or Reset to go back to the published files.');
      else if (!S.publishedDataKey || S.publishedDataKey !== dataKey(currentData())) {
        banner('Restored your unpublished draft from ' + new Date(d.savedAt || Date.now()).toLocaleString() + '. Publish to put it on the live site, or Reset to go back to what is published.');
      }
      init();
    } else {
      loadPublished().then(function () {
        if (S.publishedEvent) S.event = E.normalize(S.publishedEvent, CFG);
        init();
      }, function (err) {
        S.layout = P.normalizeLayout({ canvas: { width: 360, height: 580 }, objects: [] });
        S.guests = [];
        banner('Could not load the published files: ' + err.message + '. Use Import to load layout.json and guests.json.', true);
        init();
      });
    }
  }
  function init() {
    renderAll();
    updateUndo();
    requestAnimationFrame(fitZoom);
    setStatus('Ready · changes autosave in this browser');
  }

  /* ======================= Layout editor (draw mode) ======================= */
  var LT = window.LayoutTools;
  var stage = $('canvasStage'), wrap = $('canvasWrap'), planLayer = $('planLayer'), bgImg = $('bgLayer'), ins = $('inspector');
  var BOXTYPES = ['long', 'rect', 'stage', 'dancefloor', 'buffet', 'decor'];
  var PATHTYPES = ['wall', 'aisle', 'sketch'];
  var KEYTOOLS = { v: 'select', r: 'rect', o: 'circle', l: 'wall', a: 'aisle', t: 'text', p: 'pen', h: 'hand' };
  var HINTS = {
    select: 'Click to select · drag to move · Shift-click or drag a box to select several · right-click (or long-press) for more',
    rect: 'Drag to draw a rectangle, or click for the default size. Choose what it is in the panel.',
    circle: 'Drag to draw a round table, or click for the default size · Shift: draw from the centre',
    wall: 'Click to add corners · double-click or Enter to finish · click the first point to close the room · Shift: straight angles',
    aisle: 'Click to add points along the walkway · double-click or Enter to finish · Shift: straight angles',
    text: 'Click where the label should go, then type it in the panel',
    pen: 'Sketch a shape: circles become round tables, boxes become rectangles, lines become walls',
    hand: 'Drag to move around · scroll or pinch to zoom',
    measure: 'Drag along a wall whose real length you know'
  };
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function d2(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

  function guestCounts() {
    var c = {};
    S.guests.forEach(function (g) {
      var o = P.findObject(S.layout, g.table);
      if (o) c[o.id] = (c[o.id] || 0) + 1;
    });
    return c;
  }

  function renderAll(what) {
    renderCanvas();
    if (what !== 'keepInspector') renderInspector();
    renderGuests();
    renderTheme();
    renderEvent();
  }

  /* ---------- Selection ---------- */
  function selObjs() { return S.sel.map(getObj).filter(Boolean); }
  function isSel(id) { return S.sel.indexOf(id) >= 0; }
  // Selecting one object of a group selects the whole group.
  function withGroups(ids) {
    var out = [];
    ids.forEach(function (id) {
      var o = getObj(id);
      if (!o) return;
      if (o.group) S.layout.objects.forEach(function (p) { if (p.group === o.group && out.indexOf(p.id) < 0) out.push(p.id); });
      if (out.indexOf(id) < 0) out.push(id);
    });
    return out;
  }
  function setSel(ids) {
    S.sel = withGroups(ids || []);
    S.selected = S.sel.length ? S.sel[S.sel.length - 1] : null;
  }
  function select(id) {
    setSel(id ? [id] : []);
    renderCanvas();
    renderInspector();
  }
  function snapV(v) { return S.snap ? Math.round(v / S.grid) * S.grid : round1(v); }
  function snapP(p) { return { x: snapV(p.x), y: snapV(p.y) }; }

  /* ---------- Real-world scale ---------- */
  function unitLen(px) {
    var sc = S.layout.scale;
    if (!sc) return Math.round(px) + ' px';
    var m = px / sc.pxPerM;
    return sc.unit === 'ft' ? (m / 0.3048).toFixed(1) + ' ft' : m.toFixed(m < 10 ? 2 : 1) + ' m';
  }
  function sizeText(o) {
    if (o.type === 'round') return '⌀ ' + unitLen(o.r * 2);
    if (P.PATH[o.type]) { var L = 0; for (var i = 1; i < o.points.length; i++) L += Math.hypot(o.points[i][0] - o.points[i - 1][0], o.points[i][1] - o.points[i - 1][1]); return unitLen(L) + ' long'; }
    if (o.w != null) return unitLen(o.w) + ' × ' + unitLen(o.h);
    return '';
  }

  /* ---------- Rendering ---------- */
  function hs() { return 9 / Math.max(.35, S.zoom); } // handle size in plan units (constant on screen)
  function rotAttr(o) {
    if (!o.rotation) return '';
    var c = P.center(o);
    return ' transform="rotate(' + o.rotation + ' ' + round1(c.x) + ' ' + round1(c.y) + ')"';
  }
  function selOutline(o) {
    if (P.PATH[o.type]) {
      return '<path class="ed-sel-path" d="' + o.points.map(function (p, i) { return (i ? 'L' : 'M') + p[0] + ' ' + p[1]; }).join(' ') + (o.closed ? ' Z' : '') + '"/>';
    }
    var b = P.localBox(o), pad = 3 / Math.max(.5, S.zoom);
    return '<rect class="ed-sel' + (o.locked ? ' is-locked' : '') + '" x="' + round1(b.x - pad) + '" y="' + round1(b.y - pad) + '" width="' + round1(b.w + pad * 2) + '" height="' + round1(b.h + pad * 2) + '" rx="4"' + rotAttr(o) + '/>';
  }
  function handlesSvg(o) {
    if (o.locked) return '';
    var h = hs(), out = '';
    if (P.PATH[o.type]) {
      o.points.forEach(function (p, i) { out += '<circle class="ed-vertex" data-handle="p' + i + '" cx="' + p[0] + '" cy="' + p[1] + '" r="' + round1(h * .55) + '"/>'; });
      return out;
    }
    if (o.type === 'round') return '<rect class="ed-handle h-e" data-handle="r" x="' + round1(o.x + o.r - h / 2) + '" y="' + round1(o.y - h / 2) + '" width="' + round1(h) + '" height="' + round1(h) + '" rx="2"/>';
    var b = o.type === 'label' ? P.localBox(o) : { x: o.x, y: o.y, w: o.w, h: o.h }, cx = b.x + b.w / 2;
    out = '<g' + rotAttr(o) + '>';
    if (o.type !== 'label') {
      [['nw', b.x, b.y], ['ne', b.x + b.w, b.y], ['se', b.x + b.w, b.y + b.h], ['sw', b.x, b.y + b.h]].forEach(function (c) {
        out += '<rect class="ed-handle h-' + c[0] + '" data-handle="' + c[0] + '" x="' + round1(c[1] - h / 2) + '" y="' + round1(c[2] - h / 2) + '" width="' + round1(h) + '" height="' + round1(h) + '" rx="2"/>';
      });
    }
    var top = b.y - 3, ry = top - 22 / Math.max(.4, S.zoom);
    out += '<line class="ed-rot-line" x1="' + round1(cx) + '" y1="' + round1(top) + '" x2="' + round1(cx) + '" y2="' + round1(ry) + '"/>' +
      '<circle class="ed-rot" data-handle="rot" cx="' + round1(cx) + '" cy="' + round1(ry) + '" r="' + round1(h * .6) + '"><title>Rotate (snaps to 15°, Alt for free)</title></circle>';
    return out + '</g>';
  }
  function unionBox(list) {
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    list.forEach(function (o) { var b = o.x != null && o.w != null && o.type == null ? o : P.bbox(o); x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); });
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  function tag(text, x, y) {
    var fs = 10 / Math.max(.4, S.zoom);
    return '<text class="ed-dim" x="' + round1(x) + '" y="' + round1(y) + '" font-size="' + round1(fs) + '">' + text + '</text>';
  }
  function draftSvg() {
    var d = S.draft, out = '';
    var pd = S.pathDraft;
    if (pd) {
      var pts = pd.pts.concat(pd.cursor ? [[pd.cursor.x, pd.cursor.y]] : []);
      out += '<path class="ed-draft-line' + (pd.type === 'aisle' ? ' is-aisle' : '') + '" d="' + pts.map(function (p, i) { return (i ? 'L' : 'M') + p[0] + ' ' + p[1]; }).join(' ') + '"/>';
      pd.pts.forEach(function (p, i) { out += '<circle class="ed-vertex' + (i === 0 && pd.pts.length >= 3 ? ' is-close' : '') + '" cx="' + p[0] + '" cy="' + p[1] + '" r="' + round1(hs() * .5) + '"/>'; });
      if (pd.cursor && pd.pts.length) { var l = pd.pts[pd.pts.length - 1]; out += tag(unitLen(Math.hypot(pd.cursor.x - l[0], pd.cursor.y - l[1])), pd.cursor.x + 8 / S.zoom, pd.cursor.y - 8 / S.zoom); }
    }
    if (!d) return out;
    if (d.kind === 'rect') {
      out += '<rect class="ed-draft" x="' + d.x + '" y="' + d.y + '" width="' + d.w + '" height="' + d.h + '" rx="3"/>' + tag(unitLen(d.w) + ' × ' + unitLen(d.h), d.x + d.w / 2, d.y - 8 / S.zoom);
    } else if (d.kind === 'circle') {
      out += '<circle class="ed-draft" cx="' + d.cx + '" cy="' + d.cy + '" r="' + d.r + '"/>' + tag('⌀ ' + unitLen(d.r * 2) + ' · ' + seatsForRound(d.r) + ' seats', d.cx, d.cy - d.r - 10 / S.zoom);
    } else if (d.kind === 'pen') {
      out += '<path class="ed-pen" d="' + d.pts.map(function (p, i) { return (i ? 'L' : 'M') + round1(p[0]) + ' ' + round1(p[1]); }).join(' ') + '"/>';
    } else if (d.kind === 'marquee') {
      out += '<rect class="ed-marquee" x="' + d.x + '" y="' + d.y + '" width="' + d.w + '" height="' + d.h + '"/>';
    } else if (d.kind === 'measure') {
      out += '<line class="ed-measure" x1="' + d.a.x + '" y1="' + d.a.y + '" x2="' + d.b.x + '" y2="' + d.b.y + '"/>' + tag(Math.round(d2(d.a, d.b)) + ' px', (d.a.x + d.b.x) / 2, (d.a.y + d.b.y) / 2 - 8 / S.zoom);
    }
    return out;
  }
  function guidesSvg() {
    var out = '';
    (S.guides || []).forEach(function (g) {
      if (g.kind === 'gap') {
        out += '<line class="ed-gap" x1="' + round1(g.x1) + '" y1="' + round1(g.y1) + '" x2="' + round1(g.x2) + '" y2="' + round1(g.y2) + '"/>' + tag('=', (g.x1 + g.x2) / 2, (g.y1 + g.y2) / 2 - 5 / S.zoom);
      } else out += '<line class="ed-guide" x1="' + round1(g.x1) + '" y1="' + round1(g.y1) + '" x2="' + round1(g.x2) + '" y2="' + round1(g.y2) + '"/>';
    });
    return out;
  }

  function renderCanvas() {
    var L = S.layout, W = L.canvas.width, H = L.canvas.height, z = S.zoom;
    stage.style.width = W * z + 'px';
    stage.style.height = H * z + 'px';
    stage.style.setProperty('--grid', S.grid * z + 'px');
    stage.classList.toggle('show-grid', S.snap);
    stage.setAttribute('data-tool', S.bgAdjust ? 'bg' : S.tool);
    var counts = guestCounts(), ov = '';
    L.objects.forEach(function (o) {
      if (!P.isSeatable(o)) return;
      var b = P.bbox(o), n = counts[o.id] || 0, over = o.seats && n > o.seats;
      ov += '<text class="ed-count' + (over ? ' is-over' : '') + '" x="' + round1(b.x + b.w / 2) + '" y="' + round1(b.y + b.h + 7) + '">' + n + '/' + (o.seats || 0) + '</text>';
    });
    var sel = selObjs();
    sel.forEach(function (o) { ov += selOutline(o); });
    if (sel.length > 1) { var u = unionBox(sel); ov += '<rect class="ed-sel-all" x="' + round1(u.x - 6) + '" y="' + round1(u.y - 6) + '" width="' + round1(u.w + 12) + '" height="' + round1(u.h + 12) + '"/>'; }
    if (sel.length === 1 && S.tool === 'select' && !S.bgAdjust) ov += handlesSvg(sel[0]);
    ov += guidesSvg() + draftSvg();
    planLayer.innerHTML = P.render(L, { editor: true }).replace('</svg>', ov + '</svg>');
    L.objects.forEach(function (o) {
      var over = P.isSeatable(o) && o.seats && (counts[o.id] || 0) > o.seats;
      if (!over && o.id !== S.dropId) return;
      var g = planLayer.querySelector('[data-id="' + CSS.escape(o.id) + '"]');
      if (g) { if (over) g.classList.add('ed-over'); if (o.id === S.dropId) g.classList.add('ed-drop'); }
    });
    renderBg();
    $('zoomLevel').textContent = Math.round(z * 100) + '%';
    document.querySelectorAll('[data-tool]').forEach(function (b) { if (b.tagName === 'BUTTON') b.setAttribute('aria-pressed', String(b.getAttribute('data-tool') === S.tool && !S.bgAdjust)); });
    $('drawHint').textContent = S.bgAdjust ? 'Drag to move the floor plan · use the panel to resize, rotate or lock it' : HINTS[S.tool] || '';
  }

  /* ---------- Objects: create, number, duplicate ---------- */
  function nextNumber() {
    var max = 0;
    S.layout.objects.forEach(function (o) {
      if (!P.SEATABLE[o.type]) return;
      [o.id, o.label].forEach(function (s) { if (isNum(s)) max = Math.max(max, parseInt(s, 10)); });
    });
    var n = max + 1;
    while (getObj(String(n))) n++;
    return String(n);
  }
  function nextVip() {
    for (var i = 0; i < 26; i++) {
      var l = 'VIP ' + String.fromCharCode(65 + i);
      if (!getObj(l) && !S.layout.objects.some(function (o) { return o.label === l; })) return l;
    }
    return uniqueId('VIP');
  }
  function uniqueId(base) {
    if (!getObj(base)) return base;
    for (var i = 2; ; i++) if (!getObj(base + i)) return base + i;
  }
  function seatsForRound(r) { return Math.max(2, Math.min(20, Math.round(2 * Math.PI * (r + 8) / 19))); }
  function seatsForLong(w, h) { return Math.max(2, Math.min(30, 2 * Math.floor(Math.max(w, h) / 18))); }
  // Give a new object its id and label (tables are numbered, VIP tables lettered). Call inside change() and push right away.
  function identify(o) {
    var d = P.DEFAULTS[o.type];
    if (o.type === 'round' || o.type === 'long') { o.id = nextNumber(); o.label = o.id; }
    else if (o.type === 'rect') { o.label = nextVip(); o.id = o.label; }
    else if (P.PATH[o.type]) { o.id = uniqueId(o.type); o.label = ''; }
    else { if (o.label == null) o.label = d.label; o.id = uniqueId(o.type === 'dancefloor' ? 'dance' : o.type); }
    if (P.SEATABLE[o.type] && o.seats == null) o.seats = d.seats;
    return o;
  }
  // Re-number a copy (tables get the next number, everything else a fresh id).
  function reidentify(c) {
    if (P.SEATABLE[c.type] && isNum(c.label)) { c.id = nextNumber(); c.label = c.id; }
    else if (c.type === 'rect' && /^VIP /.test(c.label)) { c.label = nextVip(); c.id = c.label; }
    else c.id = uniqueId(String(c.id).replace(/\*+$/, '').replace(/\d+$/, '') || c.type);
    return c;
  }
  function addNew(objs, msg, keepTool) {
    var ids = [];
    change(function () {
      objs.forEach(function (o) { identify(o); S.layout.objects.push(o); ids.push(o.id); });
      setSel(ids);
    });
    if (!keepTool && !S.toolLock) setTool('select', true);
    setStatus(msg || ('Added ' + objs.map(function (o) { return P.PATH[o.type] ? TYPE_NAMES[o.type].toLowerCase() : '"' + P.displayLabel(o) + '"'; }).join(', ')));
  }
  function translate(o, from, dx, dy) {
    if (P.PATH[o.type]) o.points = from.points.map(function (p) { return [round1(p[0] + dx), round1(p[1] + dy)]; });
    else { o.x = round1(from.x + dx); o.y = round1(from.y + dy); }
  }
  function copyObjects(list, dx, dy) {
    var out = [];
    list.forEach(function (o) {
      var c = clone(o);
      delete c.group;
      translate(c, o, dx, dy);
      reidentify(c);
      S.layout.objects.push(c);
      out.push(c.id);
    });
    // copies of a group form a new group
    var groups = {};
    list.forEach(function (o, i) { if (o.group) { groups[o.group] = groups[o.group] || 'g' + Date.now().toString(36) + i; getObj(out[i]).group = groups[o.group]; } });
    return out;
  }
  function duplicateSelected() {
    var list = selObjs();
    if (!list.length) return;
    var ids;
    change(function () { ids = copyObjects(list, S.grid * 2, S.grid * 2); setSel(ids); });
    setStatus('Duplicated ' + (list.length === 1 ? '"' + P.displayLabel(getObj(ids[0])) + '"' : list.length + ' objects'));
  }
  var clipboard = null;
  function copySelected() {
    var list = selObjs();
    if (!list.length) return;
    clipboard = clone(list);
    setStatus('Copied ' + (list.length === 1 ? '1 object' : list.length + ' objects') + ' · Ctrl+V to paste');
  }
  function paste() {
    if (!clipboard || !clipboard.length) return;
    var ids;
    change(function () { ids = copyObjects(clipboard, S.grid * 2, S.grid * 2); setSel(ids); });
    clipboard = ids.map(function (id) { return clone(getObj(id)); }); // next paste lands a step further
    setStatus('Pasted ' + ids.length + (ids.length === 1 ? ' object' : ' objects'));
  }

  /* ---------- Delete (with guests on the table) ---------- */
  function deleteSelected() {
    var all = selObjs(), list = all.filter(function (o) { return !o.locked; });
    if (!list.length) { if (all.length) setStatus('That object is locked. Unlock it in the panel first.'); return; }
    var counts = guestCounts(), seated = list.filter(function (o) { return P.isSeatable(o) && counts[o.id]; });
    if (!seated.length) return doDelete(list);
    var n = seated.reduce(function (t, o) { return t + counts[o.id]; }, 0);
    $('moveText').textContent = (seated.length === 1 ? P.displayLabel(seated[0]) + ' has ' : seated.length + ' of these tables have ') + n + (n === 1 ? ' guest' : ' guests') + '. Where should ' + (n === 1 ? 'they' : 'they') + ' go?';
    var sel = $('moveTarget');
    sel.textContent = '';
    var none = el('option', null, 'Leave them without a table'); none.value = ''; sel.appendChild(none);
    seatables().filter(function (o) { return list.indexOf(o) < 0; }).sort(tableOrder).forEach(function (o) {
      var c = counts[o.id] || 0, opt = el('option', null, P.displayLabel(o) + ' (' + c + '/' + o.seats + ' seats)');
      opt.value = o.id;
      sel.appendChild(opt);
    });
    $('moveDialog').showModal();
    $('moveConfirm').onclick = function () { $('moveDialog').close(); doDelete(list, sel.value); };
  }
  function doDelete(list, moveTo) {
    var moved = 0;
    change(function () {
      if (moveTo !== undefined) S.guests.forEach(function (g) {
        var f = P.findObject(S.layout, g.table);
        if (f && list.indexOf(f) >= 0) { g.table = moveTo; moved++; }
      });
      S.layout.objects = S.layout.objects.filter(function (p) { return list.indexOf(p) < 0; });
      setSel([]);
    });
    var target = moveTo ? getObj(moveTo) : null;
    setStatus('Deleted ' + (list.length === 1 ? '"' + P.displayLabel(list[0]) + '"' : list.length + ' objects') +
      (moved ? ' · ' + moved + ' guests ' + (target ? 'moved to ' + P.displayLabel(target) : 'now have no table') : '') + ' · Ctrl+Z to undo');
  }

  /* ---------- Tools ---------- */
  function setTool(t, quiet) {
    if (S.pathDraft && t !== S.tool) finishPath(false);
    S.tool = t;
    S.bgAdjust = false;
    S.draft = null;
    if (!quiet) renderCanvas();
    else renderCanvas();
  }
  document.querySelectorAll('button[data-tool]').forEach(function (b) {
    b.addEventListener('click', function () { setTool(b.getAttribute('data-tool')); wrap.focus({ preventScroll: true }); });
  });
  $('toolLock').addEventListener('click', function () {
    S.toolLock = !S.toolLock;
    $('toolLock').setAttribute('aria-pressed', String(S.toolLock));
    setStatus(S.toolLock ? 'Tool stays active after drawing (click the lock again to return to Select each time)' : 'Back to Select after each drawing');
  });

  function svgPoint(e) {
    var r = stage.getBoundingClientRect();
    return { x: (e.clientX - r.left) / S.zoom, y: (e.clientY - r.top) / S.zoom };
  }

  /* ---------- Smart guides & snapping while moving ---------- */
  function smartSnap(start, dx, dy, free) {
    var ids = {}, guides = [];
    start.forEach(function (s) { ids[s.o.id] = true; });
    var b0 = unionBox(start.map(function (s) { return s.from; }));
    var mb = { x: b0.x + dx, y: b0.y + dy, w: b0.w, h: b0.h };
    if (free) return { dx: dx, dy: dy, guides: guides };
    var th = 6 / S.zoom, W = S.layout.canvas.width, H = S.layout.canvas.height;
    var others = S.layout.objects.filter(function (o) { return !ids[o.id]; }).map(P.bbox);
    var axes = [
      { k: 'x', s: 'w', ok: 'y', os: 'h', extra: [W / 2] },
      { k: 'y', s: 'h', ok: 'x', os: 'w', extra: [H / 2] }
    ];
    var shift = { x: 0, y: 0 };
    axes.forEach(function (A) {
      var mine = [mb[A.k], mb[A.k] + mb[A.s] / 2, mb[A.k] + mb[A.s]], best = null;
      others.forEach(function (b) {
        [b[A.k], b[A.k] + b[A.s] / 2, b[A.k] + b[A.s]].forEach(function (v) {
          mine.forEach(function (m) { var d = v - m; if (Math.abs(d) <= th && (!best || Math.abs(d) < Math.abs(best.d))) best = { d: d, v: v, b: b }; });
        });
      });
      A.extra.forEach(function (v) { mine.forEach(function (m) { var d = v - m; if (Math.abs(d) <= th && (!best || Math.abs(d) < Math.abs(best.d))) best = { d: d, v: v, b: null }; }); });
      if (best) {
        shift[A.k] = best.d;
        var lo = Math.min(mb[A.ok], best.b ? best.b[A.ok] : 0), hi = Math.max(mb[A.ok] + mb[A.os], best.b ? best.b[A.ok] + best.b[A.os] : (A.k === 'x' ? H : W));
        guides.push(A.k === 'x' ? { x1: best.v, y1: lo - 8, x2: best.v, y2: hi + 8 } : { x1: lo - 8, y1: best.v, x2: hi + 8, y2: best.v });
        return;
      }
      // equal spacing between the nearest neighbours on either side (same row / column)
      var row = others.filter(function (b) { return b[A.ok] < mb[A.ok] + mb[A.os] && mb[A.ok] < b[A.ok] + b[A.os]; });
      var before = null, after = null;
      row.forEach(function (b) {
        if (b[A.k] + b[A.s] <= mb[A.k] + th && (!before || b[A.k] + b[A.s] > before[A.k] + before[A.s])) before = b;
        if (b[A.k] >= mb[A.k] + mb[A.s] - th && (!after || b[A.k] < after[A.k])) after = b;
      });
      if (before && after) {
        var gapA = mb[A.k] - (before[A.k] + before[A.s]), gapB = after[A.k] - (mb[A.k] + mb[A.s]);
        if (Math.abs(gapA - gapB) <= th * 2) {
          var d = (gapB - gapA) / 2, mid = mb[A.ok] + mb[A.os] / 2, g = (gapA + gapB) / 2, start0 = mb[A.k] + d;
          shift[A.k] = d;
          if (A.k === 'x') guides.push({ kind: 'gap', x1: start0 - g, y1: mid, x2: start0, y2: mid }, { kind: 'gap', x1: start0 + mb.w, y1: mid, x2: start0 + mb.w + g, y2: mid });
          else guides.push({ kind: 'gap', x1: mid, y1: start0 - g, x2: mid, y2: start0 }, { kind: 'gap', x1: mid, y1: start0 + mb.h, x2: mid, y2: start0 + mb.h + g });
          return;
        }
      }
      if (S.snap) { // grid: snap the first object's anchor
        var f = start[0].from, anchor = P.PATH[f.type] ? f.points[0][A.k === 'x' ? 0 : 1] : f[A.k];
        shift[A.k] = snapV(anchor + (A.k === 'x' ? dx : dy)) - (anchor + (A.k === 'x' ? dx : dy));
      }
    });
    return { dx: dx + shift.x, dy: dy + shift.y, guides: guides };
  }

  /* ---------- Pointer input: tools, drag, resize, rotate, marquee, pan, pinch ---------- */
  var op = null, ptrs = {}, pinch = null, spaceDown = false;

  function cancelOp() {
    if (op && op.lp) clearTimeout(op.lp);
    if (op && op.moved && S.history.length) { var prev = S.history.pop(); restore(prev); updateUndo(); }
    op = null;
    S.draft = null;
    S.guides = [];
    stage.classList.remove('is-dragging');
  }

  wrap.addEventListener('pointerdown', function (e) {
    if (e.target.closest('.canvas-ui')) return;
    closeMenu();
    ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
    var n = Object.keys(ptrs).length;
    if (n === 2) { startPinch(); return; }
    if (n > 2 || e.button === 2) return;
    wrap.focus({ preventScroll: true });
    try { wrap.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    var p = svgPoint(e);
    e.preventDefault();
    if (e.button === 1 || S.tool === 'hand' || spaceDown) {
      op = { mode: 'pan', x0: e.clientX, y0: e.clientY, sl: wrap.scrollLeft, st: wrap.scrollTop };
      stage.classList.add('is-panning');
      return;
    }
    if (S.bgAdjust && S.bg) {
      if (S.bg.locked) { setStatus('The floor plan is locked. Unlock it in the panel to move it.'); return; }
      op = { mode: 'bg', p0: p, x0: S.bg.x, y0: S.bg.y };
      return;
    }
    switch (S.tool) {
      case 'select': downSelect(e, p); break;
      case 'rect': case 'circle':
        var q = snapP(p);
        op = { mode: 'shape', kind: S.tool, a: q, b: q, shift: e.shiftKey };
        updateShapeDraft();
        break;
      case 'wall': case 'aisle': downPath(e, p); break;
      case 'text':
        var tp = snapP(p);
        addNew([{ type: 'label', label: 'LABEL', x: tp.x, y: tp.y }], 'Added a label · type its text in the panel');
        var li = ins.querySelector('[data-key="label"]');
        if (li) { li.focus(); li.select(); }
        return;
      case 'pen': op = { mode: 'pen', pts: [[p.x, p.y]] }; S.draft = { kind: 'pen', pts: op.pts }; break;
      case 'measure': op = { mode: 'measure', a: p, b: p }; S.draft = { kind: 'measure', a: p, b: p }; break;
    }
    renderCanvas();
  });

  function downSelect(e, p) {
    var handle = e.target.closest('[data-handle]'), g = e.target.closest('#planLayer [data-id]');
    if (handle && S.sel.length === 1) {
      var ho = selObjs()[0];
      if (ho && !ho.locked) { op = { mode: 'handle', h: handle.getAttribute('data-handle'), o: ho, from: clone(ho), p0: p, moved: false }; return; }
    }
    if (g) {
      var id = g.getAttribute('data-id');
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        var grp = withGroups([id]);
        if (isSel(id)) setSel(S.sel.filter(function (x) { return grp.indexOf(x) < 0; }));
        else setSel(S.sel.concat(grp));
        renderCanvas();
        renderInspector();
        return;
      }
      var fresh = !isSel(id);
      if (fresh) setSel([id]);
      renderInspector();
      var movable = selObjs().filter(function (o) { return !o.locked; });
      op = { mode: 'move', id: id, fresh: fresh, p0: p, start: movable.map(function (o) { return { o: o, from: clone(o) }; }), moved: false };
      if (e.pointerType !== 'mouse') {
        var cx = e.clientX, cy = e.clientY;
        op.lp = setTimeout(function () { if (op && op.mode === 'move' && !op.moved) { op = null; openMenu(cx, cy); } }, 550);
      }
      return;
    }
    if (!e.shiftKey) setSel([]);
    renderInspector();
    op = { mode: 'marquee', a: p, b: p, base: e.shiftKey ? S.sel.slice() : [] };
  }

  function downPath(e, p) {
    var q = snapP(p), pd = S.pathDraft;
    if (pd && e.shiftKey) q = straighten(pd.pts[pd.pts.length - 1], q);
    if (!pd) { S.pathDraft = { type: S.tool, pts: [[q.x, q.y]], cursor: q }; return; }
    var first = pd.pts[0], last = pd.pts[pd.pts.length - 1];
    if (pd.type === 'wall' && pd.pts.length >= 3 && Math.hypot(q.x - first[0], q.y - first[1]) <= 10 / S.zoom) { finishPath(true); return; }
    if (Math.hypot(q.x - last[0], q.y - last[1]) < 2) { finishPath(false); return; } // second click on the same spot = finish
    pd.pts.push([q.x, q.y]);
  }
  function straighten(from, q) { // Shift: lock to 0/45/90°
    var dx = q.x - from[0], dy = q.y - from[1], len = Math.hypot(dx, dy), a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    return { x: round1(from[0] + Math.cos(a) * len), y: round1(from[1] + Math.sin(a) * len) };
  }
  function finishPath(closed) {
    var pd = S.pathDraft;
    S.pathDraft = null;
    if (!pd) return;
    var pts = [];
    pd.pts.forEach(function (p) { if (!pts.length || Math.hypot(p[0] - pts[pts.length - 1][0], p[1] - pts[pts.length - 1][1]) >= 2) pts.push(p); });
    if (pts.length < 2) { renderCanvas(); return; }
    var o = { type: pd.type, points: pts };
    if (closed && pd.type === 'wall') o.closed = true;
    addNew([o], 'Added ' + (pd.type === 'wall' ? (closed ? 'a closed room outline' : 'a wall') : 'an aisle') + ' · ' + sizeText(o));
  }
  wrap.addEventListener('dblclick', function (e) {
    if (S.pathDraft) { finishPath(false); return; }
    if (S.tool === 'select') { // double-click an object: edit its label
      var g = e.target.closest('#planLayer [data-id]');
      if (g) { var li = ins.querySelector('[data-key="label"]'); if (li) { li.focus(); li.select(); } }
    }
  });

  function updateShapeDraft() {
    var a = op.a, b = op.b, w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
    if (op.kind === 'rect') S.draft = { kind: 'rect', x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: w, h: h };
    else if (op.shift) S.draft = { kind: 'circle', cx: a.x, cy: a.y, r: round1(Math.max(w, h)) };
    else { var r = Math.max(w, h) / 2; S.draft = { kind: 'circle', cx: round1(a.x + (b.x >= a.x ? r : -r)), cy: round1(a.y + (b.y >= a.y ? r : -r)), r: round1(r) }; }
  }

  wrap.addEventListener('pointermove', function (e) {
    if (ptrs[e.pointerId]) ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
    if (pinch) { updatePinch(); return; }
    var p = svgPoint(e);
    if (!op) {
      if (S.pathDraft) {
        var q = snapP(p), pd = S.pathDraft;
        if (e.shiftKey && pd.pts.length) q = straighten(pd.pts[pd.pts.length - 1], q);
        pd.cursor = q;
        renderCanvas();
      }
      return;
    }
    switch (op.mode) {
      case 'pan':
        wrap.scrollLeft = op.sl - (e.clientX - op.x0);
        wrap.scrollTop = op.st - (e.clientY - op.y0);
        return;
      case 'bg':
        S.bg.x = round1(op.x0 + p.x - op.p0.x);
        S.bg.y = round1(op.y0 + p.y - op.p0.y);
        renderBg();
        return;
      case 'move':
        var dx = p.x - op.p0.x, dy = p.y - op.p0.y;
        if (!op.moved && Math.hypot(dx, dy) * S.zoom < 4) return;
        if (!op.start.length) return;
        if (!op.moved) { clearTimeout(op.lp); pushHistory(); op.moved = true; stage.classList.add('is-dragging'); }
        var res = smartSnap(op.start, dx, dy, e.altKey);
        op.start.forEach(function (s) { translate(s.o, s.from, res.dx, res.dy); });
        S.guides = res.guides;
        if (op.start.length === 1) syncInspectorNumbers(op.start[0].o);
        break;
      case 'handle':
        if (!op.moved && Math.hypot(p.x - op.p0.x, p.y - op.p0.y) * S.zoom < 2) return;
        if (!op.moved) { pushHistory(); op.moved = true; }
        dragHandle(op, p, e);
        syncInspectorNumbers(op.o);
        break;
      case 'marquee':
        op.b = p;
        var r = { x: Math.min(op.a.x, p.x), y: Math.min(op.a.y, p.y), w: Math.abs(p.x - op.a.x), h: Math.abs(p.y - op.a.y) };
        S.draft = { kind: 'marquee', x: r.x, y: r.y, w: r.w, h: r.h };
        var hit = S.layout.objects.filter(function (o) { var b = P.bbox(o); return b.x < r.x + r.w && r.x < b.x + b.w && b.y < r.y + r.h && r.y < b.y + b.h; }).map(function (o) { return o.id; });
        setSel(op.base.concat(hit.filter(function (id) { return op.base.indexOf(id) < 0; })));
        break;
      case 'shape':
        op.b = snapP(p);
        op.shift = e.shiftKey;
        updateShapeDraft();
        break;
      case 'pen':
        var last = op.pts[op.pts.length - 1];
        if (Math.hypot(p.x - last[0], p.y - last[1]) * S.zoom >= 2) op.pts.push([p.x, p.y]);
        break;
      case 'measure':
        op.b = e.shiftKey ? straighten([op.a.x, op.a.y], p) : p;
        S.draft = { kind: 'measure', a: op.a, b: op.b };
        break;
    }
    renderCanvas();
  });

  function dragHandle(op, p, e) {
    var o = op.o, s = op.from, h = op.h;
    if (h.charAt(0) === 'p') { // a corner of a wall / aisle
      var i = +h.slice(1), q = snapP(p);
      if (e.shiftKey && o.points.length > 1) q = straighten(o.points[i ? i - 1 : 1], q);
      o.points[i] = [q.x, q.y];
      return;
    }
    var c = P.center(s);
    if (h === 'r') { var r = Math.hypot(p.x - c.x, p.y - c.y); o.r = Math.max(8, S.snap ? Math.round(r / (S.grid / 2)) * (S.grid / 2) : round1(r)); return; }
    if (h === 'rot') {
      var ang = Math.atan2(p.y - c.y, p.x - c.x) * 180 / Math.PI + 90;
      if (!e.altKey) ang = Math.round(ang / 15) * 15;
      ang = Math.round((((ang % 360) + 360) % 360) * 10) / 10;
      if (ang) o.rotation = ang; else delete o.rotation;
      return;
    }
    // corner resize in the object's own (rotated) frame, opposite corner fixed
    var rot = s.rotation || 0, sx = h.indexOf('e') >= 0 ? 1 : -1, sy = h.indexOf('s') >= 0 ? 1 : -1;
    var Q = P.rotatePt(c.x - sx * s.w / 2, c.y - sy * s.h / 2, c.x, c.y, rot);
    var v = P.rotatePt(p.x, p.y, Q.x, Q.y, -rot);
    var w = Math.max(6, sx * (v.x - Q.x)), hh = Math.max(6, sy * (v.y - Q.y));
    if (e.shiftKey) { var k = Math.max(w / s.w, hh / s.h); w = s.w * k; hh = s.h * k; }
    else if (S.snap && !rot) { w = Math.max(S.grid, Math.round(w / S.grid) * S.grid); hh = Math.max(S.grid, Math.round(hh / S.grid) * S.grid); }
    var nc = P.rotatePt(Q.x + sx * w / 2, Q.y + sy * hh / 2, Q.x, Q.y, rot);
    o.w = round1(w); o.h = round1(hh); o.x = round1(nc.x - w / 2); o.y = round1(nc.y - hh / 2);
  }

  function endPointer(e) {
    delete ptrs[e.pointerId];
    if (pinch) { if (Object.keys(ptrs).length < 2) pinch = null; return; }
    if (!op) return;
    var o = op;
    op = null;
    if (o.lp) clearTimeout(o.lp);
    stage.classList.remove('is-dragging', 'is-panning');
    S.guides = [];
    switch (o.mode) {
      case 'move':
        if (o.moved) { renderAll(); save(); return; }
        // a plain click on one object of a multi-selection selects just that one
        if (!o.fresh && S.sel.length > 1 && withGroups([o.id]).length < S.sel.length) { setSel([o.id]); renderInspector(); }
        break;
      case 'handle': if (o.moved) { renderAll(); save(); return; } break;
      case 'marquee': S.draft = null; renderInspector(); break;
      case 'shape': S.draft = null; finishShape(o); return;
      case 'pen': S.draft = null; finishPen(o.pts); return;
      case 'measure': S.draft = null; finishMeasure(o); break;
      case 'bg': saveBg(); renderInspector(); break;
    }
    S.draft = null;
    renderCanvas();
  }
  wrap.addEventListener('pointerup', endPointer);
  wrap.addEventListener('pointercancel', function (e) { if (op && op.mode !== 'pan') cancelOp(); endPointer(e); renderCanvas(); });

  function finishShape(o) {
    var a = o.a, b = o.b, w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y), tiny = Math.max(w, h) * S.zoom < 6;
    if (o.kind === 'rect') {
      var type = S.lastBoxType || 'long', d = P.DEFAULTS[type], box;
      if (tiny) box = { x: snapV(a.x - d.w / 2), y: snapV(a.y - d.h / 2), w: d.w, h: d.h };
      else box = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.max(6, w), h: Math.max(6, h) };
      var obj = { type: type, x: box.x, y: box.y, w: box.w, h: box.h };
      if (type === 'long') obj.seats = tiny ? d.seats : seatsForLong(box.w, box.h);
      if (type === 'decor') obj.label = '';
      addNew([obj]);
    } else {
      var c;
      if (tiny) c = { cx: a.x, cy: a.y, r: P.DEFAULTS.round.r };
      else { updateShapeDraftFrom(o); c = S.draft; S.draft = null; }
      var r = Math.max(8, c.r);
      addNew([{ type: 'round', x: c.cx, y: c.cy, r: r, seats: tiny ? P.DEFAULTS.round.seats : seatsForRound(r) }]);
    }
  }
  function updateShapeDraftFrom(o) { var keep = op; op = o; updateShapeDraft(); op = keep; }

  /* ---------- Pen: sketch → clean shape ---------- */
  var lastSketch = null;
  function finishPen(raw) {
    var rec = LT.recognize(raw), o, what;
    var type = S.lastBoxType && S.lastBoxType !== 'decor' ? S.lastBoxType : 'long';
    switch (rec.kind) {
      case 'circle': o = { type: 'round', x: rec.cx, y: rec.cy, r: Math.max(8, rec.r), seats: seatsForRound(rec.r) }; what = 'a round table'; break;
      case 'ellipse': o = { type: 'decor', shape: 'ellipse', x: rec.x, y: rec.y, w: rec.w, h: rec.h, label: '' }; what = 'an oval'; break;
      case 'rect':
        o = { type: type, x: rec.x, y: rec.y, w: Math.max(6, rec.w), h: Math.max(6, rec.h) };
        if (rec.rotation) o.rotation = rec.rotation;
        if (type === 'long') o.seats = seatsForLong(rec.w, rec.h);
        what = 'a ' + TYPE_NAMES[type].toLowerCase();
        break;
      case 'line': case 'polyline': o = { type: 'wall', points: rec.points.map(function (p) { return [round1(p[0]), round1(p[1])]; }) }; what = 'a wall'; break;
      case 'polygon': o = { type: 'wall', points: rec.points, closed: true }; what = 'a closed outline'; break;
      default: o = null;
    }
    var sketchPts = LT.simplify(raw, 1.2).map(function (p) { return [round1(p[0]), round1(p[1])]; });
    if (!o) {
      if (sketchPts.length < 2) { renderCanvas(); return; }
      addNew([{ type: 'sketch', points: sketchPts }], 'Kept as a sketch', true);
      hideChip();
      return;
    }
    addNew([o], 'Recognised ' + what, true);
    lastSketch = { id: o.id, points: sketchPts };
    showChip('Recognised as ' + what);
  }
  function showChip(text) {
    $('sketchChipText').textContent = text;
    $('sketchChip').hidden = false;
    clearTimeout(showChip.t);
    showChip.t = setTimeout(hideChip, 7000);
  }
  function hideChip() { $('sketchChip').hidden = true; lastSketch = null; }
  $('keepSketch').addEventListener('click', function () {
    if (!lastSketch) return hideChip();
    var ls = lastSketch, o = getObj(ls.id);
    if (o) change(function () {
      S.layout.objects = S.layout.objects.filter(function (p) { return p !== o; });
      var s = identify({ type: 'sketch', points: ls.points });
      S.layout.objects.push(s);
      setSel([s.id]);
    });
    setStatus('Kept as a sketch');
    hideChip();
  });

  /* ---------- Real-world scale ---------- */
  var measured = 0;
  function finishMeasure(o) {
    measured = d2(o.a, o.b);
    setTool('select');
    if (measured * S.zoom < 10) { setStatus('Drag a longer line along a wall to set the scale.'); return; }
    $('scaleText').textContent = 'The line you drew is ' + Math.round(measured) + ' px long. How long is it in real life?';
    $('scaleValue').value = '';
    $('scaleDialog').showModal();
    $('scaleValue').focus();
  }
  $('scaleConfirm').addEventListener('click', function () {
    var v = parseFloat($('scaleValue').value), unit = $('scaleUnit').value;
    if (!(v > 0)) { $('scaleValue').focus(); return; }
    var metres = unit === 'ft' ? v * 0.3048 : v;
    change(function () { S.layout.scale = { pxPerM: round1(measured / metres * 100) / 100, unit: unit }; });
    $('scaleDialog').close();
    setStatus('Scale set: ' + v + ' ' + unit + ' = ' + Math.round(measured) + ' px. Sizes now show in ' + (unit === 'ft' ? 'feet' : 'metres') + '.');
  });
  $('scaleCancel').addEventListener('click', function () { $('scaleDialog').close(); });

  /* ---------- Pan & zoom ---------- */
  function setZoom(z, keepCentre) {
    var c = keepCentre ? viewCentre() : null;
    S.zoom = clamp(Math.round(z * 100) / 100, .2, 5);
    renderCanvas();
    if (c) {
      wrap.scrollLeft = c.x * S.zoom + stage.offsetLeft - wrap.clientWidth / 2;
      wrap.scrollTop = c.y * S.zoom + stage.offsetTop - wrap.clientHeight / 2;
    }
  }
  // Zoom keeping the plan point under the given screen point where it is.
  function zoomAt(z, clientX, clientY, anchor) {
    var r0 = stage.getBoundingClientRect();
    anchor = anchor || { x: (clientX - r0.left) / S.zoom, y: (clientY - r0.top) / S.zoom };
    S.zoom = clamp(Math.round(z * 100) / 100, .2, 5);
    renderCanvas();
    var r = stage.getBoundingClientRect();
    wrap.scrollLeft += r.left + anchor.x * S.zoom - clientX;
    wrap.scrollTop += r.top + anchor.y * S.zoom - clientY;
  }
  function viewCentre() {
    var z = S.zoom, L = S.layout;
    var cx = (wrap.scrollLeft + wrap.clientWidth / 2 - stage.offsetLeft) / z;
    var cy = (wrap.scrollTop + wrap.clientHeight / 2 - stage.offsetTop) / z;
    return { x: clamp(cx, 30, L.canvas.width - 30), y: clamp(cy, 30, L.canvas.height - 30) };
  }
  function fitZoom() {
    var L = S.layout;
    var pad = 2 * (parseFloat(getComputedStyle(wrap).paddingLeft) || 24);
    if (!wrap.clientWidth) { S.fitted = false; return; } // layout tab hidden: fit when it is first shown
    var z = Math.min((wrap.clientWidth - pad) / L.canvas.width, (wrap.clientHeight - pad) / L.canvas.height);
    setZoom(isFinite(z) && z > 0 ? z : 1);
    S.fitted = true;
  }
  function startPinch() {
    if (op) cancelOp();
    var v = Object.keys(ptrs).map(function (k) { return ptrs[k]; }), mid = { x: (v[0].x + v[1].x) / 2, y: (v[0].y + v[1].y) / 2 };
    var r = stage.getBoundingClientRect();
    pinch = { d0: Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y) || 1, z0: S.zoom, anchor: { x: (mid.x - r.left) / S.zoom, y: (mid.y - r.top) / S.zoom } };
    renderCanvas();
  }
  function updatePinch() {
    var v = Object.keys(ptrs).map(function (k) { return ptrs[k]; });
    if (v.length < 2) return;
    var d = Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y), mid = { x: (v[0].x + v[1].x) / 2, y: (v[0].y + v[1].y) / 2 };
    zoomAt(pinch.z0 * d / pinch.d0, mid.x, mid.y, pinch.anchor);
  }
  $('zoomInBtn').addEventListener('click', function () { setZoom(S.zoom * 1.25, true); });
  $('zoomOutBtn').addEventListener('click', function () { setZoom(S.zoom / 1.25, true); });
  $('zoomFitBtn').addEventListener('click', fitZoom);
  wrap.addEventListener('wheel', function (e) {
    if (!(e.ctrlKey || e.metaKey || S.tool === 'hand')) return;
    e.preventDefault();
    zoomAt(S.zoom * Math.pow(1.0015, -e.deltaY * (e.deltaMode === 1 ? 30 : 1)), e.clientX, e.clientY);
  }, { passive: false });

  $('snapToggle').addEventListener('change', function (e) { S.snap = e.target.checked; renderCanvas(); });
  $('gridSize').addEventListener('change', function (e) { S.grid = +e.target.value || 10; renderCanvas(); });
  $('undoBtn').addEventListener('click', undo);
  $('redoBtn').addEventListener('click', redo);

  /* ---------- Keyboard ---------- */
  function layoutActive() { return !$('app').hidden && !$('panel-layout').hidden && !document.querySelector('dialog[open]'); }
  function typingIn(t) { return t && (t.tagName === 'INPUT' && !/^(checkbox|radio|button|range|color)$/.test(t.type) || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable); }
  document.addEventListener('keydown', function (e) {
    if (!layoutActive() || typingIn(e.target)) return;
    var k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (e.key === ' ' && !spaceDown) { spaceDown = true; stage.classList.add('is-space'); e.preventDefault(); return; }
    if (mod) {
      if (k === 'd') { e.preventDefault(); duplicateSelected(); }
      else if (k === 'c') { if (S.sel.length) { e.preventDefault(); copySelected(); } }
      else if (k === 'v') { if (clipboard) { e.preventDefault(); paste(); } }
      else if (k === 'a') { e.preventDefault(); setSel(S.layout.objects.map(function (o) { return o.id; })); renderCanvas(); renderInspector(); }
      else if (k === 'g') { e.preventDefault(); if (e.shiftKey) ungroup(); else group(); }
      return;
    }
    if (e.altKey) return;
    if (KEYTOOLS[k] && !e.shiftKey) { e.preventDefault(); setTool(KEYTOOLS[k]); return; }
    var step = e.shiftKey ? 10 : (S.snap ? S.grid : 1);
    var mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    var list = selObjs().filter(function (o) { return !o.locked; });
    if (mv && list.length) {
      e.preventDefault();
      change(function () { list.forEach(function (o) { translate(o, clone(o), mv[0], mv[1]); }); }, 'keepInspector');
      if (list.length === 1) syncInspectorNumbers(list[0]);
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel.length) {
      e.preventDefault(); deleteSelected();
    } else if (e.key === 'Enter' && S.pathDraft) {
      e.preventDefault(); finishPath(false);
    } else if (e.key === 'Escape') {
      if (S.pathDraft) finishPath(false);
      else if (op) { cancelOp(); renderCanvas(); }
      else if (S.bgAdjust) { S.bgAdjust = false; renderCanvas(); renderInspector(); }
      else if (S.tool !== 'select') setTool('select');
      else if (S.sel.length) select(null);
      closeMenu();
    }
  });
  document.addEventListener('keyup', function (e) { if (e.key === ' ') { spaceDown = false; stage.classList.remove('is-space'); } });
  // Global undo / redo (leave text fields their own native undo)
  document.addEventListener('keydown', function (e) {
    if (!(e.ctrlKey || e.metaKey)) return;
    var t = e.target, typing = t && (t.tagName === 'INPUT' && !/^(checkbox|radio|button)$/.test(t.type) || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
    if (typing || $('app').hidden) return;
    var k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); redo(); }
  });

  /* ---------- Context menu (right-click / long-press) ---------- */
  var menu = $('ctxMenu');
  function openMenu(x, y) {
    var list = selObjs(), any = list.length > 0, locked = any && list.every(function (o) { return o.locked; });
    var items = [];
    if (any) {
      items.push(['duplicate', 'Duplicate', 'Ctrl+D'], ['copy', 'Copy', 'Ctrl+C']);
      if (clipboard) items.push(['paste', 'Paste', 'Ctrl+V']);
      if (list.length === 1) items.push(['array', 'Make copies (array)…', '']);
      items.push(['front', 'Bring to front', ''], ['back', 'Send to back', '']);
      items.push([locked ? 'unlock' : 'lock', locked ? 'Unlock position' : 'Lock position', '']);
      if (list.length > 1) items.push(['group', 'Group', 'Ctrl+G']);
      if (list.some(function (o) { return o.group; })) items.push(['ungroup', 'Ungroup', 'Ctrl+Shift+G']);
      items.push(['mirror', 'Mirror to the other side', ''], ['delete', 'Delete', 'Del']);
    } else {
      if (clipboard) items.push(['paste', 'Paste', 'Ctrl+V']);
      items.push(['selectall', 'Select all', 'Ctrl+A'], ['templates', 'Start from a template…', '']);
    }
    menu.textContent = '';
    items.forEach(function (it) {
      var b = el('button', 'ctx-item' + (it[0] === 'delete' ? ' danger' : ''));
      b.type = 'button';
      b.setAttribute('role', 'menuitem');
      b.setAttribute('data-act', it[0]);
      b.append(el('span', null, it[1]), el('kbd', null, it[2]));
      menu.appendChild(b);
    });
    menu.hidden = false;
    var w = menu.offsetWidth, h = menu.offsetHeight;
    menu.style.left = Math.min(x, innerWidth - w - 8) + 'px';
    menu.style.top = Math.min(y, innerHeight - h - 8) + 'px';
    var first = menu.querySelector('button');
    if (first) first.focus();
  }
  function closeMenu() { menu.hidden = true; }
  wrap.addEventListener('contextmenu', function (e) {
    e.preventDefault();
    if (S.pathDraft) { finishPath(false); return; }
    var g = e.target.closest('#planLayer [data-id]');
    if (g && !isSel(g.getAttribute('data-id'))) { setSel([g.getAttribute('data-id')]); renderCanvas(); renderInspector(); }
    openMenu(e.clientX, e.clientY);
  });
  document.addEventListener('pointerdown', function (e) { if (!menu.hidden && !menu.contains(e.target)) closeMenu(); });
  menu.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { closeMenu(); wrap.focus(); }
    var items = [].slice.call(menu.querySelectorAll('button')), i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
  });
  menu.addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]');
    if (!b) return;
    closeMenu();
    runAction(b.getAttribute('data-act'));
  });

  /* ---------- Actions shared by the panel and the menu ---------- */
  function runAction(act) {
    var list = selObjs();
    switch (act) {
      case 'duplicate': duplicateSelected(); break;
      case 'copy': copySelected(); break;
      case 'paste': paste(); break;
      case 'delete': deleteSelected(); break;
      case 'array': openArray(); break;
      case 'mirror': mirror(list.length ? list : null); break;
      case 'group': group(); break;
      case 'ungroup': ungroup(); break;
      case 'selectall': setSel(S.layout.objects.map(function (o) { return o.id; })); renderCanvas(); renderInspector(); break;
      case 'templates': openTemplates(); break;
      case 'lock': case 'unlock':
        change(function () { list.forEach(function (o) { if (act === 'lock') o.locked = true; else delete o.locked; }); });
        setStatus(act === 'lock' ? 'Locked: these objects cannot be dragged by accident' : 'Unlocked');
        break;
      case 'front': case 'back':
        change(function () {
          var rest = S.layout.objects.filter(function (o) { return list.indexOf(o) < 0; });
          S.layout.objects = act === 'front' ? rest.concat(list) : list.concat(rest);
        });
        break;
      case 'align-left': case 'align-center': case 'align-right': case 'align-top': case 'align-middle': case 'align-bottom':
        applyMoves(LT.align(boxesOf(list), act.slice(6)), 'Aligned ' + list.length + ' objects'); break;
      case 'dist-h': case 'dist-v':
        applyMoves(LT.distribute(boxesOf(list), act.slice(5)), 'Spaced ' + list.length + ' objects evenly'); break;
      case 'bg-adjust': S.bgAdjust = !S.bgAdjust; if (S.bgAdjust) S.tool = 'select'; renderCanvas(); renderInspector(); break;
      case 'bg-fit': fitBg(); break;
      case 'bg-remove': S.bg = null; S.bgAdjust = false; saveBg(); renderCanvas(); renderInspector(); setStatus('Floor plan removed'); break;
      case 'bg-upload': $('bgFile').click(); break;
      case 'scale-set': setTool('measure'); setStatus(HINTS.measure); break;
      case 'scale-clear': change(function () { delete S.layout.scale; }); setStatus('Scale removed: sizes show in pixels again'); break;
    }
  }
  function boxesOf(list) {
    // groups move as one block
    var blocks = {}, out = [];
    list.forEach(function (o) {
      var key = o.group || o.id;
      (blocks[key] = blocks[key] || []).push(o);
    });
    Object.keys(blocks).forEach(function (k) { var b = unionBox(blocks[k]); out.push({ id: k, x: b.x, y: b.y, w: b.w, h: b.h, objs: blocks[k] }); });
    return out;
  }
  function applyMoves(moves, msg) {
    var list = selObjs();
    if (list.length < 2) return;
    change(function () {
      list.forEach(function (o) {
        var m = moves[o.group || o.id];
        if (m && !o.locked) translate(o, clone(o), m.dx, m.dy);
      });
    });
    setStatus(msg);
  }
  function group() {
    var list = selObjs();
    if (list.length < 2) { setStatus('Select two or more objects to group them.'); return; }
    var gid = 'g' + Date.now().toString(36);
    change(function () { list.forEach(function (o) { o.group = gid; }); });
    setStatus('Grouped ' + list.length + ' objects: they now move together');
  }
  function ungroup() {
    var list = selObjs().filter(function (o) { return o.group; });
    if (!list.length) return;
    change(function () { list.forEach(function (o) { delete o.group; }); });
    setStatus('Ungrouped');
  }

  /* ---------- Mirror: copy one side of the room to the other ---------- */
  function mirror(list) {
    var W = S.layout.canvas.width;
    if (!list) list = S.layout.objects.filter(function (o) { var b = P.bbox(o); return b.x + b.w <= W / 2 + 1; });
    if (!list.length) { setStatus('Nothing on the left half to mirror. Select the objects to copy, or place some on the left first.'); return; }
    var ids = [];
    change(function () {
      list.forEach(function (o) {
        var c = clone(o);
        delete c.group;
        if (P.PATH[c.type]) c.points = c.points.map(function (p) { return [round1(W - p[0]), p[1]]; });
        else if (c.type === 'round' || c.type === 'label') c.x = round1(W - c.x);
        else c.x = round1(W - c.x - c.w);
        if (c.rotation) c.rotation = (360 - c.rotation) % 360;
        reidentify(c);
        S.layout.objects.push(c);
        ids.push(c.id);
      });
      setSel(ids);
    });
    setStatus('Mirrored ' + ids.length + (ids.length === 1 ? ' object' : ' objects') + ' to the other side · Ctrl+Z to undo');
  }
  $('mirrorBtn').addEventListener('click', function () { mirror(S.sel.length ? selObjs() : null); });

  /* ---------- Array: many copies in a row, column, grid, zigzag or arc ---------- */
  function openArray() {
    var o = selObjs()[0];
    if (!o) { setStatus('Select a table first, then make copies of it.'); return; }
    var b = P.bbox(o);
    $('arrDx').value = Math.round(b.w + 20);
    $('arrDy').value = Math.round(b.h + 20);
    $('arrayDialog').showModal();
    syncArrayFields();
  }
  function syncArrayFields() {
    var pat = $('arrPattern').value;
    $('arrDxRow').hidden = pat === 'column' || pat === 'arc';
    $('arrDyRow').hidden = pat === 'row' || pat === 'arc';
    $('arrColsRow').hidden = pat !== 'grid';
    $('arrArcRow').hidden = pat !== 'arc';
    var sc = S.layout.scale;
    $('arrUnitNote').textContent = sc ? 'Spacing is in plan units (1 m ≈ ' + Math.round(sc.pxPerM) + ').' : '';
  }
  $('arrPattern').addEventListener('change', syncArrayFields);
  $('arrayCancel').addEventListener('click', function () { $('arrayDialog').close(); });
  $('arrayConfirm').addEventListener('click', function () {
    var o = selObjs()[0];
    if (!o) return;
    var count = Math.max(2, Math.min(80, Math.round(+$('arrCount').value || 2)));
    var offs = LT.arrayOffsets($('arrPattern').value, { count: count, dx: +$('arrDx').value, dy: +$('arrDy').value, cols: +$('arrCols').value, radius: +$('arrRadius').value, angle: +$('arrAngle').value });
    var ids = [o.id];
    change(function () {
      offs.slice(1).forEach(function (off) {
        var c = clone(o);
        delete c.group;
        translate(c, o, off.x, off.y);
        reidentify(c);
        S.layout.objects.push(c);
        ids.push(c.id);
      });
      setSel(ids);
    });
    $('arrayDialog').close();
    growCanvasToFit();
    setStatus('Made ' + (count - 1) + ' copies · Ctrl+Z to undo');
  });
  // Make the canvas bigger if objects now stick out of it.
  function growCanvasToFit() {
    var L = S.layout, u = unionBox(L.objects.length ? L.objects : [{ type: 'label', x: 0, y: 0, label: '' }]);
    var W = Math.max(L.canvas.width, Math.ceil(u.x + u.w + 16)), H = Math.max(L.canvas.height, Math.ceil(u.y + u.h + 16));
    if (W !== L.canvas.width || H !== L.canvas.height) { L.canvas.width = W; L.canvas.height = H; renderCanvas(); save(); }
  }

  /* ---------- Templates ---------- */
  function openTemplates() {
    var n = seatables().filter(function (o) { return isNum(o.label); }).length;
    $('tplTables').value = n || 10;
    var seats = {}, best = 10, bestN = 0;
    seatables().forEach(function (o) { seats[o.seats] = (seats[o.seats] || 0) + 1; if (seats[o.seats] > bestN) { bestN = seats[o.seats]; best = o.seats; } });
    $('tplSeats').value = best;
    $('templatesDialog').showModal();
  }
  $('templatesBtn').addEventListener('click', openTemplates);
  $('tplCancel').addEventListener('click', function () { $('templatesDialog').close(); });
  $('tplApply').addEventListener('click', function () {
    var kind = ($('templatesDialog').querySelector('input[name="tpl"]:checked') || {}).value || 'zigzag';
    var t = LT.template(kind, { tables: +$('tplTables').value, seats: +$('tplSeats').value, width: S.layout.canvas.width });
    if (!t) return;
    change(function () {
      var keepScale = S.layout.scale;
      S.layout = P.normalizeLayout(t);
      if (keepScale) S.layout.scale = keepScale;
      setSel([]);
    });
    $('templatesDialog').close();
    requestAnimationFrame(fitZoom);
    setStatus('Started from the "' + LT.TEMPLATES.filter(function (x) { return x.id === kind; })[0].name + '" template · tables are numbered 1, 2, 3… so guests keep their tables · Ctrl+Z to undo');
  });

  /* ---------- Floor plan background (trace over the real venue) ---------- */
  var BG_KEY = 'findYourSeat.background';
  S.bg = (function () { try { return JSON.parse(localStorage.getItem(BG_KEY) || 'null'); } catch (e) { return null; } })();
  function saveBg() {
    try { if (S.bg) localStorage.setItem(BG_KEY, JSON.stringify(S.bg)); else localStorage.removeItem(BG_KEY); }
    catch (e) { setStatus('The floor plan image is too large to keep in this browser. It stays until you reload; try a smaller image.'); }
  }
  function renderBg() {
    var b = S.bg;
    if (!b || b.hidden) { bgImg.hidden = true; return; }
    if (bgImg.getAttribute('src') !== b.src) bgImg.src = b.src;
    var z = S.zoom;
    bgImg.style.left = b.x * z + 'px';
    bgImg.style.top = b.y * z + 'px';
    bgImg.style.width = b.w * z + 'px';
    bgImg.style.height = b.h * z + 'px';
    bgImg.style.transform = b.rotation ? 'rotate(' + b.rotation + 'deg)' : '';
    bgImg.style.opacity = b.opacity;
    bgImg.hidden = false;
    stage.classList.toggle('is-bg-adjust', !!S.bgAdjust);
  }
  function fitBg() {
    var b = S.bg;
    if (!b) return;
    var L = S.layout.canvas, k = Math.min(L.width / b.nw, L.height / b.nh);
    b.w = round1(b.nw * k); b.h = round1(b.nh * k); b.x = round1((L.width - b.w) / 2); b.y = round1((L.height - b.h) / 2); b.rotation = 0;
    saveBg(); renderCanvas(); renderInspector();
  }
  function shrinkToDataUrl(source, w, h) {
    var k = Math.min(1, 2000 / Math.max(w, h)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(source, 0, 0, c.width, c.height);
    return { src: c.toDataURL('image/jpeg', 0.82), nw: c.width, nh: c.height };
  }
  function imageToBg(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(shrinkToDataUrl(img, img.naturalWidth, img.naturalHeight)); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('That image could not be read.')); };
      img.src = url;
    });
  }
  // pdf.js from the CDN, pinned and integrity-checked (the worker too, via fetch + blob URL).
  var PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/';
  var pdfjsPromise = null;
  function loadPdfJs() {
    if (pdfjsPromise) return pdfjsPromise;
    pdfjsPromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = PDFJS + 'pdf.min.js';
      s.integrity = 'sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e';
      s.crossOrigin = 'anonymous';
      s.onload = function () { resolve(window.pdfjsLib); };
      s.onerror = function () { reject(new Error('Could not load the PDF reader. Check your connection, or upload a photo or PNG instead.')); };
      document.head.appendChild(s);
    }).then(function (lib) {
      return fetch(PDFJS + 'pdf.worker.min.js', { integrity: 'sha384-SnzOobpRMLXZ52iJvZm/C0fYw0OQemTXzTjIsdsfMcrCtCEe9qgzxTd3RSklO5x2' })
        .then(function (r) { return r.blob(); })
        .then(function (b) { lib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(b); return lib; });
    });
    pdfjsPromise.catch(function () { pdfjsPromise = null; });
    return pdfjsPromise;
  }
  function pdfToBg(file) {
    return Promise.all([loadPdfJs(), file.arrayBuffer()]).then(function (r) {
      return r[0].getDocument({ data: r[1] }).promise;
    }).then(function (doc) { return doc.getPage(1); }).then(function (page) {
      var v1 = page.getViewport({ scale: 1 }), k = Math.min(4, 2000 / Math.max(v1.width, v1.height)), vp = page.getViewport({ scale: k });
      var c = document.createElement('canvas');
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      var ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      return page.render({ canvasContext: ctx, viewport: vp }).promise.then(function () { return shrinkToDataUrl(c, c.width, c.height); });
    });
  }
  $('bgFile').addEventListener('change', function (e) {
    var f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    setStatus('Reading ' + f.name + '…');
    var isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
    (isPdf ? pdfToBg(f) : imageToBg(f)).then(function (img) {
      S.bg = { src: img.src, nw: img.nw, nh: img.nh, x: 0, y: 0, w: 0, h: 0, rotation: 0, opacity: 0.5, hidden: false, locked: false };
      fitBg();
      S.bgAdjust = true;
      S.tool = 'select';
      setSel([]);
      renderCanvas();
      renderInspector();
      setStatus('Floor plan added as a faded background. Drag it into place, then lock it and draw on top. Only you see it; guests never do.');
    }, function (err) { banner('Could not use that file: ' + err.message, true); setStatus('Floor plan not added'); });
  });

  /* ---------- Guests: drag names onto tables ---------- */
  var gdrag = null;
  function unassigned() {
    return S.guests.map(function (g, i) { return { g: g, i: i }; }).filter(function (x) { return x.g.name && !P.findObject(S.layout, x.g.table); });
  }
  function guestChip(g, i, removable) {
    var c = el('span', 'g-chip');
    c.setAttribute('data-gi', i);
    c.title = 'Drag onto a table';
    c.appendChild(el('span', 'g-chip-name', g.name || '(no name)'));
    if (removable) {
      var x = el('button', 'g-chip-x');
      x.type = 'button';
      x.setAttribute('aria-label', 'Remove ' + (g.name || 'guest') + ' from this table');
      x.setAttribute('data-unassign', i);
      x.textContent = '×';
      c.appendChild(x);
    }
    return c;
  }
  ins.addEventListener('pointerdown', function (e) {
    var chip = e.target.closest('[data-gi]');
    if (!chip || e.target.closest('button') || e.button) return;
    gdrag = { i: +chip.getAttribute('data-gi'), x0: e.clientX, y0: e.clientY, ghost: null, chip: chip };
    e.preventDefault();
  });
  document.addEventListener('pointermove', function (e) {
    if (!gdrag) return;
    if (!gdrag.ghost) {
      if (Math.hypot(e.clientX - gdrag.x0, e.clientY - gdrag.y0) < 5) return;
      gdrag.ghost = el('div', 'drag-ghost', S.guests[gdrag.i].name);
      document.body.appendChild(gdrag.ghost);
      gdrag.chip.classList.add('is-dragging');
    }
    gdrag.ghost.style.left = e.clientX + 'px';
    gdrag.ghost.style.top = e.clientY + 'px';
    var under = document.elementFromPoint(e.clientX, e.clientY), t = under && under.closest && under.closest('#planLayer [data-table]');
    var id = t ? t.getAttribute('data-table') : null;
    if (id !== S.dropId) {
      S.dropId = id;
      planLayer.querySelectorAll('.ed-drop').forEach(function (n) { n.classList.remove('ed-drop'); });
      if (t) t.classList.add('ed-drop');
    }
  });
  function endGuestDrag() {
    if (!gdrag) return;
    var d = gdrag, id = S.dropId;
    gdrag = null;
    S.dropId = null;
    if (d.ghost) d.ghost.remove();
    d.chip.classList.remove('is-dragging');
    planLayer.querySelectorAll('.ed-drop').forEach(function (n) { n.classList.remove('ed-drop'); });
    if (!d.ghost || !id) return;
    var g = S.guests[d.i], o = getObj(id);
    if (!g || !o) return;
    change(function () { g.table = o.id; });
    var n = guestCounts()[o.id] || 0;
    setStatus(g.name + ' → ' + P.displayLabel(o) + ' (' + n + '/' + o.seats + ')' + (o.seats && n > o.seats ? ' · over capacity!' : ''));
  }
  document.addEventListener('pointerup', endGuestDrag);
  document.addEventListener('pointercancel', endGuestDrag);

  /* ---------- Properties panel ---------- */

  function field(label, key, value, opts) {
    opts = opts || {};
    var wrapEl = el('label', 'ins-field' + (opts.full ? ' full' : ''));
    wrapEl.appendChild(document.createTextNode(label));
    var inp = el('input', 'ins-input');
    inp.type = opts.type || 'number';
    if (inp.type === 'number') { inp.step = opts.step || '1'; if (opts.min != null) inp.min = opts.min; if (opts.max != null) inp.max = opts.max; inp.inputMode = 'decimal'; }
    inp.value = value;
    inp.setAttribute('data-key', key);
    wrapEl.appendChild(inp);
    return wrapEl;
  }
  function check(label, key, on, full) {
    var l = el('label', 'ins-check' + (full === false ? '' : ' full'));
    var c = el('input');
    c.type = 'checkbox';
    c.checked = !!on;
    c.setAttribute('data-key', key);
    l.append(c, el('span', null, label));
    return l;
  }
  function selectField(label, key, value, options, full) {
    var l = el('label', 'ins-field' + (full === false ? '' : ' full'));
    l.appendChild(document.createTextNode(label));
    var s = el('select', 'select');
    s.setAttribute('data-key', key);
    options.forEach(function (o) { var op2 = el('option', null, o[1]); op2.value = o[0]; s.appendChild(op2); });
    s.value = value;
    l.appendChild(s);
    return l;
  }
  function actBtn(text, act, cls, title) {
    var b = el('button', 'btn btn-ghost btn-sm' + (cls ? ' ' + cls : ''), text);
    b.type = 'button';
    b.setAttribute('data-act', act);
    if (title) b.title = title;
    return b;
  }
  function iconBtn(act, label, path) {
    var b = el('button', 'tb-icon');
    b.type = 'button';
    b.setAttribute('data-act', act);
    b.setAttribute('aria-label', label);
    b.title = label;
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"/></svg>';
    return b;
  }
  function section(title) { var s = el('div', 'ins-section'); s.appendChild(el('h3', null, title)); return s; }

  function typeOptions(o) {
    if (P.PATH[o.type]) return PATHTYPES.map(function (t) { return [t, TYPE_NAMES[t]]; });
    if (o.type === 'label') return [['label', TYPE_NAMES.label]];
    return ['round'].concat(BOXTYPES).map(function (t) { return [t, TYPE_NAMES[t]]; });
  }

  function renderInspector() {
    ins.textContent = '';
    var list = selObjs(), counts = guestCounts();
    if (list.length > 1) renderMulti(list);
    else if (list.length === 1) renderSingle(list[0], counts);
    else renderVenue();
    if (!list.length || (list.length === 1 && P.isSeatable(list[0]))) renderUnassigned();
    renderObjectList(counts);
  }

  function renderSingle(o, counts) {
    ins.appendChild(el('h2', 'ins-title', P.PATH[o.type] ? TYPE_NAMES[o.type] : P.displayLabel(o)));
    ins.appendChild(el('p', 'ins-sub', TYPE_NAMES[o.type] + (sizeText(o) ? ' · ' + sizeText(o) : '') + (o.locked ? ' · locked' : '') + (o.group ? ' · in a group' : '')));
    var grid = el('div', 'ins-grid');
    grid.appendChild(selectField('Type', 'type', o.type, typeOptions(o)));
    if (!P.PATH[o.type]) grid.appendChild(field(o.type === 'label' ? 'Text' : 'Label / number', 'label', o.label, { type: 'text', full: true }));
    if (P.SEATABLE[o.type]) {
      grid.appendChild(field('Seats', 'seats', o.seats, { min: 0 }));
      grid.appendChild(check('Guests can sit here', 'assignable', o.assignable !== false, false));
      grid.appendChild(field('ID (used in guests.json)', 'id', o.id, { type: 'text', full: true }));
    }
    if (!P.PATH[o.type]) {
      grid.appendChild(field(o.type === 'round' || o.type === 'label' ? 'Centre X' : 'X', 'x', round1(o.x)));
      grid.appendChild(field(o.type === 'round' || o.type === 'label' ? 'Centre Y' : 'Y', 'y', round1(o.y)));
    } else {
      var pb = P.pointsBox(o.points);
      grid.appendChild(field('X', 'px', round1(pb.x)));
      grid.appendChild(field('Y', 'py', round1(pb.y)));
    }
    if (o.type === 'round') grid.appendChild(field('Radius', 'r', o.r, { min: 8 }));
    if (o.w != null) { grid.appendChild(field('Width', 'w', o.w, { min: 6 })); grid.appendChild(field('Height', 'h', o.h, { min: 6 })); }
    if (o.type !== 'round' && !P.PATH[o.type]) grid.appendChild(field('Rotation °', 'rotation', o.rotation || 0, { step: '15' }));
    if (o.type === 'label') grid.appendChild(field('Text size', 'size', o.size || 8.5, { min: 5, step: '0.5' }));
    if (o.type === 'decor') grid.appendChild(selectField('Shape', 'shape', o.shape === 'ellipse' ? 'ellipse' : 'rect', [['rect', 'Rectangle'], ['ellipse', 'Oval']], false));
    if (o.type === 'aisle') grid.appendChild(check('Petals along the aisle', 'petals', o.petals !== false));
    if (o.type === 'wall') grid.appendChild(check('Closed shape (room outline)', 'closed', !!o.closed));
    var colorRow = el('div', 'ins-color full');
    colorRow.appendChild(check('Custom colour', 'colorOn', !!o.color, false));
    var ci = el('input', 'ins-colorpick');
    ci.type = 'color';
    ci.value = o.color || '#C9A96E';
    ci.disabled = !o.color;
    ci.setAttribute('data-key', 'color');
    ci.setAttribute('aria-label', 'Colour');
    colorRow.appendChild(ci);
    grid.appendChild(colorRow);
    grid.appendChild(check('Lock position', 'locked', !!o.locked));
    ins.appendChild(grid);

    if (P.isSeatable(o)) {
      var n = counts[o.id] || 0, over = o.seats && n > o.seats;
      var st = el('div', 'ins-stat' + (over ? ' is-over' : ''));
      st.appendChild(el('strong', null, n + ' of ' + o.seats + ' seats taken'));
      if (over) st.appendChild(el('div', 'danger', 'Over capacity by ' + (n - o.seats) + '.'));
      var here = S.guests.map(function (g, i) { return { g: g, i: i }; }).filter(function (x) { var f = P.findObject(S.layout, x.g.table); return f && f.id === o.id; });
      if (here.length) {
        var chips = el('div', 'g-chips');
        here.forEach(function (x) { chips.appendChild(guestChip(x.g, x.i, true)); });
        st.appendChild(chips);
        st.appendChild(el('p', 'ins-hint', 'Drag a name onto another table to move them.'));
      }
      ins.appendChild(st);
    } else if (P.SEATABLE[o.type]) {
      ins.appendChild(el('p', 'ins-hint ins-note', 'Guests cannot be seated here, so it is left out of the guest list and dropdowns.'));
    }
    var act = el('div', 'ins-actions');
    act.append(actBtn('Duplicate', 'duplicate'), actBtn('Copies…', 'array', '', 'Make copies in a row, column, grid, zigzag or arc'), actBtn('Delete', 'delete', 'danger'));
    ins.appendChild(act);
    var act2 = el('div', 'ins-actions');
    act2.append(actBtn('To front', 'front'), actBtn('To back', 'back'), actBtn('Mirror', 'mirror', '', 'Copy it to the other side of the room'));
    ins.appendChild(act2);
  }

  function renderMulti(list) {
    ins.appendChild(el('h2', 'ins-title', list.length + ' objects'));
    var tables = list.filter(P.isSeatable).length;
    ins.appendChild(el('p', 'ins-sub', (tables ? tables + ' tables · ' : '') + 'Shift-click to add or remove · drag to move them together'));
    var s1 = section('Align');
    var row = el('div', 'ins-iconrow');
    row.append(
      iconBtn('align-left', 'Align left', 'M4 3v18M8 7h10M8 12h6M8 17h12'),
      iconBtn('align-center', 'Align centres (vertical line)', 'M12 3v18M6 7h12M8 12h8M5 17h14'),
      iconBtn('align-right', 'Align right', 'M20 3v18M6 7h10M10 12h6M4 17h12'),
      iconBtn('align-top', 'Align top', 'M3 4h18M7 8v10M12 8v6M17 8v12'),
      iconBtn('align-middle', 'Align middles (horizontal line)', 'M3 12h18M7 6v12M12 8v8M17 5v14'),
      iconBtn('align-bottom', 'Align bottom', 'M3 20h18M7 6v10M12 10v6M17 4v12')
    );
    s1.appendChild(row);
    var row2 = el('div', 'ins-actions');
    row2.append(actBtn('Space evenly ↔', 'dist-h', '', 'Equal gaps from left to right (3 or more objects)'), actBtn('Space evenly ↕', 'dist-v', '', 'Equal gaps from top to bottom (3 or more objects)'));
    s1.appendChild(row2);
    ins.appendChild(s1);
    var s2 = section('Arrange');
    var grouped = list.some(function (o) { return o.group; }), locked = list.every(function (o) { return o.locked; });
    var r3 = el('div', 'ins-actions');
    r3.append(actBtn(grouped ? 'Ungroup' : 'Group', grouped ? 'ungroup' : 'group', '', 'Ctrl+G'), actBtn(locked ? 'Unlock' : 'Lock', locked ? 'unlock' : 'lock'));
    var r4 = el('div', 'ins-actions');
    r4.append(actBtn('Duplicate', 'duplicate'), actBtn('Mirror', 'mirror', '', 'Copy them to the other side of the room'), actBtn('Delete', 'delete', 'danger'));
    s2.append(r3, r4);
    ins.appendChild(s2);
  }

  function renderVenue() {
    ins.appendChild(el('h2', 'ins-title', 'Venue'));
    ins.appendChild(el('p', 'ins-sub', 'Pick a tool on the left and draw, or click an object to edit it.'));
    var g = el('div', 'ins-grid');
    g.appendChild(field('Canvas width', 'canvas.width', S.layout.canvas.width, { min: 120 }));
    g.appendChild(field('Canvas height', 'canvas.height', S.layout.canvas.height, { min: 120 }));
    ins.appendChild(g);

    var sc = section('Real-world size');
    var sca = S.layout.scale;
    sc.appendChild(el('p', 'ins-hint', sca ? '1 ' + (sca.unit === 'ft' ? 'ft' : 'm') + ' = ' + round1(sca.unit === 'ft' ? sca.pxPerM * 0.3048 : sca.pxPerM) + ' px on the plan. Sizes show in ' + (sca.unit === 'ft' ? 'feet.' : 'metres.') : 'Draw a line over a wall you know the length of, and sizes show in metres or feet.'));
    var sr = el('div', 'ins-actions');
    sr.appendChild(actBtn(sca ? 'Set again' : 'Set scale', 'scale-set'));
    if (sca) sr.appendChild(actBtn('Remove', 'scale-clear'));
    sc.appendChild(sr);
    ins.appendChild(sc);

    var bs = section('Floor plan to trace');
    if (!S.bg) {
      bs.appendChild(el('p', 'ins-hint', 'Upload a photo, PNG or PDF of the venue\'s floor plan (or a hand sketch). It shows faded behind your drawing, only here in the editor.'));
      var r0 = el('div', 'ins-actions');
      r0.appendChild(actBtn('Upload floor plan', 'bg-upload'));
      bs.appendChild(r0);
    } else {
      var bg = el('div', 'ins-grid');
      var op1 = el('label', 'ins-field full');
      op1.appendChild(document.createTextNode('Opacity'));
      var rng = el('input', 'ins-range');
      rng.type = 'range'; rng.min = '0.1'; rng.max = '1'; rng.step = '0.05'; rng.value = S.bg.opacity;
      rng.setAttribute('data-key', 'bg.opacity');
      op1.appendChild(rng);
      bg.appendChild(op1);
      bg.appendChild(field('Width', 'bg.w', round1(S.bg.w), { min: 20 }));
      bg.appendChild(field('Rotation °', 'bg.rotation', S.bg.rotation || 0, { step: '1' }));
      bg.appendChild(check('Show', 'bg.show', !S.bg.hidden, false));
      bg.appendChild(check('Lock', 'bg.locked', !!S.bg.locked, false));
      bs.appendChild(bg);
      var r1 = el('div', 'ins-actions');
      var adj = actBtn(S.bgAdjust ? 'Done moving' : 'Move it', 'bg-adjust');
      adj.setAttribute('aria-pressed', String(!!S.bgAdjust));
      r1.append(adj, actBtn('Fit', 'bg-fit'), actBtn('Remove', 'bg-remove', 'danger'));
      bs.appendChild(r1);
      bs.appendChild(el('p', 'ins-hint', 'Kept in this browser only; guests never see it.'));
    }
    ins.appendChild(bs);
    ins.appendChild(el('p', 'ins-hint ins-tip', 'Shortcuts: V select · R rectangle · O circle · L wall · A aisle · T text · P pen · H pan · Space+drag pans · Ctrl+D duplicate · Ctrl+G group · arrows nudge (Shift = 10).'));
  }

  function renderUnassigned() {
    var list = unassigned();
    var sec = section('Unassigned guests (' + list.length + ')');
    if (!list.length) sec.appendChild(el('p', 'ins-hint', S.guests.length ? 'Everyone has a table.' : 'Add guests in the Guests tab.'));
    else {
      var chips = el('div', 'g-chips');
      list.slice(0, 200).forEach(function (x) { chips.appendChild(guestChip(x.g, x.i, false)); });
      sec.appendChild(chips);
      sec.appendChild(el('p', 'ins-hint', 'Drag a name onto a table on the plan.'));
    }
    ins.appendChild(sec);
  }

  function renderObjectList(counts) {
    var sec = section('Objects (' + S.layout.objects.length + ')');
    var list = el('ul', 'obj-list');
    S.layout.objects.forEach(function (ob) {
      var li = el('li'), b = el('button');
      b.type = 'button';
      if (isSel(ob.id)) b.setAttribute('aria-current', 'true');
      b.appendChild(el('span', null, P.PATH[ob.type] ? TYPE_NAMES[ob.type] + ' (' + ob.id + ')' : P.displayLabel(ob) || TYPE_NAMES[ob.type]));
      var meta = TYPE_NAMES[ob.type], over = false;
      if (P.isSeatable(ob)) { var c = counts[ob.id] || 0; meta = c + '/' + ob.seats; over = ob.seats && c > ob.seats; }
      if (ob.locked) meta += ' 🔒';
      b.appendChild(el('span', 'meta' + (over ? ' is-over' : ''), meta));
      b.addEventListener('click', function (e) {
        if (e.shiftKey || e.ctrlKey || e.metaKey) setSel(isSel(ob.id) ? S.sel.filter(function (x) { return x !== ob.id; }) : S.sel.concat([ob.id]));
        else setSel([ob.id]);
        renderCanvas(); renderInspector();
        wrap.focus({ preventScroll: true });
      });
      li.appendChild(b);
      list.appendChild(li);
    });
    sec.appendChild(list);
    ins.appendChild(sec);
  }

  ins.addEventListener('click', function (e) {
    var un = e.target.closest('[data-unassign]');
    if (un) {
      var gi = +un.getAttribute('data-unassign'), g = S.guests[gi];
      change(function () { g.table = ''; });
      setStatus((g.name || 'Guest') + ' no longer has a table · Ctrl+Z to undo');
      return;
    }
    var b = e.target.closest('[data-act]');
    if (b) runAction(b.getAttribute('data-act'));
  });

  // Convert an object to another type, keeping its place and its guests where possible.
  function convert(o, type) {
    if (o.type === type) return;
    var wasTable = P.SEATABLE[o.type], isTable = P.SEATABLE[type], c = P.center(o);
    if (P.PATH[o.type]) { o.type = type; if (type !== 'wall') delete o.closed; if (type !== 'aisle') delete o.petals; return; }
    if (o.type === 'round' && type !== 'round') { var s = o.r * 2; o.w = s; o.h = s; o.x = c.x - s / 2; o.y = c.y - s / 2; delete o.r; }
    else if (type === 'round') { o.r = Math.max(8, round1(Math.min(o.w, o.h) / 2)); o.x = round1(c.x); o.y = round1(c.y); delete o.w; delete o.h; delete o.rotation; }
    var old = o.type;
    o.type = type;
    if (type !== 'decor') delete o.shape;
    if (isTable && !wasTable) {
      var nid = type === 'rect' ? nextVip() : nextNumber();
      o.label = nid;
      renameId(o, nid);
      o.seats = type === 'round' ? seatsForRound(o.r) : type === 'long' ? seatsForLong(o.w, o.h) : P.DEFAULTS[type].seats;
    } else if (!isTable) {
      delete o.seats; delete o.assignable;
      if (wasTable || o.label === P.DEFAULTS[old].label) o.label = P.DEFAULTS[type].label;
      var base = type === 'dancefloor' ? 'dance' : type;
      if (wasTable) S.guests.forEach(function (g) { if (P.norm(g.table) === P.norm(o.id)) g.table = ''; });
      o.id = uniqueId(base);
    }
    if (BOXTYPES.indexOf(type) >= 0) S.lastBoxType = type;
  }

  ins.addEventListener('input', function (e) {
    var k = e.target.getAttribute('data-key');
    if (k === 'bg.opacity' && S.bg) { S.bg.opacity = +e.target.value; renderBg(); }
  });
  ins.addEventListener('change', function (e) {
    var inp = e.target.closest('[data-key]');
    if (!inp) return;
    var key = inp.getAttribute('data-key'), raw = inp.type === 'checkbox' ? inp.checked : inp.value;
    if (key === 'canvas.width' || key === 'canvas.height') {
      var v = Math.max(120, Math.round(parseFloat(raw) || 0));
      change(function () { S.layout.canvas[key.split('.')[1]] = v; });
      return;
    }
    if (key.indexOf('bg.') === 0) {
      if (!S.bg) return;
      if (key === 'bg.opacity') S.bg.opacity = +raw;
      else if (key === 'bg.show') S.bg.hidden = !raw;
      else if (key === 'bg.locked') { S.bg.locked = !!raw; if (raw) S.bgAdjust = false; }
      else if (key === 'bg.rotation') S.bg.rotation = parseFloat(raw) || 0;
      else if (key === 'bg.w') { var nw = Math.max(20, parseFloat(raw) || S.bg.w), cx = S.bg.x + S.bg.w / 2, cy = S.bg.y + S.bg.h / 2; S.bg.h = round1(nw * S.bg.nh / S.bg.nw); S.bg.w = nw; S.bg.x = round1(cx - nw / 2); S.bg.y = round1(cy - S.bg.h / 2); }
      saveBg(); renderCanvas(); renderInspector();
      return;
    }
    var o = getObj(S.selected);
    if (!o) return;
    if (key === 'id') {
      var nid = String(raw).trim();
      if (!nid || (nid !== o.id && getObj(nid))) {
        inp.classList.add('is-invalid');
        setStatus(nid ? 'Another object already uses the ID "' + nid + '".' : 'The ID cannot be empty.');
        return;
      }
      change(function () { renameId(o, nid); });
      return;
    }
    if (key === 'label') {
      var nl = String(raw).trim();
      if (!nl && P.SEATABLE[o.type]) nl = o.label;
      change(function () {
        var follow = P.SEATABLE[o.type] && o.id === String(o.label) && nl && !getObj(nl);
        o.label = nl;
        if (follow && nl !== o.id) renameId(o, nl);
      });
      return;
    }
    if (key === 'type') { change(function () { convert(o, raw); }); setStatus('Changed to ' + TYPE_NAMES[raw].toLowerCase()); return; }
    if (key === 'shape') { change(function () { if (raw === 'ellipse') o.shape = 'ellipse'; else delete o.shape; }); return; }
    if (key === 'assignable') {
      var cnt = guestCounts()[o.id] || 0;
      change(function () { if (raw) delete o.assignable; else o.assignable = false; });
      if (!raw && cnt) setStatus(cnt + ' guests are assigned here; they now show as "not on plan" in the Guests tab until you move them.');
      return;
    }
    if (key === 'locked') { change(function () { if (raw) o.locked = true; else delete o.locked; }); return; }
    if (key === 'petals') { change(function () { if (raw) delete o.petals; else o.petals = false; }); return; }
    if (key === 'closed') { change(function () { if (raw) o.closed = true; else delete o.closed; }); return; }
    if (key === 'colorOn') { change(function () { if (raw) o.color = ins.querySelector('[data-key="color"]').value; else delete o.color; }); return; }
    if (key === 'color') { change(function () { o.color = raw; }); return; }
    var num = parseFloat(raw);
    if (!isFinite(num)) { renderInspector(); return; }
    change(function () {
      if (key === 'seats') o.seats = Math.max(0, Math.round(num));
      else if (key === 'r') o.r = Math.max(8, num);
      else if (key === 'w' || key === 'h') o[key] = Math.max(6, num);
      else if (key === 'size') o.size = Math.max(5, num);
      else if (key === 'rotation') { var rr = ((num % 360) + 360) % 360; if (rr) o.rotation = round1(rr); else delete o.rotation; }
      else if (key === 'px' || key === 'py') { var pb = P.pointsBox(o.points); translate(o, clone(o), key === 'px' ? num - pb.x : 0, key === 'py' ? num - pb.y : 0); }
      else o[key] = num;
    });
  });

  // Renaming a table's ID keeps its guests attached.
  function renameId(o, nid) {
    var old = o.id;
    S.guests.forEach(function (g) {
      var f = P.findObject(S.layout, g.table);
      if (f === o) g.table = nid;
    });
    o.id = nid;
    S.sel = S.sel.map(function (x) { return x === old ? nid : x; });
    if (S.selected === old) S.selected = nid;
  }

  function syncInspectorNumbers(o) {
    ['x', 'y', 'r', 'w', 'h', 'rotation'].forEach(function (k) {
      var inp = ins.querySelector('[data-key="' + k + '"]');
      if (inp && document.activeElement !== inp) inp.value = round1(o[k] || 0);
    });
    if (P.PATH[o.type]) {
      var pb = P.pointsBox(o.points);
      ['px', 'py'].forEach(function (k) { var inp = ins.querySelector('[data-key="' + k + '"]'); if (inp) inp.value = round1(k === 'px' ? pb.x : pb.y); });
    }
  }

  /* ---------- Table order (numbers first) ---------- */
  function tableOrder(a, b) {
    var na = isNum(a.label), nb = isNum(b.label);
    if (na && nb) return parseInt(a.label, 10) - parseInt(b.label, 10);
    if (na !== nb) return na ? -1 : 1;
    return String(a.label).localeCompare(String(b.label));
  }

  /* ======================= Guests tab ======================= */
  var rowsEl = $('gRows');
  function displayOf(o) { return P.displayLabel(o) + (o.id !== String(o.label) ? ' · ' + o.id : ''); }

  function guestMeta() {
    var counts = {}, dups = {}, unknown = 0, noTable = 0, noName = 0, keyCount = {};
    S.guests.forEach(function (g) {
      var k = P.norm(g.name);
      if (k) keyCount[k] = (keyCount[k] || 0) + 1;
      if (!g.name) noName++;
      if (!g.table) { noTable++; return; }
      var o = P.findObject(S.layout, g.table);
      if (o) counts[o.id] = (counts[o.id] || 0) + 1; else unknown++;
    });
    Object.keys(keyCount).forEach(function (k) { if (keyCount[k] > 1) dups[k] = keyCount[k]; });
    return { counts: counts, dups: dups, unknown: unknown, noTable: noTable, noName: noName };
  }

  function renderGuests(focusInfo) {
    var m = guestMeta();
    $('guestTabCount').textContent = S.guests.length;

    // capacity chips
    var cap = $('capSummary');
    cap.textContent = '';
    var over = [];
    seatables().slice().sort(tableOrder).forEach(function (o) {
      var n = m.counts[o.id] || 0, isOver = o.seats && n > o.seats;
      if (isOver) over.push(P.displayLabel(o) + ' (' + n + '/' + o.seats + ')');
      var chip = el('span', 'cap-chip' + (isOver ? ' is-over' : n && n === o.seats ? ' is-full' : ''));
      chip.append(P.displayLabel(o) + ' ', el('b', null, n + '/' + o.seats));
      chip.title = n + ' guests, ' + o.seats + ' seats';
      cap.appendChild(chip);
    });

    // warnings
    var w = $('gWarnings');
    w.textContent = '';
    function warn(t, err) { w.appendChild(el('p', 'g-warn' + (err ? ' is-error' : ''), t)); }
    if (over.length) warn('Over capacity: ' + over.join(', ') + '. Add seats in the Layout tab or move guests.', true);
    var dupNames = Object.keys(m.dups).length;
    if (dupNames) warn(dupNames + (dupNames === 1 ? ' name appears' : ' names appear') + ' more than once (highlighted below). Guests with the same name will both match; add a middle initial to tell them apart.');
    if (m.unknown) warn(m.unknown + (m.unknown === 1 ? ' guest is' : ' guests are') + ' assigned to a table that is not on the plan. Pick a table for them below.', true);
    if (m.noTable) warn(m.noTable + (m.noTable === 1 ? ' guest has' : ' guests have') + ' no table yet. They will not be found until they have one.');
    if (m.noName) warn(m.noName + (m.noName === 1 ? ' row has' : ' rows have') + ' no name and will be skipped on export.');

    renderGuestRows(m, focusInfo);
  }

  function viewIndices() {
    var toks = P.norm(S.q).split(' ').filter(Boolean);
    var idx = S.guests.map(function (g, i) { return i; }).filter(function (i) {
      if (!toks.length || i === S.newIdx) return true;
      var g = S.guests[i], o = P.findObject(S.layout, g.table);
      var hay = P.norm(g.name) + ' ' + P.norm(g.table) + ' ' + (o ? P.norm(P.displayLabel(o)) : '');
      return toks.every(function (t) { return hay.indexOf(t) >= 0; });
    });
    var orderObjs = seatables().slice().sort(tableOrder).map(function (o) { return o.id; });
    function tRank(g) { var o = P.findObject(S.layout, g.table); return o ? orderObjs.indexOf(o.id) : (g.table ? 9998 : 9999); }
    if (S.sort === 'name') idx.sort(function (a, b) { return (S.guests[a].name || '￿').localeCompare(S.guests[b].name || '￿'); });
    else if (S.sort === 'table') idx.sort(function (a, b) { return tRank(S.guests[a]) - tRank(S.guests[b]) || S.guests[a].name.localeCompare(S.guests[b].name); });
    if (S.newIdx >= 0) { idx = idx.filter(function (i) { return i !== S.newIdx; }); idx.unshift(S.newIdx); }
    return idx;
  }

  function renderGuestRows(m, focusInfo) {
    m = m || guestMeta();
    var objs = seatables().slice().sort(tableOrder);
    rowsEl.textContent = '';
    var idx = viewIndices();
    idx.forEach(function (i) {
      var g = S.guests[i], tr = el('tr');
      tr.setAttribute('data-i', i);
      var dup = g.name && m.dups[P.norm(g.name)];
      if (dup) tr.classList.add('is-dup');
      if (i === S.newIdx) tr.classList.add('is-new');

      var td1 = el('td'), nameWrap = el('div', 'g-name');
      var inp = el('input', 'ins-input');
      inp.type = 'text';
      inp.value = g.name;
      inp.placeholder = 'Guest name';
      inp.setAttribute('aria-label', 'Name');
      inp.setAttribute('data-field', 'name');
      nameWrap.appendChild(inp);
      if (dup) nameWrap.appendChild(el('span', 'flag', 'Duplicate'));
      if (!g.name) nameWrap.appendChild(el('span', 'flag', 'No name'));
      td1.appendChild(nameWrap);

      var td2 = el('td'), sel = el('select', 'select');
      sel.setAttribute('aria-label', 'Table for ' + (g.name || 'this guest'));
      sel.setAttribute('data-field', 'table');
      var found = g.table ? P.findObject(S.layout, g.table) : null;
      var none = el('option', null, '— No table —'); none.value = ''; sel.appendChild(none);
      if (g.table && !found) {
        var bad = el('option', null, '⚠ ' + g.table + ' (not on plan)'); bad.value = g.table; sel.appendChild(bad);
        sel.classList.add('is-unknown');
      }
      objs.forEach(function (o) {
        var n = m.counts[o.id] || 0;
        var opt = el('option', null, displayOf(o) + '  (' + n + '/' + o.seats + ')');
        opt.value = o.id;
        sel.appendChild(opt);
      });
      sel.value = found ? found.id : g.table;
      if (found && found.seats && (m.counts[found.id] || 0) > found.seats) sel.classList.add('is-over');
      td2.appendChild(sel);

      var td3 = el('td'), del = el('button', 'row-del');
      del.type = 'button';
      del.setAttribute('aria-label', 'Delete ' + (g.name || 'this guest'));
      del.setAttribute('data-field', 'delete');
      del.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';
      td3.appendChild(del);

      tr.append(td1, td2, td3);
      rowsEl.appendChild(tr);
    });
    var empty = $('gEmpty');
    empty.hidden = idx.length > 0;
    empty.textContent = S.guests.length ? 'No guests match “' + S.q + '”.' : 'No guests yet. Add one, or import a CSV.';
    if (focusInfo) {
      var target = rowsEl.querySelector('tr[data-i="' + focusInfo.i + '"] [data-field="' + focusInfo.field + '"]');
      if (target) target.focus({ preventScroll: false });
    }
  }

  // Row editing (event delegation)
  var nameBefore = null;
  rowsEl.addEventListener('focusin', function (e) {
    if (e.target.getAttribute('data-field') === 'name') nameBefore = snapshot();
  });
  rowsEl.addEventListener('input', function (e) {
    if (e.target.getAttribute('data-field') !== 'name') return;
    var i = +e.target.closest('tr').getAttribute('data-i');
    S.guests[i].name = e.target.value.replace(/\s+/g, ' ').replace(/^\s/, '');
    save();
  });
  rowsEl.addEventListener('change', function (e) {
    var f = e.target.getAttribute('data-field'), tr = e.target.closest('tr');
    if (!tr) return;
    var i = +tr.getAttribute('data-i');
    if (f === 'name') {
      S.guests[i].name = e.target.value.trim();
      if (nameBefore && nameBefore !== snapshot()) { S.history.push(nameBefore); S.future = []; updateUndo(); }
      nameBefore = snapshot();
      var next = document.activeElement && rowsEl.contains(document.activeElement) ? focusOf(document.activeElement) : null;
      renderGuests(next);
      renderCanvas();
      if (!S.selected) renderInspector();
      save();
    } else if (f === 'table') {
      var v = e.target.value;
      change(function () { S.guests[i].table = v; });
      var sel = rowsEl.querySelector('tr[data-i="' + i + '"] [data-field="table"]');
      if (sel) sel.focus();
      var o = P.findObject(S.layout, v);
      setStatus((S.guests[i].name || 'Guest') + ' → ' + (o ? P.displayLabel(o) : 'no table'));
    }
  });
  rowsEl.addEventListener('click', function (e) {
    var b = e.target.closest('[data-field="delete"]');
    if (!b) return;
    var i = +b.closest('tr').getAttribute('data-i');
    var name = S.guests[i].name;
    var view = viewIndices(), pos = view.indexOf(i);
    change(function () {
      S.guests.splice(i, 1);
      if (S.newIdx === i) S.newIdx = -1; else if (S.newIdx > i) S.newIdx--;
    });
    setStatus('Removed ' + (name || 'empty row') + ' · Ctrl+Z to undo');
    var rows = rowsEl.querySelectorAll('tr');
    var target = rows[Math.min(pos, rows.length - 1)];
    (target ? target.querySelector('[data-field="delete"]') : $('addGuestBtn')).focus();
  });
  function focusOf(node) {
    var tr = node.closest('tr');
    return tr ? { i: +tr.getAttribute('data-i'), field: node.getAttribute('data-field') } : null;
  }

  $('addGuestBtn').addEventListener('click', function () {
    change(function () { S.guests.unshift({ name: '', table: '' }); S.newIdx = 0; });
    var inp = rowsEl.querySelector('tr[data-i="0"] [data-field="name"]');
    if (inp) { inp.focus(); inp.scrollIntoView({ block: 'nearest' }); }
    setStatus('New guest added at the top. Type a name and pick a table.');
  });
  $('gSearch').addEventListener('input', function (e) { S.q = e.target.value; S.newIdx = -1; renderGuestRows(); });
  $('gSort').addEventListener('change', function (e) { S.sort = e.target.value; S.newIdx = -1; renderGuestRows(); });

  /* ---------- CSV ---------- */
  function parseCSV(text) {
    text = String(text || '').replace(/^﻿/, '');
    var first = text.split(/\r?\n/)[0] || '';
    var delim = first.indexOf('\t') >= 0 ? '\t' : (first.split(';').length > first.split(',').length ? ';' : ',');
    var rows = [], row = [], f = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
        else f += c;
      } else if (c === '"') q = true;
      else if (c === delim) { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(f); rows.push(row); row = []; f = '';
      } else f += c;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return x.trim(); }); });
  }
  function csvToGuests(text) {
    var rows = parseCSV(text);
    if (!rows.length) return [];
    var head = rows[0].map(function (x) { return x.trim().toLowerCase(); });
    var ni = head.indexOf('name'), ti = -1;
    head.forEach(function (h, i) { if (ti < 0 && /^table/.test(h)) ti = i; });
    var startRow = 0;
    if (ni >= 0 || ti >= 0) { startRow = 1; if (ni < 0) ni = ti === 0 ? 1 : 0; if (ti < 0) ti = ni === 0 ? 1 : 0; }
    else { ni = 0; ti = 1; }
    return rows.slice(startRow).map(function (r) {
      return { name: String(r[ni] || '').trim().replace(/\s+/g, ' '), table: String(r[ti] || '').trim() };
    }).filter(function (g) { return g.name; });
  }
  function csvEscape(v) { v = String(v == null ? '' : v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function guestsToCSV(list) { return 'name,table\n' + list.map(function (g) { return csvEscape(g.name) + ',' + csvEscape(g.table); }).join('\n') + '\n'; }

  var dlg = $('csvDialog');
  function csvPreview() {
    var list = csvToGuests($('csvText').value);
    var unknown = list.filter(function (g) { return g.table && !P.findObject(S.layout, g.table); }).length;
    $('csvPreview').textContent = list.length
      ? 'Found ' + list.length + ' guest' + (list.length === 1 ? '' : 's') + (unknown ? ' · ' + unknown + ' with a table that is not on the plan' : '') + '.'
      : 'Paste rows or choose a file to see a preview.';
    $('csvImport').disabled = !list.length;
    return list;
  }
  $('csvBtn').addEventListener('click', function () { $('csvText').value = ''; csvPreview(); dlg.showModal(); $('csvText').focus(); });
  $('csvText').addEventListener('input', csvPreview);
  $('csvFile').addEventListener('change', function (e) {
    var f = e.target.files[0];
    if (!f) return;
    f.text().then(function (t) { $('csvText').value = t; csvPreview(); });
    e.target.value = '';
  });
  $('csvCancel').addEventListener('click', function () { dlg.close(); });
  $('csvImport').addEventListener('click', function () {
    var list = csvPreview();
    if (!list.length) return;
    var mode = dlg.querySelector('input[name="csvMode"]:checked').value;
    change(function () { S.guests = mode === 'replace' ? list : S.guests.concat(list); S.newIdx = -1; });
    dlg.close();
    setStatus((mode === 'replace' ? 'Replaced the list with ' : 'Added ') + list.length + ' guests from CSV · Ctrl+Z to undo');
    showTab('guests');
  });

  /* ======================= Import / Export / Reset ======================= */
  function download(name, text, type) {
    var blob = new Blob([text], { type: type || 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  var KEYS = ['id', 'type', 'label', 'x', 'y', 'w', 'h', 'r', 'rotation', 'seats', 'assignable', 'size', 'shape', 'color', 'locked', 'group', 'petals', 'closed', 'points'];
  function layoutJSON(L) {
    L = L || S.layout;
    var objs = L.objects.map(function (o) {
      var c = {};
      KEYS.forEach(function (k) {
        if (o[k] == null) return;
        if (k === 'label' && P.PATH[o.type]) return;
        c[k] = typeof o[k] === 'number' ? round1(o[k]) : k === 'points' ? o[k].map(function (p) { return [round1(p[0]), round1(p[1])]; }) : o[k];
      });
      return '    ' + JSON.stringify(c).replace(/,"/g, ', "').replace(/":/g, '": ').replace(/^\{/, '{ ').replace(/\}$/, ' }');
    });
    var sc = L.scale && L.scale.pxPerM > 0 ? '  "scale": { "pxPerM": ' + round1(L.scale.pxPerM) + ', "unit": ' + JSON.stringify(L.scale.unit === 'ft' ? 'ft' : 'm') + ' },\n' : '';
    return '{\n  "canvas": { "width": ' + L.canvas.width + ', "height": ' + L.canvas.height + ' },\n' + sc + '  "objects": [\n' + objs.join(',\n') + '\n  ]\n}\n';
  }
  function guestsJSON(list) {
    return '[\n' + list.map(function (g) { return '  { "name": ' + JSON.stringify(g.name) + ', "table": ' + JSON.stringify(g.table) + ' }'; }).join(',\n') + '\n]\n';
  }
  /* ---------- Publish (Supabase) ---------- */
  // What goes into the database: the same content the exported files would hold.
  function shapeData(guests, layout, event, theme, themes) {
    return {
      guests: cleanGuests(guests).filter(function (g) { return g.name; }),
      layout: JSON.parse(layoutJSON(P.normalizeLayout(layout))),
      event: E.normalize(event, {}),
      theme: window.Theme.normalize(theme),
      themes: (themes || []).map(window.Theme.normalize)
    };
  }
  function currentData() { return shapeData(S.guests, S.layout, S.event, S.theme, S.themes); }
  function publishedShape(d) { return shapeData(d.guests, d.layout, d.event, d.theme || window.Theme.DEFAULT, d.themes); }
  function dataKey(d) { return JSON.stringify(d); }

  // Preview copies (a branch on Cloudflare Pages, or a local test) share the live database: only the real site publishes.
  var PREVIEW_HOST = (function () { try { return !!CFG.siteUrl && location.hostname !== new URL(CFG.siteUrl).hostname; } catch (e) { return false; } })();
  if (PREVIEW_HOST) {
    $('publishBtn').disabled = true;
    $('publishBtn').textContent = 'Preview: publishing off';
    $('publishBtn').title = 'This is a preview copy of the editor. Publishing works only on ' + CFG.siteUrl;
  }
  $('publishBtn').addEventListener('click', function () {
    if (!Live || PREVIEW_HOST) return;
    var btn = $('publishBtn'), data = currentData();
    var m = guestMeta(), notes = [];
    if (m.unknown) notes.push(m.unknown + ' guests point to a table that is not on the plan');
    if (m.noTable) notes.push(m.noTable + ' guests have no table');
    btn.disabled = true;
    btn.textContent = 'Publishing…';
    setStatus('Publishing…');
    Live.publish(data).then(function () {
      S.publishedEvent = E.normalize(data.event, CFG);
      S.publishedEventKey = JSON.stringify(E.normalize(S.event, {}));
      S.publishedThemeKey = JSON.stringify({ id: S.theme.id, themes: S.themes });
      S.publishedDataKey = dataKey(data);
      renderAll();
      banner('Published. Guests see the changes the next time they open or refresh the page.' +
        (notes.length ? ' Heads-up: ' + notes.join('; ') + '.' : ''));
      setStatus('Published at ' + time());
    }, function (err) {
      banner('Could not publish: ' + String(err.message).replace(/\.?$/, '.') + ' Your draft is still saved in this browser.', true);
      setStatus('Not published');
    }).then(function () {
      btn.disabled = false;
      btn.textContent = 'Publish';
    });
  });
  /* ---------- Published versions: undo a publish ---------- */
  var vDlg = $('versionsDialog');
  function versionSummary(d) {
    var ev = E.normalize(d.event || {}, {}), n = cleanGuests(d.guests).filter(function (g) { return g.name; }).length;
    var tables = P.normalizeLayout(d.layout || {}).objects.filter(P.isSeatable).length;
    return [E.names(ev), n + ' guest' + (n === 1 ? '' : 's'), tables + ' table' + (tables === 1 ? '' : 's'), d.theme && d.theme.name].filter(Boolean).join(' · ');
  }
  function renderVersions(rows) {
    var ul = $('versionList');
    ul.textContent = '';
    if (!rows.length) { ul.appendChild(el('li', null, 'No published versions yet.')); return; }
    var currentKey = dataKey(currentData());
    rows.forEach(function (row, i) {
      var li = el('li'), info = el('div');
      var when = el('span', 'version-when', new Date(row.published_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }));
      info.appendChild(when);
      if (i === 0) info.appendChild(el('span', 'version-live', 'Live now'));
      info.appendChild(el('span', 'version-what', versionSummary(row.data || {})));
      var btn = el('button', 'btn btn-ghost btn-sm', 'Load');
      btn.type = 'button';
      if (dataKey(publishedShape(row.data || {})) === currentKey) { btn.disabled = true; btn.textContent = 'In editor'; }
      btn.addEventListener('click', function () { loadVersion(row); });
      li.appendChild(info);
      li.appendChild(btn);
      ul.appendChild(li);
    });
  }
  function loadVersion(row) {
    var d = row.data || {};
    change(function () {
      S.layout = P.normalizeLayout(d.layout || {});
      S.guests = cleanGuests(d.guests);
      if (d.event) S.event = E.normalize(d.event, CFG);
      if (d.theme) S.theme = T.normalize(d.theme);
      if (Array.isArray(d.themes) && d.themes.length) S.themes = d.themes.map(T.normalize);
      S.selected = null; S.sel = []; S.newIdx = -1;
    });
    requestAnimationFrame(fitZoom);
    vDlg.close();
    var when = new Date(row.published_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    banner('Loaded the version published ' + when + ' into the editor. Check it, then click Publish to make it live again. (Ctrl+Z goes back to what you had.)');
    setStatus('Loaded version from ' + when + ' · not published yet');
  }
  $('versionsBtn').addEventListener('click', function () {
    $('versionList').textContent = '';
    $('versionList').appendChild(el('li', null, 'Loading…'));
    vDlg.showModal();
    Live.versions(30).then(renderVersions, function (err) {
      $('versionList').textContent = '';
      $('versionList').appendChild(el('li', null, 'Could not load the versions: ' + err.message));
    });
  });
  $('versionsClose').addEventListener('click', function () { vDlg.close(); });

  $('signOutBtn').addEventListener('click', function () {
    Live.signOut();
    location.reload();
  });

  $('exportBtn').addEventListener('click', function () {
    var list = S.guests.filter(function (g) { return g.name; });
    var stamp = new Date().toISOString().slice(0, 10);
    download('layout.json', layoutJSON());
    setTimeout(function () { download('guests.json', guestsJSON(list)); }, 350);
    setTimeout(function () { download('guests-backup-' + stamp + '.csv', guestsToCSV(list), 'text/csv'); }, 700);
    var withTheme = themeDirty(), withEvent = eventDirty();
    if (withTheme) setTimeout(function () { download('themes.json', themesJSON(exportList())); }, 1050);
    if (withTheme || withEvent) setTimeout(function () { exportEventFiles({ config: true, index: withEvent, favicon: true, delay: 350 }); }, 1400);
    var m = guestMeta();
    var notes = [];
    if (m.unknown) notes.push(m.unknown + ' guests point to a table that is not on the plan');
    if (m.noTable) notes.push(m.noTable + ' guests have no table');
    var files = ['layout.json', 'guests.json'];
    if (withTheme) files.push('themes.json');
    if (withTheme || withEvent) { files.push('config.js'); if (withEvent) files.push('index.html'); files.push('assets/favicon.svg'); }
    banner('Exported ' + files.map(function (f) { return f.replace('assets/', ''); }).join(', ') + ' and a CSV backup to your Downloads folder. Replace ' +
      (files.length > 2 ? 'those files in the project folder (' + files.join(', ') + ')' : 'layout.json and guests.json in the project folder') + ' and redeploy.' +
      (notes.length ? ' Heads-up: ' + notes.join('; ') + '.' : '') + ' (If your browser asks, allow multiple downloads.)');
    setStatus('Exported at ' + time());
  });

  $('importBtn').addEventListener('click', function () { $('importFile').click(); });
  $('importFile').addEventListener('change', function (e) {
    var files = Array.prototype.slice.call(e.target.files);
    e.target.value = '';
    if (!files.length) return;
    Promise.all(files.map(function (f) { return f.text().then(function (t) { return { name: f.name, text: t }; }); })).then(function (items) {
      var newLayout = null, newGuests = null, newThemes = null, msgs = [], errs = [];
      items.forEach(function (it) {
        if (/\.(csv|tsv|txt)$/i.test(it.name)) { newGuests = csvToGuests(it.text); msgs.push(it.name + ' (' + newGuests.length + ' guests)'); return; }
        try {
          var data = JSON.parse(it.text);
          if (Array.isArray(data) && data.length && data.every(function (x) { return x && x.colors; })) { newThemes = data.map(window.Theme.normalize); msgs.push(it.name + ' (' + newThemes.length + ' themes)'); }
          else if (data && !Array.isArray(data) && data.colors) { newThemes = [window.Theme.normalize(data)]; msgs.push(it.name + ' (1 theme)'); }
          else if (Array.isArray(data)) { newGuests = cleanGuests(data); msgs.push(it.name + ' (' + newGuests.length + ' guests)'); }
          else if (data && Array.isArray(data.objects)) { newLayout = P.normalizeLayout(data); msgs.push(it.name + ' (' + newLayout.objects.length + ' objects)'); }
          else errs.push(it.name + ' is not a layout, guest list or theme');
        } catch (err) { errs.push(it.name + ': ' + err.message); }
      });
      if (newLayout || newGuests || newThemes) {
        change(function () {
          if (newLayout) { S.layout = newLayout; S.selected = null; S.sel = []; }
          if (newGuests) { S.guests = newGuests; S.newIdx = -1; }
          if (newThemes) {
            newThemes.forEach(function (t) {
              var ex = themeById(t.id);
              if (ex) S.themes[S.themes.indexOf(ex)] = t; else S.themes.push(t);
            });
            S.theme = window.Theme.normalize(newThemes.length === 1 ? newThemes[0] : (themeById(S.theme.id) || newThemes[0]));
          }
        });
        if (newLayout) requestAnimationFrame(fitZoom);
      }
      banner((msgs.length ? 'Imported ' + msgs.join(', ') + '. ' : '') + (errs.length ? 'Could not read: ' + errs.join('; ') + '.' : ''), !!errs.length);
    });
  });

  var resetArmed = null;
  $('resetBtn').addEventListener('click', function () {
    var b = $('resetBtn');
    if (!resetArmed) {
      b.textContent = 'Click again to discard draft';
      b.classList.add('danger');
      resetArmed = setTimeout(function () { resetArmed = null; b.textContent = 'Reset'; b.classList.remove('danger'); }, 3500);
      return;
    }
    clearTimeout(resetArmed); resetArmed = null;
    b.textContent = 'Reset'; b.classList.remove('danger');
    pushHistory();
    Promise.all([loadPublished(), loadThemeSources()]).then(function () {
      S.event = E.normalize(S.publishedEvent || CFG.event, CFG);
      try { localStorage.removeItem(P.DRAFT_KEY); } catch (e) { /* ignore */ }
      S.selected = null; S.sel = []; S.newIdx = -1;
      renderAll();
      requestAnimationFrame(fitZoom);
      banner('Draft discarded. Showing the published layout.json, guests.json, theme and event details. (Ctrl+Z brings the draft back.)');
      setStatus('Reset at ' + time());
    }, function (err) { banner('Could not reload the published files: ' + err.message, true); });
  });

  /* ======================= Theme tab ======================= */
  var T = window.Theme, TC = T.color;
  var COLOR_LABELS = {
    primary: 'Primary (motif colour)', accent: 'Accent (dividers, details)', background: 'Page background', text: 'Text',
    card: 'Cards', primaryDark: 'Primary, deep (stage)', light: 'Primary, light (chips, lines)', muted: 'Secondary text',
    tableHighlight: 'Guest\'s table on the plan', ring: 'Highlight ring & pin'
  };
  var MAIN_COLORS = ['primary', 'accent', 'background', 'text'];
  var MORE_COLORS = ['card', 'primaryDark', 'light', 'muted', 'tableHighlight', 'ring'];
  var DECO_NAMES = { eucalyptus: 'Eucalyptus', roses: 'Roses', 'baby-breath': 'Baby\'s breath', geometric: 'Geometric (art deco)', none: 'None' };
  var EFFECT_NAMES = { petals: 'Petals', confetti: 'Confetti', sparkles: 'Sparkles', none: 'None' };

  function themeKey(t) { return JSON.stringify(T.normalize(t)); }
  function slug(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'custom'; }
  function themeById(id) { for (var i = 0; i < S.themes.length; i++) if (S.themes[i].id === id) return S.themes[i]; return null; }
  function uniqueThemeId(base) {
    base = slug(base);
    if (!themeById(base)) return base;
    for (var i = 2; ; i++) if (!themeById(base + '-' + i)) return base + '-' + i;
  }
  function themeDirty() { return S.publishedThemeKey !== JSON.stringify({ id: S.theme.id, themes: S.themes }); }

  // Theme files from the server: themes.json and the text of config.js (to write the active id back into it).
  function loadThemeSources() {
    return Promise.all([
      getJSON('themes.json').then(function (list) { return (Array.isArray(list) ? list : []).map(T.normalize); }, function () { return []; }),
      fetch('config.js', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.text() : ''; }, function () { return ''; }),
      fetch('index.html', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.text() : ''; }, function () { return ''; }),
      liveData()
    ]).then(function (r) {
      var live = r[3];
      S.indexText = /<html/i.test(r[2]) ? r[2] : '';
      S.publishedEvent = live && live.event ? E.normalize(live.event, CFG) : E.normalize(CFG.event, CFG);
      S.publishedEventKey = JSON.stringify(S.publishedEvent);
      S.themes = live && Array.isArray(live.themes) && live.themes.length ? live.themes.map(T.normalize) : r[0].length ? r[0] : [T.normalize(T.DEFAULT)];
      S.publishedIds = S.themes.map(function (t) { return t.id; });
      S.configText = r[1];
      var id = typeof CFG.theme === 'string' && CFG.theme ? CFG.theme : T.DEFAULT.id;
      S.theme = live && live.theme ? T.normalize(live.theme) : T.normalize(themeById(id) || S.themes[0]);
      if (live && live.layout && live.guests) S.publishedDataKey = dataKey(publishedShape(live));
      S.publishedThemeKey = JSON.stringify({ id: S.theme.id, themes: S.themes });
    });
  }

  // The editor keeps the published theme, so a bad colour choice can never make the editor itself hard to use.
  // The theme being edited shows in the live preview (it follows the autosaved draft) and in the preset cards.
  function applyEditorTheme() { if (!$('panel-theme').hidden) loadPresetFonts(); }

  // Editing a published preset makes a custom copy, so the original preset stays intact.
  function forkIfPreset() {
    if (S.publishedIds.indexOf(S.theme.id) >= 0 && themeById(S.theme.id) && themeKey(themeById(S.theme.id)) === themeKey(S.theme)) {
      var base = S.theme.name.replace(/ \(custom\)$/, '');
      S.theme.id = uniqueThemeId(base + '-custom');
      S.theme.name = base + ' (custom)';
      return true;
    }
    return false;
  }
  // Keep a theme the couple saved themselves in step with their edits.
  function syncSavedTheme() {
    var saved = themeById(S.theme.id);
    if (saved && S.publishedIds.indexOf(S.theme.id) < 0) S.themes[S.themes.indexOf(saved)] = T.normalize(S.theme);
  }

  // Live edits (colour pickers, slider) apply instantly and become one undo step when released.
  var themeSnap = null;
  function themeLive(fn) {
    if (!themeSnap) themeSnap = snapshot();
    var forked = forkIfPreset();
    fn(S.theme);
    S.theme = T.normalize(S.theme);
    syncSavedTheme();
    refreshThemeLive(forked);
    save();
  }
  function themeCommit() {
    if (themeSnap && themeSnap !== snapshot()) { S.history.push(themeSnap); if (S.history.length > 150) S.history.shift(); S.future = []; updateUndo(); }
    themeSnap = null;
  }
  function themeChange(fn, keepUI) {
    themeCommit();
    pushHistory();
    forkIfPreset();
    fn(S.theme);
    S.theme = T.normalize(S.theme);
    syncSavedTheme();
    if (keepUI) refreshThemeLive(true); else renderTheme();
    applyEditorTheme();
    save();
  }

  /* ---------- Rendering ---------- */
  var presetFontsLoaded = false;
  function loadPresetFonts() {
    if (presetFontsLoaded) return;
    presetFontsLoaded = true;
    var seen = {};
    S.themes.concat(T.FONT_PAIRS.map(function (p) { return { fonts: p }; })).forEach(function (t) {
      var url = T.fontsUrl(t.fonts);
      if (seen[url]) return;
      seen[url] = 1;
      var l = document.createElement('link');
      l.rel = 'stylesheet'; l.href = url; l.className = 'preset-fonts';
      document.head.appendChild(l);
    });
  }

  function presetCard(t) {
    var C = t.colors, b = el('button', 'preset');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('data-theme', t.id);
    var on = t.id === S.theme.id;
    b.setAttribute('aria-checked', on ? 'true' : 'false');
    b.tabIndex = on ? 0 : -1;
    var mock = el('span', 'pm');
    mock.setAttribute('aria-hidden', 'true');
    mock.style.cssText = '--b:' + C.background + ';--c:' + C.card + ';--p:' + C.primary + ';--pd:' + C.primaryDark + ';--l:' + C.light +
      ';--a:' + C.accent + ';--r:' + C.ring + ';--t:' + C.text + ';--btn:' + TC.ensure(C.text, [C.background, C.card], 4.5) +
      ';--rad:' + Math.round(t.radius * .45) + 'px';
    var mono = el('span', 'pm-mono', E.initials(S.event));
    mono.style.fontFamily = '"' + t.fonts.script + '", cursive';
    var title = el('span', 'pm-title', 'Find your Seat');
    title.style.fontFamily = '"' + t.fonts.display + '", serif';
    var card = el('span', 'pm-card');
    card.append(title, el('span', 'pm-field'), el('span', 'pm-btn'));
    var dots = el('span', 'pm-dots');
    [C.primary, C.primaryDark, C.light, C.accent, C.ring].forEach(function (c) { var i = el('i'); i.style.background = c; dots.appendChild(i); });
    mock.append(mono, card, dots);
    if (t.logo) { var img = el('img', 'pm-logo'); img.src = t.logo; img.alt = ''; mock.appendChild(img); }
    b.appendChild(mock);
    var name = el('span', 'preset-name', t.name);
    var sub = el('span', 'preset-sub', DECO_NAMES[t.decoration] + ' · ' + EFFECT_NAMES[t.effect]);
    if (S.publishedIds.indexOf(t.id) < 0) sub.textContent = 'Your theme · ' + sub.textContent;
    b.append(name, sub);
    return b;
  }

  function colorRow(key) {
    var row = el('div', 'color-row');
    var id = 'clr-' + key;
    var lab = el('label', 'color-label', COLOR_LABELS[key]);
    lab.htmlFor = id;
    var pick = el('input', 'color-pick');
    pick.type = 'color'; pick.id = id; pick.value = S.theme.colors[key].toLowerCase();
    pick.setAttribute('data-color', key);
    var hex = el('input', 'ins-input color-hex');
    hex.type = 'text'; hex.value = S.theme.colors[key]; hex.maxLength = 7; hex.spellcheck = false;
    hex.setAttribute('aria-label', COLOR_LABELS[key] + ' (hex)');
    hex.setAttribute('data-hex', key);
    row.append(lab, pick, hex);
    return row;
  }

  function option(sel, value, text, selected) {
    var o = el('option', null, text); o.value = value; if (selected) o.selected = true; sel.appendChild(o);
  }

  function renderTheme() {
    if (!$('panel-theme')) return;
    applyEditorTheme();
    // presets
    var grid = $('presetGrid');
    grid.textContent = '';
    var inList = !!themeById(S.theme.id);
    S.themes.forEach(function (t) { grid.appendChild(presetCard(t.id === S.theme.id ? S.theme : t)); });
    if (!inList) grid.appendChild(presetCard(S.theme));
    // colours
    var main = $('colorMain'), more = $('colorMore');
    main.textContent = ''; more.textContent = '';
    MAIN_COLORS.forEach(function (k) { main.appendChild(colorRow(k)); });
    MORE_COLORS.forEach(function (k) { more.appendChild(colorRow(k)); });
    $('genColor').value = S.theme.colors.primary.toLowerCase();
    // fonts
    var fp = $('fontPair'), f = S.theme.fonts, match = null;
    fp.textContent = '';
    T.FONT_PAIRS.forEach(function (p) {
      var on = p.display === f.display && p.script === f.script && p.body === f.body;
      if (on) match = p.id;
      option(fp, p.id, p.name + ' (' + p.display + ' / ' + p.script + ' / ' + p.body + ')', on);
    });
    if (!match) option(fp, '__custom', 'Custom: ' + f.display + ' / ' + f.script + ' / ' + f.body, true);
    // decoration / effect / radius
    var ds = $('decoSelect'); ds.textContent = '';
    T.DECORATIONS.forEach(function (d) { option(ds, d, DECO_NAMES[d], d === S.theme.decoration); });
    var es = $('effectSelect'); es.textContent = '';
    T.EFFECTS.forEach(function (d) { option(es, d, EFFECT_NAMES[d], d === S.theme.effect); });
    $('radiusRange').value = S.theme.radius;
    $('radiusOut').textContent = S.theme.radius + 'px';
    $('themeName').value = S.theme.name;
    refreshThemeLive(false);
  }

  // Cheap refresh while a colour picker is being dragged (does not rebuild the inputs).
  function refreshThemeLive(rebuildPresets) {
    applyEditorTheme();
    if (rebuildPresets) {
      var grid = $('presetGrid');
      grid.textContent = '';
      S.themes.forEach(function (t) { grid.appendChild(presetCard(t.id === S.theme.id ? S.theme : t)); });
      if (!themeById(S.theme.id)) grid.appendChild(presetCard(S.theme));
      if (document.activeElement !== $('themeName')) $('themeName').value = S.theme.name;
    } else {
      $('presetGrid').querySelectorAll('.preset').forEach(function (b) {
        var on = b.getAttribute('data-theme') === S.theme.id;
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        b.tabIndex = on ? 0 : -1;
      });
    }
    Object.keys(S.theme.colors).forEach(function (k) {
      var hex = document.querySelector('[data-hex="' + k + '"]'), pick = document.querySelector('[data-color="' + k + '"]');
      if (hex && document.activeElement !== hex) { hex.value = S.theme.colors[k]; hex.classList.remove('is-invalid'); }
      if (pick && document.activeElement !== pick) pick.value = S.theme.colors[k].toLowerCase();
    });
    // logo
    var lp = $('logoPreview'), has = !!S.theme.logo;
    lp.textContent = '';
    if (has) { var img = el('img'); img.src = S.theme.logo; img.alt = 'Current logo'; lp.appendChild(img); }
    else lp.appendChild(el('span', 'logo-initials', E.initials(S.event)));
    lp.style.fontFamily = '"' + S.theme.fonts.script + '", cursive';
    $('logoRemove').hidden = !has;
    $('themeStatus').textContent = S.theme.name + (themeDirty() ? (Live ? ' · not published yet' : ' · not exported yet') : (Live ? ' · matches the live site' : ' · matches the published files'));
    renderContrast();
  }

  function renderContrast() {
    var box = $('contrastBox'), issues = T.contrastIssues(S.theme);
    box.textContent = '';
    var bad = issues.filter(function (i) { return !i.minor; }), fixed = issues.filter(function (i) { return i.minor; });
    if (!bad.length) {
      var ok = el('p', 'cx-ok', 'All text meets WCAG AA contrast.');
      box.appendChild(ok);
    }
    bad.forEach(function (i) {
      var p = el('p', 'cx-bad');
      p.appendChild(swatchPair(i.fg, i.bg));
      p.appendChild(document.createTextNode(i.label + ': ' + i.ratio.toFixed(2) + ':1, needs ' + i.need + ':1. ' + (i.fixed ? 'The site darkens it automatically so guests can still read it, but it will not look like the colour you picked. Choose a stronger colour.' : 'Pick a darker or lighter colour.')));
      box.appendChild(p);
    });
    if (fixed.length) {
      var n = el('p', 'cx-fixed', 'Adjusted automatically so it stays readable: ' + fixed.map(function (i) { return i.label.toLowerCase() + ' (' + i.ratio.toFixed(2) + ':1)'; }).join(', ') + '.');
      box.appendChild(n);
    }
    $('tab-theme').classList.toggle('has-warning', bad.length > 0);
  }
  function swatchPair(fg, bg) {
    var s = el('span', 'cx-swatch', 'Aa');
    s.style.color = fg; s.style.background = bg;
    s.setAttribute('aria-hidden', 'true');
    return s;
  }

  /* ---------- Events ---------- */
  $('presetGrid').addEventListener('click', function (e) {
    var b = e.target.closest('.preset');
    if (!b) return;
    var id = b.getAttribute('data-theme');
    if (id === S.theme.id) return;
    var t = themeById(id);
    if (!t) return;
    themeCommit();
    pushHistory();
    S.theme = T.normalize(t);
    renderTheme();
    save();
    setStatus('Theme: ' + t.name);
    var nb = $('presetGrid').querySelector('[data-theme="' + CSS.escape(id) + '"]');
    if (nb) nb.focus();
  });
  $('presetGrid').addEventListener('keydown', function (e) {
    var dirs = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    if (!dirs[e.key]) return;
    var items = Array.prototype.slice.call($('presetGrid').querySelectorAll('.preset'));
    var i = items.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    items[(i + dirs[e.key] + items.length) % items.length].click();
  });

  var panelTheme = $('panel-theme');
  panelTheme.addEventListener('input', function (e) {
    var k = e.target.getAttribute('data-color');
    if (k) { themeLive(function (t) { t.colors[k] = e.target.value.toUpperCase(); }); return; }
    var h = e.target.getAttribute('data-hex');
    if (h) {
      var v = e.target.value.trim();
      if (!/^#?[0-9a-f]{6}$/i.test(v)) { e.target.classList.add('is-invalid'); return; }
      e.target.classList.remove('is-invalid');
      themeLive(function (t) { t.colors[h] = (v[0] === '#' ? v : '#' + v).toUpperCase(); });
      return;
    }
    if (e.target.id === 'radiusRange') {
      $('radiusOut').textContent = e.target.value + 'px';
      themeLive(function (t) { t.radius = +e.target.value; });
    }
  });
  panelTheme.addEventListener('change', function (e) {
    if (e.target.getAttribute('data-color') || e.target.getAttribute('data-hex') || e.target.id === 'radiusRange') {
      themeCommit();
      if (e.target.getAttribute('data-hex')) e.target.value = S.theme.colors[e.target.getAttribute('data-hex')];
      refreshThemeLive(true);
      return;
    }
    if (e.target.id === 'fontPair') {
      var p = T.FONT_PAIRS.filter(function (x) { return x.id === e.target.value; })[0];
      if (p) themeChange(function (t) { t.fonts = { display: p.display, script: p.script, body: p.body }; }, true);
    } else if (e.target.id === 'decoSelect') {
      themeChange(function (t) { t.decoration = e.target.value; }, true);
    } else if (e.target.id === 'effectSelect') {
      themeChange(function (t) { t.effect = e.target.value; }, true);
      if (e.target.value !== 'none') setPreviewView('result');
    } else if (e.target.id === 'themeName') {
      var nm = e.target.value.trim();
      if (nm && nm !== S.theme.name) themeChange(function (t) { t.name = nm; }, true);
    }
  });

  $('genBtn').addEventListener('click', function () {
    var c = $('genColor').value;
    themeChange(function (t) {
      var g = T.generate(c, t);
      t.colors = g.colors;
      delete t.dark;
    });
    setStatus('Generated a palette from ' + c.toUpperCase() + ' · Ctrl+Z to undo');
  });

  $('logoFile').addEventListener('change', function (e) {
    var f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(f.type)) { banner('Please choose a PNG, JPG, WebP or SVG image for the logo.', true); return; }
    if (f.size > 400 * 1024) { banner('That image is ' + Math.round(f.size / 1024) + ' KB. Please use one under 400 KB (ideally under 100 KB) so the page stays fast.', true); return; }
    var rd = new FileReader();
    rd.onload = function () {
      themeChange(function (t) { t.logo = rd.result; }, true);
      setStatus('Logo added' + (f.size > 120 * 1024 ? ' (it is ' + Math.round(f.size / 1024) + ' KB; a smaller file loads faster)' : ''));
    };
    rd.readAsDataURL(f);
  });
  $('logoRemove').addEventListener('click', function () {
    themeChange(function (t) { delete t.logo; }, true);
    $('logoUpload').focus();
  });
  $('logoUpload').addEventListener('click', function () { $('logoFile').click(); });

  $('saveThemeBtn').addEventListener('click', function () {
    var nm = $('themeName').value.trim() || S.theme.name.replace(/ \(custom\)$/, '') || 'Our theme';
    if (/ \(custom\)$/.test(nm)) nm = nm.replace(/ \(custom\)$/, '');
    themeCommit();
    pushHistory();
    var t = T.normalize(S.theme);
    t.name = nm;
    var existing = themeById(slug(nm));
    t.id = existing && S.publishedIds.indexOf(existing.id) < 0 ? existing.id : uniqueThemeId(nm);
    if (themeById(t.id)) S.themes[S.themes.indexOf(themeById(t.id))] = t; else S.themes.push(t);
    S.theme = T.normalize(t);
    renderTheme();
    save();
    setStatus('Saved "' + nm + '" as a theme (id: ' + t.id + '). Export to add it to themes.json.');
  });
  $('exportThemeBtn').addEventListener('click', function () { exportThemeFiles(true); });

  /* ---------- Export ---------- */
  function themesJSON(list) {
    return '[\n' + list.map(function (t) {
      t = T.normalize(t);
      var lines = [
        '    "id": ' + JSON.stringify(t.id),
        '    "name": ' + JSON.stringify(t.name),
        '    "colors": ' + JSON.stringify(t.colors).replace(/,"/g, ', "').replace(/":/g, '": ').replace(/^\{/, '{ ').replace(/\}$/, ' }')
      ];
      if (t.dark) lines.push('    "dark": ' + JSON.stringify(t.dark).replace(/,"/g, ', "').replace(/":/g, '": ').replace(/^\{/, '{ ').replace(/\}$/, ' }'));
      lines.push('    "fonts": ' + JSON.stringify(t.fonts).replace(/,"/g, ', "').replace(/":/g, '": ').replace(/^\{/, '{ ').replace(/\}$/, ' }'));
      lines.push('    "decoration": ' + JSON.stringify(t.decoration), '    "effect": ' + JSON.stringify(t.effect), '    "radius": ' + t.radius);
      if (t.logo) lines.push('    "logo": ' + JSON.stringify(t.logo));
      return '  {\n' + lines.join(',\n') + '\n  }';
    }).join(',\n') + '\n]\n';
  }
  function exportList() {
    var list = S.themes.map(function (t) { return T.normalize(t); });
    var i = list.map(function (t) { return t.id; }).indexOf(S.theme.id);
    if (i >= 0) list[i] = T.normalize(S.theme); else list.push(T.normalize(S.theme));
    return list;
  }
  function configWithTheme(id) {
    var src = S.configText;
    var line = 'theme: ' + JSON.stringify(id) + ',';
    if (!src) return null;
    if (/\n(\s*)theme:\s*(["'])[^"'\n]*\2\s*,?/.test(src)) return src.replace(/\n(\s*)theme:\s*(["'])[^"'\n]*\2\s*,?/, '\n$1' + line);
    // older config.js with colour objects: swap them for the theme id
    var out = src.replace(/\n\s*darkTheme:\s*\{[\s\S]*?\n\s*\},?/, '');
    if (/\n(\s*)theme:\s*\{[\s\S]*?\n\s*\},?/.test(out)) return out.replace(/\n(\s*)theme:\s*\{[\s\S]*?\n\s*\},?/, '\n$1' + line);
    return out.replace(/(window\.SEAT_CONFIG\s*=\s*\{\s*\n)/, '$1  ' + line + '\n');
  }
  function exportThemeFiles(announce) {
    var list = exportList();
    download('themes.json', themesJSON(list));
    var cfg = buildConfigJs();
    if (cfg) setTimeout(function () { download('config.js', cfg, 'text/javascript'); }, 350);
    if (announce) {
      banner('Exported themes.json' + (cfg ? ' and config.js (theme: "' + S.theme.id + '")' : '') + '. Replace both files in the project folder and redeploy.' +
        (cfg ? '' : ' (config.js could not be read, so set theme: "' + S.theme.id + '" in it yourself.)'));
      setStatus('Theme exported at ' + time());
    }
    return !!cfg;
  }

  /* ---------- Preview controls ---------- */
  var PREVIEW_URLS = { guest: './?preview=1', result: './?preview=1&view=result', plan: './?preview=1&view=plan', qr: 'qr.html#preview=1' };
  var previewView = 'guest';
  function setPreviewView(v) {
    previewView = v;
    document.querySelectorAll('[data-pview]').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-pview') === v ? 'true' : 'false'); });
    var u = PREVIEW_URLS[v];
    $('previewFrame').src = u.indexOf('#') >= 0 ? u.replace('#', '?t=' + Date.now() + '#') : u + '&t=' + Date.now();
  }
  document.querySelectorAll('[data-pview]').forEach(function (b) {
    b.addEventListener('click', function () { setPreviewView(b.getAttribute('data-pview')); });
  });
  function setFrame(kind) {
    var ph = $('phoneFrame');
    ph.classList.toggle('is-desktop', kind === 'desktop');
    document.querySelectorAll('[data-pframe]').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-pframe') === kind ? 'true' : 'false'); });
    fitDesktopFrame();
  }
  function fitDesktopFrame() {
    var ph = $('phoneFrame');
    if (!ph.classList.contains('is-desktop')) { ph.style.removeProperty('--dscale'); return; }
    var w = ph.parentElement.clientWidth - 36 - 16;
    ph.style.setProperty('--dscale', Math.min(1, w / 1280).toFixed(4));
  }
  document.querySelectorAll('[data-pframe]').forEach(function (b) {
    b.addEventListener('click', function () { setFrame(b.getAttribute('data-pframe')); });
  });
  window.addEventListener('resize', fitDesktopFrame);

  /* ======================= Event Details tab ======================= */
  function todayIso() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function eventDirty() { return S.publishedEventKey !== JSON.stringify(E.normalize(S.event, {})); }

  // Typing updates the header preview at once and autosaves; each finished field is one undo step.
  var eventSnap = null;
  function eventLive(fn) {
    if (!eventSnap) eventSnap = snapshot();
    fn(S.event);
    renderEvent();
    save();
  }
  function eventCommit() {
    if (eventSnap && eventSnap !== snapshot()) { S.history.push(eventSnap); if (S.history.length > 150) S.history.shift(); S.future = []; updateUndo(); }
    eventSnap = null;
  }
  function setVal(n, v) { if (document.activeElement !== n && n.value !== v) n.value = v; }

  // a note when a long name had to shrink or wrap at 360px (only measurable while the tab is visible)
  function fitNote() {
    var nm = document.querySelector('.ev-hero .hero-names');
    if (!nm || !nm.clientWidth) return;
    $('evFitNote').textContent = nm.style.whiteSpace === 'normal' ? 'Long names: the header wraps them onto two lines on a 360 px phone.' :
      nm.style.fontSize ? 'Long names: the header text shrinks a little to fit a 360 px phone.' : '';
  }
  function renderEvent() {
    var ev = S.event, sample = { partner1: ev.partner1 || 'Partner 1', partner2: ev.partner2 || 'Partner 2' };
    document.querySelectorAll('#panel-event [data-ev]').forEach(function (n) {
      if (n.tagName !== 'SELECT') setVal(n, ev[n.getAttribute('data-ev')] || '');
    });
    // separator choices, shown with the couple's names
    var sepSel = $('evSeparator');
    sepSel.textContent = '';
    E.SEPARATORS.forEach(function (s) {
      var o = el('option', null, E.names({ partner1: sample.partner1, partner2: sample.partner2, separator: s }));
      o.value = s; sepSel.appendChild(o);
    });
    sepSel.value = ev.separator;
    // date formats, shown with the chosen date
    var fmtSel = $('evDateFormat'), iso = ev.date || todayIso();
    fmtSel.textContent = '';
    E.FORMATS.forEach(function (f) {
      var o = el('option', null, E.formatDate(iso, f.id) || f.example);
      o.value = f.id; fmtSel.appendChild(o);
    });
    fmtSel.value = ev.dateFormat;
    // initials: automatic from the names until typed over
    var auto = E.autoInitials(ev), ini = $('evInitials');
    setVal(ini, ev.initials || auto);
    ini.placeholder = auto || 'J & S';
    $('evInitialsAuto').hidden = !ev.initials;
    $('evInitialsAuto').textContent = auto ? 'Use ' + auto : 'Auto';
    $('evInitialsHint').textContent = ev.initials ? 'Custom initials. "Use ' + (auto || 'auto') + '" goes back to the automatic ones.' : 'Filled in from the names. Type to change them (e.g. "S & J" or "JS").';
    // hashtag suggestion
    var tag = E.suggestHashtag(ev), sg = $('evHashtagSuggest');
    $('evHashtag').placeholder = tag || '#YourHashtag';
    sg.hidden = !tag || tag === ev.hashtag;
    sg.textContent = 'Use ' + tag;
    // header preview, brand, favicon (event.js fills every [data-event] element on this page)
    E.apply(ev);
    var fav = 'data:image/svg+xml,' + encodeURIComponent(E.faviconSvg(ev, S.theme));
    $('evFavicon').style.backgroundImage = 'url("' + fav + '")';
    fitNote();
    var missing = !ev.partner1 || !ev.partner2 ? 'Add both names.' : !ev.date ? 'Add the wedding date.' : '';
    $('eventStatus').textContent = missing || (eventDirty() ? (Live ? 'Not published yet' : 'Not exported yet') : (Live ? 'Matches the live site' : 'Matches the published config.js'));
    $('eventStatus').classList.toggle('is-warn', !!missing);
  }

  document.querySelectorAll('#panel-event [data-ev]').forEach(function (n) {
    var key = n.getAttribute('data-ev');
    n.addEventListener('input', function () {
      eventLive(function (ev) {
        var v = n.value;
        if (key === 'hashtag') v = v.replace(/\s+/g, '');
        ev[key] = n.tagName === 'SELECT' ? v : v.replace(/^\s+/, '');
      });
    });
    n.addEventListener('change', function () {
      // tidy up when a field is finished (trim, "#" on the hashtag)
      var keepFocus = document.activeElement === n;
      S.event = E.normalize(S.event, {});
      if (keepFocus && n.tagName !== 'SELECT') n.value = S.event[key] || '';
      renderEvent(); save(); eventCommit();
    });
  });
  $('evInitials').addEventListener('input', function () {
    var v = $('evInitials').value.trim();
    eventLive(function (ev) { ev.initials = v && v !== E.autoInitials(ev) ? v : ''; });
  });
  $('evInitials').addEventListener('change', function () { eventCommit(); renderEvent(); });
  $('evInitials').addEventListener('blur', function () { if (!$('evInitials').value.trim()) { $('evInitials').value = E.initials(S.event); } });
  $('evInitialsAuto').addEventListener('click', function () {
    pushHistory(); S.event.initials = ''; $('evInitials').value = E.autoInitials(S.event); renderEvent(); save();
    $('evInitials').focus();
  });
  $('evHashtagSuggest').addEventListener('click', function () {
    pushHistory(); S.event.hashtag = E.suggestHashtag(S.event); $('evHashtag').value = S.event.hashtag; renderEvent(); save();
  });

  /* ---------- Files written from the event: config.js, index.html, favicon.svg ---------- */
  function q(s) { return JSON.stringify(String(s == null ? '' : s)); }
  function eventBlock(ev, indent) {
    var i = indent || '  ', j = i + '  ';
    var rows = [
      ['partner1: ' + q(ev.partner1) + ','],
      ['partner2: ' + q(ev.partner2) + ','],
      ['separator: ' + q(ev.separator) + ',', '"&", "and" or "+"'],
      ['initials: ' + q(ev.initials) + ',', 'monogram; "" = automatic from the names (' + (E.autoInitials(ev) || 'e.g. "J & S"') + ')'],
      ['date: ' + q(ev.date) + ',', 'YYYY-MM-DD'],
      ['dateFormat: ' + q(ev.dateFormat) + ',', '"long" = ' + E.formatDate(ev.date || todayIso(), 'long') + ' · "numeric" = ' + E.formatDate(ev.date || todayIso(), 'numeric') + ' · "filipino" = ' + E.formatDate(ev.date || todayIso(), 'filipino')],
      ['time: ' + q(ev.time) + ',', 'ceremony time, 24h "15:30" (optional)'],
      ['venue: ' + q(ev.venue) + ',', 'venue name (optional)'],
      ['location: ' + q(ev.location) + ',', 'city / location, shown after the date'],
      ['hashtag: ' + q(ev.hashtag) + ',', 'e.g. "#NamesForever" (optional)'],
      ['welcome: ' + q(ev.welcome), 'short welcome message under the header (optional)']
    ];
    return i + 'event: {\n' + rows.map(function (r) {
      var line = j + r[0];
      return r[1] ? line + new Array(Math.max(2, 35 - line.length)).join(' ') + '// ' + r[1] : line;
    }).join('\n') + '\n' + i + '},';
  }
  // config.js as published, with the theme id and the event details swapped in. Comments and everything else stay as they are.
  function buildConfigJs() {
    var src = configWithTheme(S.theme.id);
    if (!src) return null;
    var ev = E.normalize(S.event, {});
    var re = /\n([ \t]*)event:\s*\{[\s\S]*?\n\1\},?/;
    if (re.test(src)) return src.replace(re, function (m, ind) { return '\n' + eventBlock(ev, ind); });
    // older config.js: names / initials / date / venue at the top level become the event block
    var out = src.replace(/\n[ \t]*(names|initials|date|venue):\s*(["'])[^\n]*?\2\s*,?[^\n]*/g, '');
    return out.replace(/(window\.SEAT_CONFIG\s*=\s*\{[^\n]*\n)/, function (m) { return m + eventBlock(ev, '  ') + '\n\n'; });
  }
  function buildIndexHtml() { return S.indexText ? E.bakeHtml(S.indexText, E.normalize(S.event, {}), CFG.siteUrl) : null; }

  // opts: { config, index, favicon, delay, announce }. Returns the names of the files downloaded.
  function exportEventFiles(opts) {
    opts = opts || {};
    var gap = opts.delay || 350, t = 0, done = [];
    function later(fn) { setTimeout(fn, t); t += gap; }
    var cfg = opts.config !== false ? buildConfigJs() : null;
    if (cfg) { later(function () { download('config.js', cfg, 'text/javascript'); }); done.push('config.js'); }
    var html = opts.index !== false ? buildIndexHtml() : null;
    if (html) { later(function () { download('index.html', html, 'text/html'); }); done.push('index.html'); }
    if (opts.favicon !== false) { var svg = E.faviconSvg(S.event, S.theme); later(function () { download('favicon.svg', svg, 'image/svg+xml'); }); done.push('favicon.svg'); }
    return done;
  }
  $('exportEventBtn').addEventListener('click', function () {
    var done = exportEventFiles({});
    var miss = [];
    if (done.indexOf('config.js') < 0) miss.push('config.js could not be read, so copy the details into its event block yourself');
    if (done.indexOf('index.html') < 0) miss.push('index.html could not be read, so the link-preview text was not updated');
    banner('Exported ' + done.join(', ') + '. Put config.js and index.html in the project folder and favicon.svg in its assets folder, then redeploy.' +
      (miss.length ? ' Note: ' + miss.join('; ') + '.' : '') + ' New names on the link-preview picture: see README, step 6.');
    setStatus('Event files exported at ' + time());
  });

  /* ======================= Tabs & preview ======================= */
  var tabs = ['event', 'layout', 'guests', 'theme', 'pdf', 'preview'];
  function showTab(name) {
    document.body.setAttribute('data-tab', name);
    tabs.forEach(function (t) {
      var b = $('tab-' + t), on = t === name;
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
    $('panel-event').hidden = name !== 'event';
    $('panel-layout').hidden = name !== 'layout';
    $('panel-guests').hidden = name !== 'guests';
    $('panel-theme').hidden = name !== 'theme';
    $('panel-pdf').hidden = name !== 'pdf';
    if (name === 'pdf') window.dispatchEvent(new Event('pdftab'));
    if (name === 'theme') loadPresetFonts();
    if (name === 'layout') requestAnimationFrame(function () { renderCanvas(); if (!S.fitted) fitZoom(); });
    if (name === 'event') { E.fitAll(); fitNote(); }
  }
  tabs.forEach(function (t, i) {
    var b = $('tab-' + t);
    b.addEventListener('click', function () { showTab(t); });
    b.addEventListener('keydown', function (e) {
      var vis = tabs.filter(function (x) { return getComputedStyle($('tab-' + x)).display !== 'none'; });
      var k = vis.indexOf(t);
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        var nt = vis[(k + (e.key === 'ArrowRight' ? 1 : -1) + vis.length) % vis.length];
        showTab(nt); $('tab-' + nt).focus();
      }
    });
    void i;
  });
  window.matchMedia('(min-width: 1100px)').addEventListener('change', function (e) {
    if (e.matches && document.body.getAttribute('data-tab') === 'preview') showTab('event');
  });
  $('previewReload').addEventListener('click', function () { setPreviewView(previewView); });

  // for the Export PDF tab (admin-pdf.js): the current draft, and the download helper
  window.SeatEditor = {
    data: function () {
      var here = location.origin && location.origin !== 'null' ? location.origin + location.pathname.replace(/admin(\.html)?$/, '') : '';
      return { layout: S.layout, guests: S.guests, theme: S.theme, event: S.event, siteUrl: CFG.siteUrl || here };
    },
    download: download
  };

  gate();
})();
