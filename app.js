/* Find your Seat: vanilla JS, no dependencies. Settings live in config.js. */
(function () {
  'use strict';

  /* ======================= Config ======================= */
  var DEFAULTS = {
    names: '', initials: '', date: '', venue: '',
    guestsFile: 'guests.json',
    layoutFile: 'layout.json',
    darkMode: true, confetti: true, haptics: true,
    contact: {}
  };
  var USER = window.SEAT_CONFIG || {};
  var CFG = Object.assign({}, DEFAULTS, USER);
  var HELP_KEY = 'findYourSeat.helpSeen.v2';
  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  var mobileSheet = window.matchMedia('(max-width: 639px)');
  var Plan = window.SeatPlan;
  // index.html?preview=1 is the live preview inside admin.html: it shows the editor's unsaved draft.
  var PREVIEW = /[?&]preview=1\b/.test(location.search);

  /* ======================= Helpers ======================= */
  var $ = function (id) { return document.getElementById(id); };
  var MARKS = /[̀-ͯ]/g;
  function fold(s) { return String(s == null ? '' : s).normalize('NFD').replace(MARKS, '').toLowerCase(); }
  function norm(s) { return fold(s).replace(/[^a-z0-9]+/g, ' ').trim(); }
  function tokens(q) { return norm(q).split(' ').filter(Boolean); }
  function isNumericTable(t) { return /^\d+$/.test(String(t).trim()); }
  // Display name of a guest's table, e.g. "Table 3" or "VIP A" (uses the layout's label when it can).
  function tableLabel(g) {
    if (g && g.obj) return Plan.displayLabel(g.obj);
    var t = String(g && g.table != null ? g.table : g).trim();
    return isNumericTable(t) ? 'Table ' + t : t;
  }
  function objLabel(id) {
    var o = state.objById[id];
    return o ? Plan.displayLabel(o) : (isNumericTable(id) ? 'Table ' + id : String(id));
  }
  function firstName(n) { return String(n).trim().split(/\s+/)[0]; }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function storageGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function storageSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }

  // Levenshtein distance with an early exit once it exceeds `max`.
  function lev(a, b, max) {
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > max) return max + 1;
    var prev = [], cur = [], i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur = [i];
      var rowMin = i;
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < rowMin) rowMin = cur[j];
      }
      if (rowMin > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }

  // Bold the part of `text` matching the longest typed word (accent-insensitive).
  function highlightInto(node, text, query) {
    node.textContent = '';
    var t = tokens(query).sort(function (a, b) { return b.length - a.length; })[0];
    if (!t) { node.textContent = text; return; }
    var folded = '', map = [];
    for (var i = 0; i < text.length; i++) {
      var f = fold(text[i]);
      for (var j = 0; j < f.length; j++) { folded += f[j]; map.push(i); }
    }
    var idx = folded.indexOf(t);
    if (idx < 0) { node.textContent = text; return; }
    var s = map[idx], e = map[idx + t.length - 1] + 1;
    node.append(text.slice(0, s), el('mark', null, text.slice(s, e)), text.slice(e));
  }

  /* ======================= Theme & text ======================= */
  (function applyConfig() {

    // Names, date, venue, title and favicon come from config.js (event) via event.js.

    var c = CFG.contact || {};
    if (c.headline) $('contactTitle').textContent = c.headline;
    $('contactMessage').textContent = c.message || '';
    if (c.messengerUrl) { $('contactMessenger').href = c.messengerUrl; $('contactMessenger').hidden = false; }
    if (c.email) { $('contactEmail').href = 'mailto:' + c.email; $('contactEmail').hidden = false; }
  })();

  /* ======================= Data ======================= */
  var state = {
    guests: [], byTable: {}, layout: Plan.normalizeLayout({}), objById: {},
    loaded: false, current: null, matches: [], fuzzy: false, active: -1, busy: false
  };

  function getJSON(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(url + ': HTTP ' + r.status);
      return r.json();
    });
  }
  function readDraft() {
    try { return JSON.parse(localStorage.getItem(Plan.DRAFT_KEY) || 'null'); } catch (e) { return null; }
  }

  // Build the in-memory model: each guest is linked to its layout object (matched by id, then label).
  function setData(rawGuests, rawLayout) {
    state.layout = Plan.normalizeLayout(rawLayout);
    state.objById = {};
    state.layout.objects.forEach(function (o) { if (Plan.SEATABLE[o.type]) state.objById[o.id] = o; });
    state.guests = (Array.isArray(rawGuests) ? rawGuests : [])
      .filter(function (g) { return g && g.name && g.table != null && String(g.table).trim(); })
      .map(function (g) {
        var name = String(g.name).trim(), key = norm(name), table = String(g.table).trim();
        var obj = Plan.findObject(state.layout, table);
        return { name: name, table: table, obj: obj, tableId: obj ? obj.id : 'raw:' + norm(table), key: key, words: key.split(' ') };
      })
      .sort(function (a, b) { return a.name.localeCompare(b.name); });
    state.byTable = {};
    state.guests.forEach(function (g) { (state.byTable[g.tableId] = state.byTable[g.tableId] || []).push(g); });
    state.loaded = true;
    if (state.current) {
      state.current = state.guests.filter(function (g) { return g.key === state.current.key; })[0] || null;
    }
    renderGuestList();
  }

  function loadData() {
    var draft = PREVIEW ? readDraft() : null;
    if (draft && draft.layout && draft.guests) { setData(draft.guests, draft.layout); return Promise.resolve(); }
    // Published through the editor (live.js, Supabase); the JSON files are the fallback.
    var Live = window.SeatLive;
    if (Live && Live.enabled) {
      if (Live.early && Live.early.guests && Live.early.layout) setData(Live.early.guests, Live.early.layout);
      return Live.ready.then(function (d) {
        if (d && d.guests && d.layout) { if (d !== Live.early) setData(d.guests, d.layout); }
        else if (!state.loaded) return loadFiles();
      });
    }
    return loadFiles();
  }
  function loadFiles() {
    return Promise.all([
      getJSON(CFG.guestsFile),
      getJSON(CFG.layoutFile).catch(function (err) { console.error('Could not load the seat plan layout:', err); return {}; })
    ])
      .then(function (r) { setData(r[0], r[1]); })
      .catch(function (err) {
        console.error('Could not load guest list:', err);
        setMsg('The guest list could not be loaded. Please refresh, or ask our coordinator.', true);
      });
  }

  // 1) Every typed word appears somewhere in the name (any part, any case/accents).
  // 2) If nothing matches, fall back to typo tolerance per word: up to 2 edits for 5+ letters, 1 for 3-4.
  function search(q) {
    var toks = tokens(q);
    if (!toks.length) return { list: [], fuzzy: false };
    var full = toks.join(' '), exact = [];
    state.guests.forEach(function (g) {
      for (var i = 0; i < toks.length; i++) if (g.key.indexOf(toks[i]) < 0) return;
      var score = g.key === full ? 0 : g.key.indexOf(full) === 0 ? 1 : (' ' + g.key).indexOf(' ' + toks[0]) >= 0 ? 2 : 3;
      exact.push({ g: g, s: score });
    });
    if (exact.length) {
      exact.sort(function (a, b) { return a.s - b.s || a.g.name.localeCompare(b.g.name); });
      return { list: exact.map(function (o) { return o.g; }), fuzzy: false };
    }
    var fuzzy = [];
    state.guests.forEach(function (g) {
      var total = 0;
      for (var i = 0; i < toks.length; i++) {
        var t = toks[i], limit = t.length >= 5 ? 2 : t.length >= 3 ? 1 : 0, best = 99;
        for (var w = 0; w < g.words.length; w++) {
          var word = g.words[w];
          if (word.indexOf(t) >= 0) { best = 0; break; }
          if (!limit) continue;
          best = Math.min(best, lev(t, word, limit), lev(t, word.slice(0, t.length), limit));
        }
        if (best > limit) return;
        total += best;
      }
      fuzzy.push({ g: g, s: total });
    });
    fuzzy.sort(function (a, b) { return a.s - b.s || a.g.name.localeCompare(b.g.name); });
    return { list: fuzzy.map(function (o) { return o.g; }), fuzzy: true };
  }

  /* ======================= Search UI ======================= */
  var card = $('card');
  var form = $('searchForm');
  var input = $('nameInput');
  var list = $('suggestions');
  var clearBtn = $('clearBtn');
  var findBtn = $('findBtn');
  var msg = $('searchMsg');
  var combo = $('combo');

  function setMsg(text, isError) {
    msg.textContent = text || '';
    msg.classList.toggle('is-error', !!isError);
  }
  function openList() { list.hidden = false; input.setAttribute('aria-expanded', 'true'); }
  function closeList() {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    state.active = -1;
  }
  function options() { return list.querySelectorAll('[role="option"]'); }

  function renderSuggestions() {
    var q = input.value;
    clearBtn.hidden = !q;
    var res = search(q);
    state.matches = res.list.slice(0, 50);
    state.fuzzy = res.fuzzy;
    state.active = -1;
    list.textContent = '';
    if (!q.trim() || !state.matches.length ||
        (state.matches.length === 1 && state.matches[0].key === norm(q))) { closeList(); return; }
    if (res.fuzzy) {
      var hint = el('li', 'suggestion suggestion-fuzzy', 'Did you mean…');
      hint.setAttribute('role', 'presentation');
      list.appendChild(hint);
    }
    state.matches.forEach(function (g, i) {
      var li = el('li', 'suggestion');
      li.id = 'sug-' + i;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      var name = el('span', 'suggestion-name');
      if (res.fuzzy) name.textContent = g.name; else highlightInto(name, g.name, q);
      li.append(name, el('span', 'pill', tableLabel(g)));
      li.addEventListener('click', function () { choose(g); });
      list.appendChild(li);
    });
    list.scrollTop = 0;
    openList();
  }
  function setActive(i) {
    var opts = options();
    if (!opts.length) return;
    if (state.active >= 0 && opts[state.active]) {
      opts[state.active].classList.remove('is-active');
      opts[state.active].setAttribute('aria-selected', 'false');
    }
    state.active = (i + opts.length) % opts.length;
    var o = opts[state.active];
    o.classList.add('is-active');
    o.setAttribute('aria-selected', 'true');
    o.scrollIntoView({ block: 'nearest' });
    input.setAttribute('aria-activedescendant', o.id);
  }
  function choose(g) {
    input.value = g.name;
    clearBtn.hidden = false;
    closeList();
    setMsg('');
    if (mobileSheet.matches) input.blur(); // drop the phone keyboard so the button is visible
  }

  input.addEventListener('input', function () { setMsg(''); renderSuggestions(); });
  input.addEventListener('focus', function () { if (input.value.trim()) renderSuggestions(); });
  input.addEventListener('keydown', function (e) {
    var open = !list.hidden;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) renderSuggestions();
      setActive(state.active + 1);
    } else if (e.key === 'ArrowUp' && open) {
      e.preventDefault();
      setActive(state.active - 1);
    } else if (e.key === 'Enter' && open && state.active >= 0) {
      e.preventDefault();
      choose(state.matches[state.active]);
      findTable();
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      closeList();
    }
  });
  document.addEventListener('pointerdown', function (e) {
    if (!list.hidden && !combo.contains(e.target)) closeList();
  });
  clearBtn.addEventListener('click', function () {
    input.value = '';
    clearBtn.hidden = true;
    closeList();
    setMsg('');
    input.focus();
  });

  function shake() {
    combo.classList.remove('shake');
    void combo.offsetWidth;
    combo.classList.add('shake');
  }

  async function findTable() {
    if (state.busy) return;
    closeList();
    if (!state.loaded) { setMsg('The guest list is still loading. Please try again in a moment.'); return; }
    var q = norm(input.value);
    if (!q) { setMsg('Please type your name first.'); shake(); input.focus(); return; }

    state.busy = true;
    findBtn.classList.add('is-loading');
    findBtn.setAttribute('aria-busy', 'true');
    await wait(reducedMotion.matches ? 150 : 420);
    findBtn.classList.remove('is-loading');
    findBtn.removeAttribute('aria-busy');
    state.busy = false;

    var g = null;
    for (var i = 0; i < state.guests.length; i++) if (state.guests[i].key === q) { g = state.guests[i]; break; }
    if (!g) {
      var res = search(q);
      if (res.list.length === 1) g = res.list[0];
      else if (res.list.length > 1) {
        setMsg('A few guests match “' + input.value.trim() + '”. Please pick your name from the list.');
        input.focus();
        renderSuggestions();
        return;
      }
    }
    if (!g) {
      setMsg("We couldn't find that name. Try your first and last name, or ask our coordinator.", true);
      shake();
      return;
    }
    input.value = g.name;
    reveal(g, true);
  }
  form.addEventListener('submit', function (e) { e.preventDefault(); findTable(); });

  /* ======================= Result reveal ======================= */
  var viewSearch = $('viewSearch'), viewResult = $('viewResult');

  // Cross-fade between the search and result views while the card eases to its new height.
  function switchView(name) {
    var from = card.offsetHeight;
    card.setAttribute('data-view', name);
    viewSearch.inert = name !== 'search';
    viewResult.inert = name !== 'result';
    if (reducedMotion.matches) return;
    var to = card.offsetHeight;
    if (Math.abs(from - to) < 2) return;
    card.style.height = from + 'px';
    void card.offsetHeight;
    card.classList.add('is-resizing');
    card.style.height = to + 'px';
    clearTimeout(card._t);
    card._t = setTimeout(function () { card.classList.remove('is-resizing'); card.style.height = ''; }, 620);
  }

  function reveal(g, celebrate) {
    state.current = g;
    setMsg('');
    var w = $('welcome');
    w.textContent = 'Welcome, ';
    w.appendChild(el('em', null, firstName(g.name)));
    var num = $('badgeNum');
    var shown = g.obj ? String(g.obj.label) : g.table;
    $('badgeLabel').textContent = 'Table';
    num.textContent = shown;
    num.classList.toggle('is-word', !isNumericTable(shown));
    num.classList.toggle('is-long', shown.length > 7);
    switchView('result');
    $('announce').textContent = 'Welcome, ' + g.name + '. You are seated at ' + tableLabel(g) + '.';
    $('viewPlanBtn').focus({ preventScroll: true });

    if (celebrate) {
      if (CFG.haptics && navigator.vibrate) { try { navigator.vibrate(15); } catch (e) { /* ignore */ } }
      if (CFG.confetti && !reducedMotion.matches) setTimeout(burst, 180);
    }
  }
  function backToSearch() {
    switchView('search');
    state.current = null;
    input.value = '';
    clearBtn.hidden = true;
    setMsg('');
    input.focus({ preventScroll: true });
  }
  $('againBtn').addEventListener('click', backToSearch);
  $('viewPlanBtn').addEventListener('click', function (e) { openPlan(state.current, e.currentTarget); });

  /* ======================= Celebration effect (petals / confetti / sparkles) ======================= */
  var canvas = $('confetti');
  var ctx = canvas.getContext('2d');
  var confettiRun = 0;

  function effectStyle() {
    var t = window.Theme && Theme.current;
    return t ? t.effect : 'petals';
  }
  function star(c, r) { // four-point sparkle
    c.beginPath();
    for (var i = 0; i < 8; i++) {
      var a = i * Math.PI / 4, rr = i % 2 ? r * .28 : r;
      c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    c.closePath();
    c.fill();
  }

  function burst() {
    var style = effectStyle();
    if (style === 'none') return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var W = window.innerWidth, H = window.innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var palette = window.Theme ? Theme.effectColors() : ['#C9A96E', '#B7C7BB', '#8AA394'];
    var b = $('badge').getBoundingClientRect();
    var ox = b.left + b.width / 2, oy = b.top + b.height / 2;
    var sparkles = style === 'sparkles', N = sparkles ? 70 : 110;
    var parts = [];
    for (var i = 0; i < N; i++) {
      var fromBadge = i < N * .45;
      var ang = -Math.PI / 2 + (Math.random() - .5) * Math.PI * (sparkles ? 2 : 1.1);
      var sp = sparkles ? 2 + Math.random() * 4 : 4 + Math.random() * 6;
      parts.push({
        x: fromBadge ? ox : Math.random() * W,
        y: fromBadge ? oy : (sparkles ? Math.random() * H * .6 : -20 - Math.random() * H * .3),
        vx: fromBadge ? Math.cos(ang) * sp : (Math.random() - .5) * 1.2,
        vy: fromBadge ? Math.sin(ang) * sp : (sparkles ? .3 + Math.random() : 1.5 + Math.random() * 2.5),
        r: Math.random() * Math.PI, vr: (Math.random() - .5) * .25,
        w: 5 + Math.random() * 6, h: 3 + Math.random() * 4,
        // petals: mostly petals with a little confetti; confetti: all paper
        petal: style === 'petals' ? Math.random() < .7 : false,
        sway: Math.random() * Math.PI * 2,
        tw: Math.random() * Math.PI * 2,
        c: palette[(Math.random() * palette.length) | 0]
      });
    }
    var start = performance.now(), DUR = sparkles ? 1800 : 1600, run = ++confettiRun;
    function frame(now) {
      if (run !== confettiRun) return;
      var t = now - start;
      ctx.clearRect(0, 0, W, H);
      var alpha = t > DUR - 450 ? Math.max(0, (DUR - t) / 450) : 1;
      parts.forEach(function (p) {
        if (sparkles) { p.vy += .02; p.vx *= .96; p.vy *= .97; p.tw += .22; }
        else { p.vy += .09; p.vx *= .985; p.vy *= .985; }
        p.sway += .06;
        p.x += p.vx + Math.sin(p.sway) * (p.petal ? .9 : sparkles ? 0 : .3);
        p.y += p.vy;
        p.r += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.fillStyle = p.c;
        if (sparkles) {
          var tw = .55 + .45 * Math.sin(p.tw);
          ctx.globalAlpha = alpha * tw;
          ctx.rotate(p.r * .2);
          star(ctx, p.w * .75 * (.7 + tw * .5));
        } else {
          ctx.globalAlpha = alpha * (p.petal ? .85 : 1);
          ctx.rotate(p.r);
          if (p.petal) {
            ctx.beginPath();
            ctx.ellipse(0, 0, p.w * .8, p.h * .7, 0, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.scale(1, Math.cos(p.sway * 1.6));
            ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          }
        }
        ctx.restore();
      });
      if (t < DUR) requestAnimationFrame(frame);
      else ctx.clearRect(0, 0, W, H);
    }
    requestAnimationFrame(frame);
  }

  /* ======================= Modals / bottom sheets ======================= */
  var stack = [];

  function openModal(id, opener) {
    var m = $(id);
    clearTimeout(m._closeTimer);
    if (stack.indexOf(m) >= 0) return;
    closeList();
    m._opener = opener || document.activeElement;
    m.hidden = false;
    var sheet = m.querySelector('.sheet');
    sheet.style.transform = '';
    stack.push(m);
    document.body.classList.add('modal-open');
    void m.offsetWidth; // commit the start state so the transition runs
    m.classList.add('is-open');
    sheet.focus({ preventScroll: true });
  }
  function closeModal(m) {
    var i = stack.indexOf(m);
    if (i < 0) return;
    stack.splice(i, 1);
    var sheet = m.querySelector('.sheet');
    sheet.classList.remove('is-dragging');
    sheet.style.transform = '';
    m.classList.remove('is-open');
    m._closeTimer = setTimeout(function () {
      m.hidden = true;
      if (m.id === 'modal-plan') hideTip();
    }, reducedMotion.matches ? 0 : 340);
    if (!stack.length) document.body.classList.remove('modal-open');
    if (m.id === 'modal-help') storageSet(HELP_KEY, '1');
    var o = m._opener;
    if (o && document.contains(o) && !o.closest('[inert]')) o.focus({ preventScroll: true });
  }

  document.addEventListener('click', function (e) {
    var closer = e.target.closest('[data-close]');
    if (closer) { closeModal(closer.closest('.modal')); return; }
    var opener = e.target.closest('[data-open]');
    if (opener) {
      var id = opener.getAttribute('data-open');
      if (id === 'modal-plan') openPlan(state.current, opener);
      else openModal(id, opener);
    }
  });

  document.addEventListener('keydown', function (e) {
    if (!stack.length) return;
    var m = stack[stack.length - 1];
    if (e.key === 'Escape') {
      if (!$('planTip').hidden && m.id === 'modal-plan') { hideTip(); return; }
      e.preventDefault();
      closeModal(m);
      return;
    }
    if (e.key === 'Tab') {
      var f = Array.prototype.filter.call(
        m.querySelectorAll('a[href], button, input, [tabindex]:not([tabindex="-1"])'),
        function (n) { return !n.hidden && !n.disabled && n.getClientRects().length && !n.closest('[hidden]'); }
      );
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1], a = document.activeElement;
      if (e.shiftKey && (a === first || !m.contains(a) || a === m.querySelector('.sheet'))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (a === last || !m.contains(a))) { e.preventDefault(); first.focus(); }
    }
  });

  // Swipe the handle down to close (phones only)
  document.querySelectorAll('.sheet-grab').forEach(function (grab) {
    var sheet = grab.closest('.sheet'), modal = grab.closest('.modal');
    var y0 = 0, dy = 0, t0 = 0, active = false;
    grab.addEventListener('pointerdown', function (e) {
      if (!mobileSheet.matches) return;
      active = true; y0 = e.clientY; dy = 0; t0 = performance.now();
      sheet.classList.add('is-dragging');
      try { grab.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    grab.addEventListener('pointermove', function (e) {
      if (!active) return;
      dy = Math.max(0, e.clientY - y0);
      sheet.style.transform = 'translateY(' + dy + 'px)';
    });
    function end() {
      if (!active) return;
      active = false;
      var v = dy / Math.max(1, performance.now() - t0);
      sheet.classList.remove('is-dragging');
      if (dy > 90 || (v > .6 && dy > 20)) closeModal(modal);
      else sheet.style.transform = '';
    }
    grab.addEventListener('pointerup', end);
    grab.addEventListener('pointercancel', end);
  });

  /* ======================= Seat plan ======================= */
  var vp = $('planViewport'), canvasEl = $('planCanvas'), tip = $('planTip');

  function counts() {
    var c = {};
    Object.keys(state.byTable).forEach(function (k) { c[k] = state.byTable[k].length; });
    return c;
  }

  function renderPlan(guest) {
    var L = state.layout;
    canvasEl.innerHTML = Plan.render(L, { highlight: guest && guest.obj ? guest.obj.id : null, counts: counts() });
    var svg = canvasEl.querySelector('svg');
    if (guest && guest.obj) svg.setAttribute('aria-label', 'Venue map, your table ' + tableLabel(guest) + ' is highlighted');
    vp.style.aspectRatio = L.canvas.width + ' / ' + L.canvas.height;
  }

  function openPlan(guest, opener) {
    var has = !!guest;
    $('planHead').hidden = !has;
    $('planNoGuest').hidden = has;
    if (has) {
      $('planName').textContent = guest.name;
      $('planPill').textContent = tableLabel(guest);
    }
    renderPlan(guest);
    hideTip();
    resetZoom(false);
    openModal('modal-plan', opener);
    if (has && guest.obj) {
      setTimeout(function () {
        var t = findTableEl(guest.obj.id);
        if (t) zoomToEl(t, 2, !reducedMotion.matches, -12);
      }, reducedMotion.matches ? 30 : 380);
    }
  }
  function findTableEl(id) {
    return Array.prototype.find.call(canvasEl.querySelectorAll('.p-table'), function (n) { return n.getAttribute('data-table') === String(id); });
  }

  /* ---- zoom & pan ---- */
  var Z = { s: 1, x: 0, y: 0, pointers: new Map(), pinch: null, moved: false, downAt: 0, down: null, last: null };
  var MAX = 4;

  function applyZoom(animate) {
    canvasEl.classList.toggle('is-animating', !!animate && !reducedMotion.matches);
    canvasEl.style.transform = 'translate(' + Z.x + 'px,' + Z.y + 'px) scale(' + Z.s + ')';
    vp.classList.toggle('is-zoomed', Z.s > 1.01);
  }
  function clampPan() {
    var w = vp.clientWidth, h = vp.clientHeight;
    Z.x = Math.min(0, Math.max(w - w * Z.s, Z.x));
    Z.y = Math.min(0, Math.max(h - h * Z.s, Z.y));
  }
  function zoomAt(px, py, s) {
    var cx = (px - Z.x) / Z.s, cy = (py - Z.y) / Z.s;
    Z.s = Math.min(MAX, Math.max(1, s));
    Z.x = px - cx * Z.s;
    Z.y = py - cy * Z.s;
    clampPan();
  }
  function resetZoom(animate) {
    Z.s = 1; Z.x = 0; Z.y = 0;
    Z.pointers.clear(); Z.pinch = null;
    applyZoom(animate);
  }
  // Centre an element (in un-zoomed canvas coordinates) at the given scale.
  function zoomToEl(node, s, animate, offsetY) {
    var r = node.getBoundingClientRect(), v = vp.getBoundingClientRect();
    var cx = (r.left + r.width / 2 - v.left - Z.x) / Z.s;
    var cy = (r.top + r.height / 2 - v.top - Z.y) / Z.s + (offsetY || 0);
    Z.s = Math.min(MAX, Math.max(1, s));
    Z.x = v.width / 2 - cx * Z.s;
    Z.y = v.height / 2 - cy * Z.s;
    clampPan();
    applyZoom(animate);
  }
  function local(e) { var r = vp.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function mid(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }

  vp.addEventListener('pointerdown', function (e) {
    if (e.button && e.button !== 0) return;
    if (e.target.closest('.zoom-ctrls')) return;
    try { vp.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    var p = local(e);
    Z.pointers.set(e.pointerId, p);
    if (Z.pointers.size === 1) {
      Z.moved = false; Z.downAt = Date.now(); Z.down = p; Z.last = p;
      Z.downTarget = document.elementFromPoint(e.clientX, e.clientY);
    } else if (Z.pointers.size === 2) {
      var pts = Array.from(Z.pointers.values());
      Z.moved = true;
      Z.pinch = { d: dist(pts[0], pts[1]) || 1, s: Z.s, x: Z.x, y: Z.y, mid: mid(pts[0], pts[1]) };
      hideTip();
    }
  });
  vp.addEventListener('pointermove', function (e) {
    if (!Z.pointers.has(e.pointerId)) return;
    var p = local(e);
    Z.pointers.set(e.pointerId, p);
    if (Z.pointers.size >= 2 && Z.pinch) {
      var pts = Array.from(Z.pointers.values()), m = mid(pts[0], pts[1]);
      var s = Math.min(MAX, Math.max(1, Z.pinch.s * dist(pts[0], pts[1]) / Z.pinch.d));
      var cx = (Z.pinch.mid.x - Z.pinch.x) / Z.pinch.s, cy = (Z.pinch.mid.y - Z.pinch.y) / Z.pinch.s;
      Z.s = s; Z.x = m.x - cx * s; Z.y = m.y - cy * s;
      clampPan(); applyZoom(false);
    } else if (Z.pointers.size === 1) {
      if (!Z.moved && dist(p, Z.down) > 8) { Z.moved = true; hideTip(); }
      if (Z.moved && Z.s > 1) {
        Z.x += p.x - Z.last.x; Z.y += p.y - Z.last.y;
        clampPan(); applyZoom(false);
        vp.classList.add('is-dragging');
      }
      Z.last = p;
    }
  });
  function endPointer(e) {
    if (!Z.pointers.has(e.pointerId)) return;
    var p = local(e);
    var isTap = e.type === 'pointerup' && !Z.moved && Z.pointers.size === 1 && Date.now() - Z.downAt < 500;
    Z.pointers.delete(e.pointerId);
    vp.classList.remove('is-dragging');
    if (Z.pointers.size < 2) Z.pinch = null;
    if (Z.pointers.size === 1) Z.last = Array.from(Z.pointers.values())[0];
    if (!isTap) return;
    var t = Z.downTarget && Z.downTarget.closest && Z.downTarget.closest('.p-table');
    if (t) { selectTable(t); return; }
    hideTip();
    if (Z.s > 1.01) { Z.s = 1; Z.x = 0; Z.y = 0; } else zoomAt(p.x, p.y, 2);
    applyZoom(true);
  }
  vp.addEventListener('pointerup', endPointer);
  vp.addEventListener('pointercancel', endPointer);

  vp.addEventListener('wheel', function (e) {
    e.preventDefault();
    hideTip();
    var p = local(e);
    zoomAt(p.x, p.y, Z.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
    applyZoom(false);
  }, { passive: false });

  // Keyboard: arrows pan, +/- zoom, 0 resets; Enter/Space on a table shows who's there.
  vp.addEventListener('keydown', function (e) {
    var t = e.target.closest && e.target.closest('.p-table');
    if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); selectTable(t); return; }
    var step = 48, c = { x: vp.clientWidth / 2, y: vp.clientHeight / 2 };
    if (e.key === 'ArrowLeft') Z.x += step;
    else if (e.key === 'ArrowRight') Z.x -= step;
    else if (e.key === 'ArrowUp') Z.y += step;
    else if (e.key === 'ArrowDown') Z.y -= step;
    else if (e.key === '+' || e.key === '=') zoomAt(c.x, c.y, Z.s * 1.5);
    else if (e.key === '-' || e.key === '_') zoomAt(c.x, c.y, Z.s / 1.5);
    else if (e.key === '0') { Z.s = 1; Z.x = 0; Z.y = 0; }
    else return;
    e.preventDefault();
    hideTip();
    clampPan();
    applyZoom(true);
  });
  // Focusing a table with Tab keeps it in view (and stops the browser scrolling the clipped box).
  vp.addEventListener('focusin', function (e) {
    var t = e.target.closest && e.target.closest('.p-table');
    vp.scrollTop = 0; vp.scrollLeft = 0;
    if (t && Z.s > 1.01) zoomToEl(t, Z.s, true);
  });
  vp.addEventListener('scroll', function () { vp.scrollTop = 0; vp.scrollLeft = 0; });

  $('zoomIn').addEventListener('click', function () { hideTip(); zoomAt(vp.clientWidth / 2, vp.clientHeight / 2, Z.s * 1.5); applyZoom(true); });
  $('zoomOut').addEventListener('click', function () { hideTip(); zoomAt(vp.clientWidth / 2, vp.clientHeight / 2, Z.s / 1.5); applyZoom(true); });
  $('zoomFit').addEventListener('click', function () { hideTip(); resetZoom(true); });
  window.addEventListener('resize', function () { hideTip(); clampPan(); applyZoom(false); });

  /* ---- table tooltip ---- */
  var tipTimer = null;
  function selectTable(t) {
    zoomToEl(t, Math.max(2, Z.s), true, -6);
    clearTimeout(tipTimer);
    tipTimer = setTimeout(function () { showTip(t); }, reducedMotion.matches ? 20 : 470);
  }
  function showTip(t) {
    var id = t.getAttribute('data-table');
    var people = state.byTable[id] || [];
    tip.textContent = '';
    tip.appendChild(el('strong', null, objLabel(id)));
    if (!people.length) {
      tip.appendChild(el('span', null, 'No guests listed yet'));
    } else {
      var ul = el('ul');
      people.forEach(function (g) {
        var li = el('li', state.current && state.current.key === g.key ? 'is-me' : null, g.name);
        ul.appendChild(li);
      });
      tip.appendChild(ul);
    }
    tip.hidden = false;
    var body = t.querySelector('.p-body').getBoundingClientRect(), v = vp.getBoundingClientRect();
    var tw = tip.offsetWidth, th = tip.offsetHeight;
    var cx = body.left + body.width / 2 - v.left;
    var left = Math.min(Math.max(8, cx - tw / 2), v.width - tw - 8);
    var top = body.top - v.top - th - 10;
    if (top < 8) top = Math.min(body.bottom - v.top + 10, v.height - th - 8);
    tip.style.transform = 'translate(' + Math.round(left) + 'px,' + Math.round(Math.max(8, top)) + 'px)';
  }
  function hideTip() { clearTimeout(tipTimer); tip.hidden = true; }

  /* ======================= Guests list ======================= */
  var guestFilter = $('guestFilter'), guestList = $('guestList'), guestCount = $('guestCount');

  // Groups sort as: named tables (VIP…) first, then numbered tables in order.
  function tableSort(a, b) {
    var la = groupLabelRaw(a), lb = groupLabelRaw(b);
    var na = isNumericTable(la), nb = isNumericTable(lb);
    if (na && nb) return Number(la) - Number(lb);
    if (na !== nb) return na ? 1 : -1;
    return la.localeCompare(lb);
  }
  function groupLabelRaw(id) {
    var o = state.objById[id];
    if (o) return String(o.label);
    var g = (state.byTable[id] || [])[0];
    return g ? g.table : String(id);
  }
  function renderGuestList() {
    var q = guestFilter.value, toks = tokens(q);
    var shown = state.guests.filter(function (g) {
      return toks.every(function (t) { return g.key.indexOf(t) >= 0 || norm(g.obj ? g.obj.id : g.table) === t || norm(tableLabel(g)).indexOf(t) >= 0; });
    });
    var groups = {};
    shown.forEach(function (g) { (groups[g.tableId] = groups[g.tableId] || []).push(g); });
    var keys = Object.keys(groups).sort(tableSort);
    guestList.textContent = '';
    guestCount.textContent = toks.length
      ? shown.length + ' of ' + state.guests.length + ' guests'
      : state.guests.length + ' guests · ' + keys.length + ' tables';
    if (!shown.length) {
      guestList.appendChild(el('p', 'guest-empty', state.loaded ? 'No guests match “' + q.trim() + '”.' : 'Loading guests…'));
      return;
    }
    keys.forEach(function (k) {
      var sec = el('section', 'guest-group');
      var h = el('h3', null, tableLabel(groups[k][0]));
      h.appendChild(el('span', 'label', groups[k].length + (groups[k].length === 1 ? ' guest' : ' guests')));
      sec.appendChild(h);
      var ul = el('ul');
      groups[k].forEach(function (g) {
        var li = el('li'), b = el('button', 'guest-row');
        b.type = 'button';
        b.setAttribute('aria-label', g.name + ', ' + tableLabel(g) + '. Show on seat plan');
        var name = el('span');
        highlightInto(name, g.name, q);
        b.appendChild(name);
        b.insertAdjacentHTML('beforeend', '<svg class="guest-row-go" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" stroke-linecap="round" stroke-linejoin="round"/></svg>');
        b.addEventListener('click', function () {
          closeModal($('modal-guests'));
          input.value = g.name;
          reveal(g, false);
          setTimeout(function () { openPlan(g, $('viewPlanBtn')); }, reducedMotion.matches ? 0 : 260);
        });
        li.appendChild(b);
        ul.appendChild(li);
      });
      sec.appendChild(ul);
      guestList.appendChild(sec);
    });
  }
  guestFilter.addEventListener('input', renderGuestList);

  /* ======================= Start ======================= */
  renderGuestList();
  loadData().then(function () {
    // Editor preview can open straight onto a result or the seat plan: ?preview=1&view=result|plan
    var view = PREVIEW && (/[?&]view=([a-z]+)/.exec(location.search) || [])[1];
    if (!view) return;
    var g = state.guests.filter(function (x) { return x.obj; })[0] || state.guests[0];
    if (!g) return;
    reveal(g, view === 'result');
    if (view === 'plan') setTimeout(function () { openPlan(g); }, 50);
  });
  if (!PREVIEW && !storageGet(HELP_KEY)) {
    setTimeout(function () { if (!stack.length) openModal('modal-help'); }, reducedMotion.matches ? 0 : 650);
  }

  // Live preview: re-render whenever the editor autosaves its draft.
  if (PREVIEW) {
    document.documentElement.classList.add('is-preview');
    window.addEventListener('storage', function (e) {
      if (e.key !== Plan.DRAFT_KEY) return;
      var d = readDraft();
      if (!d || !d.layout || !d.guests) { loadData(); return; }
      setData(d.guests, d.layout);
      if (state.current) {
        $('planPill').textContent = tableLabel(state.current);
        refreshBadge(state.current);
      }
      if (!$('modal-plan').hidden) {
        renderPlan(state.current);
        resetZoom(false);
        hideTip();
      }
    });
  }
  function refreshBadge(g) {
    var shown = g.obj ? String(g.obj.label) : g.table;
    $('badgeNum').textContent = shown;
    $('badgeNum').classList.toggle('is-word', !isNumericTable(shown));
  }
})();
