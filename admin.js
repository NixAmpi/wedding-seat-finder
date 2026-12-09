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
  var TYPE_NAMES = { round: 'Round table', long: 'Long table', rect: 'VIP table', stage: 'Stage', dancefloor: 'Dance floor', aisle: 'Aisle', label: 'Label' };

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
    selected: null, zoom: 1, snap: true, grid: 10,
    history: [], future: [],
    sort: 'name', q: '', newIdx: -1,
    theme: window.Theme.normalize(window.Theme.DEFAULT), themes: [], publishedIds: [], configText: '', publishedThemeKey: '',
    event: E.normalize(CFG.event, CFG), publishedEventKey: '', indexText: '', fitted: false
  };
  function getObj(id) { for (var i = 0; i < S.layout.objects.length; i++) if (S.layout.objects[i].id === id) return S.layout.objects[i]; return null; }
  function seatables() { return S.layout.objects.filter(function (o) { return SEATABLE[o.type]; }); }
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
  function snapshot() { return JSON.stringify({ layout: S.layout, guests: S.guests, selected: S.selected, theme: S.theme, themes: S.themes, event: S.event }); }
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
    if (d.selected !== undefined) S.selected = d.selected;
    if (S.selected && !getObj(S.selected)) S.selected = null;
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

  /* ======================= Rendering ======================= */
  var stage = $('canvasStage'), wrap = $('canvasWrap');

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

  function renderCanvas() {
    var L = S.layout, W = L.canvas.width, H = L.canvas.height, z = S.zoom;
    stage.style.width = W * z + 'px';
    stage.style.height = H * z + 'px';
    stage.style.setProperty('--grid', S.grid * z + 'px');
    stage.classList.toggle('show-grid', S.snap);
    var counts = guestCounts(), overlay = '';
    seatables().forEach(function (o) {
      var b = P.bbox(o), n = counts[o.id] || 0, over = o.seats && n > o.seats;
      overlay += '<text class="ed-count' + (over ? ' is-over' : '') + '" x="' + round1(b.x + b.w / 2) + '" y="' + round1(b.y + b.h + 7) + '">' + n + '/' + (o.seats || 0) + '</text>';
    });
    var sel = S.selected && getObj(S.selected);
    if (sel) {
      var bb = P.bbox(sel);
      overlay += '<rect class="ed-sel" x="' + round1(bb.x - 3) + '" y="' + round1(bb.y - 3) + '" width="' + round1(bb.w + 6) + '" height="' + round1(bb.h + 6) + '" rx="4"/>';
      var hp = handlePos(sel);
      if (hp) overlay += '<rect class="ed-handle" data-handle="1" x="' + round1(hp.x - 5) + '" y="' + round1(hp.y - 5) + '" width="10" height="10" rx="2"/>';
    }
    stage.innerHTML = P.render(L, { editor: true }).replace('</svg>', overlay + '</svg>');
    seatables().forEach(function (o) {
      if (o.seats && (counts[o.id] || 0) > o.seats) {
        var g = stage.querySelector('[data-id="' + CSS.escape(o.id) + '"]');
        if (g) g.classList.add('ed-over');
      }
    });
    $('zoomLevel').textContent = Math.round(z * 100) + '%';
  }
  function handlePos(o) {
    if (o.type === 'round') return { x: o.x + o.r * .7071, y: o.y + o.r * .7071 };
    if (o.type === 'aisle') return { x: o.x, y: o.y + o.h };
    if (o.type === 'label') return null;
    return { x: o.x + o.w, y: o.y + o.h };
  }

  /* ---------- Inspector ---------- */
  var ins = $('inspector');

  function field(label, key, value, opts) {
    opts = opts || {};
    var wrapEl = el('label', 'ins-field' + (opts.full ? ' full' : ''));
    wrapEl.appendChild(document.createTextNode(label));
    var inp = el('input', 'ins-input');
    inp.type = opts.type || 'number';
    if (inp.type === 'number') { inp.step = opts.step || '1'; if (opts.min != null) inp.min = opts.min; inputmode(inp); }
    inp.value = value;
    inp.setAttribute('data-key', key);
    wrapEl.appendChild(inp);
    return wrapEl;
  }
  function inputmode(inp) { inp.inputMode = 'decimal'; }

  function renderInspector() {
    ins.textContent = '';
    var o = S.selected && getObj(S.selected);
    var counts = guestCounts();
    if (!o) {
      ins.appendChild(el('h2', 'ins-title', 'Venue'));
      ins.appendChild(el('p', 'ins-sub', 'Click an object to edit it, or drag it to move it.'));
      var g = el('div', 'ins-grid');
      g.appendChild(field('Canvas width', 'canvas.width', S.layout.canvas.width, { min: 120 }));
      g.appendChild(field('Canvas height', 'canvas.height', S.layout.canvas.height, { min: 120 }));
      g.appendChild(field('Grid size', 'grid', S.grid, { min: 2 }));
      var hint = el('p', 'ins-hint', 'Tip: with an object selected, arrow keys nudge it (Shift = 10px), Delete removes it, Ctrl+D duplicates it.');
      g.appendChild(hint);
      ins.appendChild(g);
    } else {
      ins.appendChild(el('h2', 'ins-title', o.type === 'aisle' ? 'Aisle' : P.displayLabel(o)));
      ins.appendChild(el('p', 'ins-sub', TYPE_NAMES[o.type]));
      var grid = el('div', 'ins-grid');
      if (o.type !== 'aisle') grid.appendChild(field(o.type === 'label' ? 'Text' : 'Label', 'label', o.label, { type: 'text', full: true }));
      grid.appendChild(field(SEATABLE[o.type] ? 'ID (used in guests.json)' : 'ID', 'id', o.id, { type: 'text', full: true }));
      if (SEATABLE[o.type]) grid.appendChild(el('p', 'ins-hint', isNum(o.id) && o.id === String(o.label) ? 'The ID follows the label for numbered tables.' : 'Guests are matched to this ID (or the label).'));
      grid.appendChild(field(o.type === 'round' || o.type === 'label' ? 'Centre X' : 'X', 'x', round1(o.x)));
      grid.appendChild(field(o.type === 'round' || o.type === 'label' ? 'Centre Y' : 'Y', 'y', round1(o.y)));
      if (o.type === 'round') grid.appendChild(field('Radius', 'r', o.r, { min: 8 }));
      if (o.w != null) { grid.appendChild(field('Width', 'w', o.w, { min: 6 })); grid.appendChild(field('Height', 'h', o.h, { min: 6 })); }
      if (o.type === 'aisle') grid.appendChild(field('Length', 'h', o.h, { min: 10 }));
      if (o.type === 'label') grid.appendChild(field('Text size', 'size', o.size || 8.5, { min: 5, step: '0.5' }));
      if (SEATABLE[o.type]) grid.appendChild(field('Seats', 'seats', o.seats, { min: 0 }));
      ins.appendChild(grid);

      if (SEATABLE[o.type]) {
        var n = counts[o.id] || 0, over = o.seats && n > o.seats;
        var st = el('div', 'ins-stat' + (over ? ' is-over' : ''));
        st.appendChild(el('strong', null, n + ' of ' + o.seats + ' seats taken'));
        if (over) st.appendChild(el('div', 'danger', 'Over capacity by ' + (n - o.seats) + '.'));
        var names = S.guests.filter(function (g) { var f = P.findObject(S.layout, g.table); return f && f.id === o.id; }).map(function (g) { return g.name || '(no name)'; });
        if (names.length) {
          var ul = el('ul');
          names.slice(0, 12).forEach(function (nm) { ul.appendChild(el('li', null, nm)); });
          if (names.length > 12) ul.appendChild(el('li', null, '+' + (names.length - 12) + ' more'));
          st.appendChild(ul);
        }
        ins.appendChild(st);
      }
      var act = el('div', 'ins-actions');
      var dup = el('button', 'btn btn-ghost btn-sm', 'Duplicate'); dup.type = 'button'; dup.addEventListener('click', duplicateSelected);
      var del = el('button', 'btn btn-ghost btn-sm danger', 'Delete'); del.type = 'button'; del.addEventListener('click', deleteSelected);
      act.append(dup, del);
      ins.appendChild(act);
    }

    // Object list: lets keyboard users pick anything on the canvas.
    var sec = el('div', 'ins-section');
    sec.appendChild(el('h3', null, 'Objects (' + S.layout.objects.length + ')'));
    var list = el('ul', 'obj-list');
    S.layout.objects.forEach(function (ob) {
      var li = el('li'), b = el('button');
      b.type = 'button';
      if (ob.id === S.selected) b.setAttribute('aria-current', 'true');
      b.appendChild(el('span', null, ob.type === 'aisle' ? 'Aisle (' + ob.id + ')' : P.displayLabel(ob)));
      var meta = TYPE_NAMES[ob.type];
      var over = false;
      if (SEATABLE[ob.type]) { var c = counts[ob.id] || 0; meta = c + '/' + ob.seats; over = ob.seats && c > ob.seats; }
      b.appendChild(el('span', 'meta' + (over ? ' is-over' : ''), meta));
      b.addEventListener('click', function () { select(ob.id); wrap.focus({ preventScroll: true }); });
      li.appendChild(b);
      list.appendChild(li);
    });
    sec.appendChild(list);
    ins.appendChild(sec);
  }

  ins.addEventListener('change', function (e) {
    var inp = e.target.closest('[data-key]');
    if (!inp) return;
    var key = inp.getAttribute('data-key'), raw = inp.value;
    if (key === 'canvas.width' || key === 'canvas.height') {
      var v = Math.max(120, Math.round(parseFloat(raw) || 0));
      change(function () { S.layout.canvas[key.split('.')[1]] = v; });
      return;
    }
    if (key === 'grid') { S.grid = Math.max(2, Math.round(parseFloat(raw) || 10)); renderCanvas(); return; }
    var o = getObj(S.selected);
    if (!o) return;
    if (key === 'id') {
      var nid = raw.trim();
      if (!nid || (nid !== o.id && getObj(nid))) {
        inp.classList.add('is-invalid');
        setStatus(nid ? 'Another object already uses the ID "' + nid + '".' : 'The ID cannot be empty.');
        return;
      }
      change(function () { renameId(o, nid); });
      return;
    }
    if (key === 'label') {
      var nl = raw.trim() || o.label;
      change(function () {
        var follow = SEATABLE[o.type] && o.id === String(o.label) && !getObj(nl);
        o.label = nl;
        if (follow && nl !== o.id) renameId(o, nl);
      });
      return;
    }
    var num = parseFloat(raw);
    if (!isFinite(num)) { renderInspector(); return; }
    change(function () {
      if (key === 'seats') o.seats = Math.max(0, Math.round(num));
      else if (key === 'r') o.r = Math.max(8, num);
      else if (key === 'w' || key === 'h') o[key] = Math.max(key === 'h' && o.type === 'aisle' ? 10 : 6, num);
      else if (key === 'size') o.size = Math.max(5, num);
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
    if (S.selected === old) S.selected = nid;
  }

  /* ---------- Selection & editing ---------- */
  function select(id) {
    S.selected = id;
    renderCanvas();
    renderInspector();
  }
  function snapV(v) { return S.snap ? Math.round(v / S.grid) * S.grid : round1(v); }

  function nextNumber() {
    var max = 0;
    S.layout.objects.forEach(function (o) {
      if (!SEATABLE[o.type]) return;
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

  function viewCentre() {
    var z = S.zoom, L = S.layout;
    var cx = (wrap.scrollLeft + wrap.clientWidth / 2 - stage.offsetLeft) / z;
    var cy = (wrap.scrollTop + wrap.clientHeight / 2 - stage.offsetTop) / z;
    return { x: clamp(cx, 30, L.canvas.width - 30), y: clamp(cy, 30, L.canvas.height - 30) };
  }

  function addObject(type) {
    var d = P.DEFAULTS[type], c = viewCentre(), o = { type: type };
    if (type === 'round' || type === 'long') { o.id = nextNumber(); o.label = o.id; }
    else if (type === 'rect') { o.label = nextVip(); o.id = o.label; }
    else if (type === 'aisle') { o.id = uniqueId('aisle'); }
    else { o.label = d.label; o.id = uniqueId(type === 'dancefloor' ? 'dance' : type); }
    if (type === 'round') { o.r = d.r; o.seats = d.seats; o.x = snapV(c.x); o.y = snapV(c.y); }
    else if (type === 'aisle') { o.h = d.h; o.x = snapV(c.x); o.y = snapV(c.y - d.h / 2); }
    else if (type === 'label') { o.x = snapV(c.x); o.y = snapV(c.y); }
    else { o.w = d.w; o.h = d.h; o.x = snapV(c.x - d.w / 2); o.y = snapV(c.y - d.h / 2); if (SEATABLE[type]) o.seats = d.seats; }
    // nudge so repeated adds don't stack exactly
    while (S.layout.objects.some(function (p) { return p.x === o.x && p.y === o.y; })) { o.x += S.grid * 2; o.y += S.grid * 2; }
    change(function () { S.layout.objects.push(o); S.selected = o.id; });
    setStatus('Added ' + TYPE_NAMES[type].toLowerCase() + (o.label && SEATABLE[type] ? ' "' + P.displayLabel(o) + '"' : ''));
    wrap.focus({ preventScroll: true });
  }
  function duplicateSelected() {
    var o = getObj(S.selected);
    if (!o) return;
    var c = JSON.parse(JSON.stringify(o));
    if (SEATABLE[o.type] && isNum(o.label)) { c.id = nextNumber(); c.label = c.id; }
    else if (o.type === 'rect' && /^VIP /.test(o.label)) { c.label = nextVip(); c.id = c.label; }
    else c.id = uniqueId(o.id.replace(/\d+$/, '') || o.type);
    c.x = o.x + S.grid * 2; c.y = o.y + S.grid * 2;
    change(function () { S.layout.objects.push(c); S.selected = c.id; });
    setStatus('Duplicated as "' + P.displayLabel(c) + '"');
  }
  function deleteSelected() {
    var o = getObj(S.selected);
    if (!o) return;
    var n = guestCounts()[o.id] || 0;
    change(function () {
      S.layout.objects = S.layout.objects.filter(function (p) { return p !== o; });
      S.selected = null;
    });
    setStatus('Deleted ' + (o.type === 'aisle' ? 'aisle' : '"' + P.displayLabel(o) + '"') + (n ? ' · ' + n + ' guests now have no table (see Guests tab)' : '') + ' · Ctrl+Z to undo');
  }

  /* ---------- Drag, resize, select on the canvas ---------- */
  var drag = null;
  function svgPoint(e) {
    var r = stage.getBoundingClientRect();
    return { x: (e.clientX - r.left) / S.zoom, y: (e.clientY - r.top) / S.zoom };
  }
  stage.addEventListener('pointerdown', function (e) {
    if (e.button && e.button !== 0) return;
    var handle = e.target.closest('[data-handle]');
    var g = e.target.closest('[data-id]');
    var p = svgPoint(e);
    if (handle && S.selected) {
      var so = getObj(S.selected);
      drag = { mode: 'resize', o: so, p0: p, start: JSON.parse(JSON.stringify(so)), moved: false };
    } else if (g) {
      var id = g.getAttribute('data-id');
      if (id !== S.selected) select(id);
      var o = getObj(id);
      drag = { mode: 'move', o: o, p0: p, start: { x: o.x, y: o.y }, moved: false };
    } else {
      if (S.selected) select(null);
      return;
    }
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    wrap.focus({ preventScroll: true });
    e.preventDefault();
  });
  stage.addEventListener('pointermove', function (e) {
    if (!drag) return;
    var p = svgPoint(e), dx = p.x - drag.p0.x, dy = p.y - drag.p0.y;
    if (!drag.moved && Math.hypot(dx, dy) * S.zoom < 3) return;
    if (!drag.moved) { pushHistory(); drag.moved = true; stage.classList.add('is-dragging'); }
    var o = drag.o, s = drag.start, W = S.layout.canvas.width, H = S.layout.canvas.height;
    if (drag.mode === 'move') {
      o.x = clamp(snapV(s.x + dx), -20, W + 20);
      o.y = clamp(snapV(s.y + dy), -20, H + 20);
    } else {
      if (o.type === 'round') o.r = Math.max(8, S.snap ? Math.round((s.r + (dx + dy) / Math.SQRT2) / 2) * 2 : round1(s.r + (dx + dy) / Math.SQRT2));
      else if (o.type === 'aisle') o.h = Math.max(10, snapV(s.h + dy));
      else { o.w = Math.max(6, snapV(s.w + dx)); o.h = Math.max(6, snapV(s.h + dy)); }
    }
    renderCanvas();
    syncInspectorNumbers(o);
  });
  function endDrag() {
    if (!drag) return;
    var moved = drag.moved;
    drag = null;
    stage.classList.remove('is-dragging');
    if (moved) { renderAll(); save(); }
  }
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);

  function syncInspectorNumbers(o) {
    ['x', 'y', 'r', 'w', 'h'].forEach(function (k) {
      var inp = ins.querySelector('[data-key="' + k + '"]');
      if (inp && o[k] != null && document.activeElement !== inp) inp.value = round1(o[k]);
    });
  }

  // Keyboard on the canvas
  wrap.addEventListener('keydown', function (e) {
    var o = S.selected && getObj(S.selected);
    var step = e.shiftKey ? 10 : (S.snap ? S.grid : 1);
    var mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (mv && o) {
      e.preventDefault();
      change(function () { o.x = round1(o.x + mv[0]); o.y = round1(o.y + mv[1]); }, 'keepInspector');
      syncInspectorNumbers(o);
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && o) {
      e.preventDefault(); deleteSelected();
    } else if (e.key === 'Escape' && o) {
      select(null);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && o) {
      e.preventDefault(); duplicateSelected();
    }
  });
  // Global undo / redo (leave text fields their own native undo)
  document.addEventListener('keydown', function (e) {
    if (!(e.ctrlKey || e.metaKey)) return;
    var t = e.target, typing = t && (t.tagName === 'INPUT' && !/^(checkbox|radio|button)$/.test(t.type) || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
    if (typing || $('app').hidden) return;
    var k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); redo(); }
  });

  /* ---------- Zoom ---------- */
  function setZoom(z, keepCentre) {
    var c = keepCentre ? viewCentre() : null;
    S.zoom = clamp(Math.round(z * 100) / 100, .25, 4);
    renderCanvas();
    if (c) {
      wrap.scrollLeft = c.x * S.zoom + stage.offsetLeft - wrap.clientWidth / 2;
      wrap.scrollTop = c.y * S.zoom + stage.offsetTop - wrap.clientHeight / 2;
    }
  }
  function fitZoom() {
    var L = S.layout;
    var pad = 2 * (parseFloat(getComputedStyle(wrap).paddingLeft) || 24);
    if (!wrap.clientWidth) { S.fitted = false; return; } // layout tab hidden: fit when it is first shown
    var z = Math.min((wrap.clientWidth - pad) / L.canvas.width, (wrap.clientHeight - pad) / L.canvas.height);
    setZoom(isFinite(z) && z > 0 ? z : 1);
    S.fitted = true;
  }
  $('zoomInBtn').addEventListener('click', function () { setZoom(S.zoom * 1.25, true); });
  $('zoomOutBtn').addEventListener('click', function () { setZoom(S.zoom / 1.25, true); });
  $('zoomFitBtn').addEventListener('click', fitZoom);
  wrap.addEventListener('wheel', function (e) {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    setZoom(S.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), true);
  }, { passive: false });

  $('snapToggle').addEventListener('change', function (e) { S.snap = e.target.checked; renderCanvas(); });
  $('undoBtn').addEventListener('click', undo);
  $('redoBtn').addEventListener('click', redo);
  document.querySelectorAll('[data-add]').forEach(function (b) { b.addEventListener('click', function () { addObject(b.getAttribute('data-add')); }); });

  /* ---------- Auto-arrange ---------- */
  function tableOrder(a, b) {
    var na = isNum(a.label), nb = isNum(b.label);
    if (na && nb) return parseInt(a.label, 10) - parseInt(b.label, 10);
    if (na !== nb) return na ? -1 : 1;
    return String(a.label).localeCompare(String(b.label));
  }
  function arrange(kind) {
    var L = S.layout, W = L.canvas.width;
    var tables = L.objects.filter(function (o) { return o.type === 'round' || o.type === 'long'; }).sort(tableOrder);
    if (!tables.length) { setStatus('Add some round or long tables first.'); return; }
    change(function () {
      var H = L.canvas.height;
      var blockers = L.objects.filter(function (o) { return o.type === 'stage' || o.type === 'dancefloor' || o.type === 'rect'; });
      var top = blockers.length ? Math.max.apply(null, blockers.map(function (o) { var b = P.bbox(o); return b.y + b.h; })) + 18 : 24;
      var bottomLabels = L.objects.filter(function (o) { return o.type === 'label' && o.y > H * .7; });
      var bottom = bottomLabels.length ? Math.min.apply(null, bottomLabels.map(function (o) { return o.y; })) - 18 : H - 24;
      var left = 14, right = W - 14, n = tables.length;
      var fw = 0, fh = 0;
      tables.forEach(function (t) { var b = P.bbox(t); fw = Math.max(fw, b.w); fh = Math.max(fh, b.h + 10); });
      var pts = [], need;

      function grow(neededHeight) { // make the canvas taller if the tables don't fit
        var extra = Math.ceil(neededHeight - (bottom - top));
        if (extra <= 0) return;
        L.canvas.height += extra;
        bottomLabels.forEach(function (o) { o.y += extra; });
        L.objects.forEach(function (o) { if (o.type === 'aisle' && o.y + o.h >= bottom - 30) o.h += extra; });
        bottom += extra;
      }

      if (kind === 'zigzag') {
        var lc = Math.ceil(n / 2), rows = lc;
        need = fh + (rows - 1) * fh * .56;
        grow(need);
        var step = rows > 1 ? (bottom - top - fh) / (rows - 1) : 0;
        var lo = left + fw / 2, li = Math.min(lo + fw * 1.05, W / 2 - fw * .62);
        var ro = right - fw / 2, ri = Math.max(ro - fw * 1.05, W / 2 + fw * .62);
        tables.forEach(function (t, i) {
          var side = i < lc ? 0 : 1, k = side ? i - lc : i;
          var x = side ? (k % 2 ? ri : ro) : (k % 2 ? li : lo);
          pts.push({ x: x, y: top + fh / 2 + k * step });
        });
      } else if (kind === 'grid') {
        var avW = right - left;
        var cols = Math.max(1, Math.min(n, Math.floor(avW / (fw * 1.08))));
        var rws = Math.ceil(n / cols);
        cols = Math.ceil(n / rws);
        grow(rws * fh * 1.04);
        var cw = avW / cols, ch = (bottom - top) / rws;
        tables.forEach(function (t, i) {
          var r = Math.floor(i / cols), c = i % cols;
          var inRow = r === rws - 1 ? n - r * cols : cols; // centre a short last row
          var off = (cols - inRow) * cw / 2;
          pts.push({ x: left + off + cw * (c + .5), y: top + ch * (r + .5) });
        });
      } else { // U-shape: down the left, across the bottom, up the right
        var xL = left + fw / 2, xR = right - fw / 2;
        var yT = top + fh / 2;
        var yB = bottom - fh / 2;
        var T = 2 * (yB - yT) + (xR - xL);
        var minT = (n - 1) * Math.max(fw, fh) * 1.05;
        if (T < minT) { grow((bottom - top) + (minT - T) / 2); yB = bottom - fh / 2; T = 2 * (yB - yT) + (xR - xL); }
        var sideL = yB - yT;
        tables.forEach(function (t, i) {
          var s = n > 1 ? T * i / (n - 1) : T / 2;
          if (s <= sideL) pts.push({ x: xL, y: yT + s });
          else if (s <= sideL + (xR - xL)) pts.push({ x: xL + (s - sideL), y: yB });
          else pts.push({ x: xR, y: yB - (s - sideL - (xR - xL)) });
        });
      }
      tables.forEach(function (t, i) {
        var p = pts[i];
        if (t.type === 'round') { t.x = snapV(p.x); t.y = snapV(p.y); }
        else { t.x = snapV(p.x - t.w / 2); t.y = snapV(p.y - t.h / 2); }
      });
    });
    setStatus('Arranged ' + tables.length + ' tables · Ctrl+Z to undo');
    requestAnimationFrame(fitZoom);
  }
  document.querySelectorAll('[data-arrange]').forEach(function (b) { b.addEventListener('click', function () { arrange(b.getAttribute('data-arrange')); }); });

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
  var KEYS = ['id', 'type', 'label', 'x', 'y', 'w', 'h', 'r', 'seats', 'size'];
  function layoutJSON(L) {
    L = L || S.layout;
    var objs = L.objects.map(function (o) {
      var c = {};
      KEYS.forEach(function (k) {
        if (o[k] == null) return;
        if (k === 'label' && o.type === 'aisle') return;
        c[k] = typeof o[k] === 'number' ? round1(o[k]) : o[k];
      });
      return '    ' + JSON.stringify(c).replace(/,"/g, ', "').replace(/":/g, '": ').replace(/^\{/, '{ ').replace(/\}$/, ' }');
    });
    return '{\n  "canvas": { "width": ' + L.canvas.width + ', "height": ' + L.canvas.height + ' },\n  "objects": [\n' + objs.join(',\n') + '\n  ]\n}\n';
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

  $('publishBtn').addEventListener('click', function () {
    if (!Live) return;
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
    var tables = P.normalizeLayout(d.layout || {}).objects.filter(function (o) { return SEATABLE[o.type]; }).length;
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
      S.selected = null; S.newIdx = -1;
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
          if (newLayout) { S.layout = newLayout; S.selected = null; }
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
      S.selected = null; S.newIdx = -1;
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
