/* Event details: the couple's names, date, venue... read from config.js (or the
   editor's draft inside its live preview) and written into every page:
   header, browser tab title, monogram, favicon, QR card, link-preview template.

   Load it after config.js (and theme.js), in <head>:
     <script src="config.js"></script>
     <script src="theme.js"></script>
     <script src="event.js"></script>

   Mark up elements with data-event="..." and they are filled automatically:
     names, initials, date, location, meta (date · location), when (time · venue),
     venue, time, hashtag, welcome, title (the couple, e.g. "Ana & Ben")
   Add data-event-optional to hide an element when its value is empty,
   data-event-show="key" to hide a wrapper when that value is empty, and
   data-event-template="Find your Seat · {names}" on <title> / <meta> to fill
   them from a pattern (the editor's Export bakes these into index.html, because
   link previews such as Messenger do not run JavaScript). */
(function () {
  'use strict';

  var DRAFT_KEY = 'findYourSeat.draft';
  var MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var MONTHS_TL = ['Enero', 'Pebrero', 'Marso', 'Abril', 'Mayo', 'Hunyo', 'Hulyo', 'Agosto', 'Setyembre', 'Oktubre', 'Nobyembre', 'Disyembre'];
  var DAYS_TL = ['Linggo', 'Lunes', 'Martes', 'Miyerkules', 'Huwebes', 'Biyernes', 'Sabado'];
  var FORMATS = [
    { id: 'long', example: 'Month D, YYYY' },
    { id: 'numeric', example: 'DD.MM.YYYY' },
    { id: 'filipino', example: 'Araw, Buwan D, YYYY' }
  ];
  var SEPARATORS = ['&', 'and', '+'];

  function str(v) { return v == null ? '' : String(v).trim(); }

  // Turns any older config (names: "A & B", date: "Month D, YYYY", venue: "...") into the event format.
  function parseLooseDate(s) {
    s = str(s);
    if (!s) return '';
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
    if (m) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
    m = /^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})$/.exec(s);
    if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
    var d = new Date(s.replace(/^[A-Za-z]+day,\s*/, ''));
    if (!isNaN(d)) return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    return '';
  }

  function normalize(e, cfg) {
    e = e && typeof e === 'object' ? e : {};
    cfg = cfg || {};
    var out = {
      partner1: str(e.partner1), partner2: str(e.partner2),
      separator: SEPARATORS.indexOf(e.separator) >= 0 ? e.separator : '&',
      initials: str(e.initials),
      date: parseLooseDate(e.date),
      dateFormat: FORMATS.some(function (f) { return f.id === e.dateFormat; }) ? e.dateFormat : 'long',
      time: /^\d{1,2}:\d{2}$/.test(str(e.time)) ? str(e.time) : '',
      venue: str(e.venue), location: str(e.location),
      hashtag: str(e.hashtag).replace(/\s+/g, ''),
      welcome: str(e.welcome)
    };
    if (out.hashtag && out.hashtag[0] !== '#') out.hashtag = '#' + out.hashtag;
    // older config.js: names / initials / date / venue at the top level
    if (!out.partner1 && !out.partner2 && cfg.names) {
      var parts = String(cfg.names).split(/\s+(&|and|\+)\s+/);
      out.partner1 = str(parts[0]); out.partner2 = str(parts[2]);
      if (parts[1]) out.separator = parts[1];
    }
    if (!out.initials && cfg.initials && !e.partner1) out.initials = str(cfg.initials);
    if (!out.date && cfg.date) out.date = parseLooseDate(cfg.date);
    if (!out.location && !e.venue && cfg.venue) out.location = str(cfg.venue);
    return out;
  }

  function sepWord(sep) { return sep === 'and' ? 'and' : sep; }
  function names(ev) {
    var a = ev.partner1, b = ev.partner2;
    return a && b ? a + ' ' + sepWord(ev.separator) + ' ' + b : a || b || '';
  }
  function autoInitials(ev) {
    var first = function (n) { var m = /[A-Za-zÀ-ÿ]/.exec(n || ''); return m ? m[0].toUpperCase() : ''; };
    var a = first(ev.partner1), b = first(ev.partner2);
    var sep = ev.separator === '+' ? '+' : '&';
    return a && b ? a + ' ' + sep + ' ' + b : a || b || '';
  }
  function initials(ev) { return ev.initials || autoInitials(ev); }

  function dateParts(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    var dt = new Date(y, mo - 1, d); // local date, no timezone shift
    if (dt.getMonth() !== mo - 1) return null;
    return { y: y, m: mo, d: d, dow: dt.getDay() };
  }
  function formatDate(iso, fmt) {
    var p = dateParts(iso);
    if (!p) return '';
    if (fmt === 'numeric') return ('0' + p.d).slice(-2) + '.' + ('0' + p.m).slice(-2) + '.' + p.y;
    if (fmt === 'filipino') return DAYS_TL[p.dow] + ', ' + MONTHS_TL[p.m - 1] + ' ' + p.d + ', ' + p.y;
    return MONTHS_EN[p.m - 1] + ' ' + p.d + ', ' + p.y;
  }
  function formatTime(t) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(t || '');
    if (!m) return '';
    var h = +m[1], ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return h + ':' + m[2] + ' ' + ap;
  }
  function suggestHashtag(ev) {
    var clean = function (s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]/g, ''); };
    var first = function (s) { return clean(String(s || '').trim().split(/\s+/)[0]); }; // first names keep it short
    var a = first(ev.partner1), b = first(ev.partner2);
    return a && b ? '#' + a + 'And' + b + 'Forever' : '';
  }

  function values(ev) {
    var date = formatDate(ev.date, ev.dateFormat), time = formatTime(ev.time);
    return {
      names: names(ev), title: names(ev), initials: initials(ev),
      date: date, location: ev.location, venue: ev.venue, time: time,
      meta: [date, ev.location].filter(Boolean).join(' · '),
      when: [time, ev.venue].filter(Boolean).join(' · '),
      hashtag: ev.hashtag, welcome: ev.welcome
    };
  }

  /* ---------- Apply to a page ---------- */
  var current = null;
  function apply(ev, doc) {
    doc = doc || document;
    current = ev;
    var v = values(ev);
    doc.querySelectorAll('[data-event]').forEach(function (n) {
      var key = n.getAttribute('data-event'), val = v[key] == null ? '' : v[key];
      if (key === 'meta' && n.hasAttribute('data-event-split')) { renderMeta(n, ev); }
      else if (n.textContent !== val) n.textContent = val;
      if (n.hasAttribute('data-event-optional')) n.hidden = !val;
    });
    doc.querySelectorAll('[data-event-show]').forEach(function (n) { n.hidden = !v[n.getAttribute('data-event-show')]; });
    doc.querySelectorAll('[data-event-template]').forEach(function (n) {
      var text = fill(n.getAttribute('data-event-template'), v);
      if (n.tagName === 'META') n.setAttribute('content', text);
      else if (n.tagName === 'TITLE') doc.title = text;
      else n.textContent = text;
    });
    fitAll(doc);
    setFavicon(doc);
    try { window.dispatchEvent(new CustomEvent('eventchange', { detail: ev })); } catch (e) { /* old browsers */ }
  }
  // "date · location" with a styled separator dot
  function renderMeta(n, ev) {
    var v = values(ev), parts = [v.date, v.location].filter(Boolean);
    n.textContent = '';
    parts.forEach(function (p, i) {
      if (i) { var s = document.createElement('span'); s.className = 'hero-sep'; s.setAttribute('aria-hidden', 'true'); s.textContent = '·'; n.appendChild(s); }
      var t = document.createElement('span'); t.textContent = p; n.appendChild(t);
    });
  }

  // "{names} · Find your Seat" -> "Ana & Ben · Find your Seat"; empty parts and their separators are dropped
  function fill(tpl, v) {
    return String(tpl || '').split(/\s+[·|]\s+/).map(function (part) {
      var empty = false;
      var out = part.replace(/\{(\w+)\}/g, function (_, k) { var x = v[k] == null ? '' : String(v[k]); if (!x) empty = true; return x; });
      return empty && !/[A-Za-z0-9]/.test(out) ? '' : out.trim();
    }).filter(Boolean).join(' · ');
  }
  function escAttr(s) { return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  // Writes the event into a page's HTML source: <title>/<meta data-event-template> get their
  // text, <meta data-site-url="path"> gets an absolute URL from siteUrl. Used by the editor's Export.
  function bakeHtml(html, ev, siteUrl) {
    var v = values(ev);
    var base = String(siteUrl || '').trim();
    if (base && !/\/$/.test(base)) base += '/';
    html = html.replace(/(<title\b[^>]*data-event-template="([^"]*)"[^>]*>)[\s\S]*?(<\/title>)/g, function (_, open, tpl, close) {
      return open + escAttr(fill(unesc(tpl), v)) + close;
    });
    return html.replace(/<meta\b[^>]*>/g, function (tag) {
      var t = /data-event-template="([^"]*)"/.exec(tag);
      if (t) return tag.replace(/content="[^"]*"/, 'content="' + escAttr(fill(unesc(t[1]), v)) + '"');
      var u = /data-site-url="([^"]*)"/.exec(tag);
      if (u && base) return tag.replace(/content="[^"]*"/, 'content="' + escAttr(base + u[1].replace(/^\//, '')) + '"');
      return tag;
    });
  }
  function unesc(s) { return String(s).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'); }

  /* ---------- Long names shrink to fit (e.g. on a 360px phone) ---------- */
  // Elements with data-fit shrink their font until the text fits on one line,
  // down to data-fit-min (default 60% of the normal size); past that they wrap.
  function fit(n) {
    if (!n || !n.isConnected) return;
    // no transition on font-size, or the size read back below would be the old one (reduced-motion CSS keeps "transition: all")
    n.style.setProperty('transition', 'none', 'important');
    n.style.fontSize = '';
    n.style.whiteSpace = 'nowrap';
    var base = parseFloat(getComputedStyle(n).fontSize) || 16;
    var min = parseFloat(n.getAttribute('data-fit-min')) || base * .6;
    var size = base;
    var avail = n.clientWidth;
    if (!avail) { n.style.whiteSpace = ''; return; }
    var guard = 0;
    while (n.scrollWidth > avail + 0.5 && size > min && guard++ < 60) {
      size = Math.max(min, size * Math.min(.97, avail / n.scrollWidth + .01));
      n.style.fontSize = size + 'px';
    }
    if (n.scrollWidth > avail + 0.5) n.style.whiteSpace = 'normal';
  }
  // Refit whenever the space around a name changes width (rotating the phone, a tab becoming visible...).
  var widths = new WeakMap();
  var ro = window.ResizeObserver ? new ResizeObserver(function (entries) {
    entries.forEach(function (e) {
      var w = Math.round(e.contentRect.width);
      if (widths.get(e.target) === w) return;
      widths.set(e.target, w);
      e.target.querySelectorAll(':scope > [data-fit]').forEach(fit);
    });
  }) : null;
  function fitAll(doc) {
    (doc || document).querySelectorAll('[data-fit]').forEach(function (n) {
      if (ro && n.parentElement && !widths.has(n.parentElement)) { widths.set(n.parentElement, -1); ro.observe(n.parentElement); }
      fit(n);
    });
  }
  var fitTimer;
  window.addEventListener('resize', function () { clearTimeout(fitTimer); fitTimer = setTimeout(function () { fitAll(); }, 80); });
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', function () { fitAll(); });
  window.addEventListener('themechange', function () { setTimeout(function () { fitAll(); setFavicon(); }, 0); });

  /* ---------- Favicon monogram (drawn from the initials and theme colours) ---------- */
  function faviconSvg(ev, theme) {
    var C = (theme && theme.colors) || { card: '#FFFFFF', accent: '#C9A96E', text: '#1F2A24' };
    var t = initials(ev).replace(/\s+/g, '');
    var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
    var size = t.length > 4 ? 15 : t.length > 3 ? 18 : 22;
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
      '<circle cx="32" cy="32" r="30" fill="' + C.card + '" stroke="' + C.accent + '" stroke-width="2.5"/>' +
      '<circle cx="32" cy="32" r="25.5" fill="none" stroke="' + C.accent + '" stroke-width="1" opacity=".7"/>' +
      '<text x="32" y="33" text-anchor="middle" dominant-baseline="middle" fill="' + C.text + '" ' +
      'font-family="\'Cormorant Garamond\', Georgia, \'Times New Roman\', serif" font-style="italic" font-weight="600" font-size="' + size + '" letter-spacing="-.5">' +
      esc(t) + '</text></svg>\n';
  }
  function setFavicon(doc) {
    doc = doc || document;
    if (!current || !initials(current)) return;
    var link = doc.querySelector('link[rel="icon"][type="image/svg+xml"]');
    if (!link) return;
    var url = 'data:image/svg+xml,' + encodeURIComponent(faviconSvg(current, window.Theme && window.Theme.current));
    if (link.getAttribute('href') !== url) link.setAttribute('href', url);
  }

  /* ---------- Boot ---------- */
  var cfg = window.SEAT_CONFIG || {};
  var PREVIEW = /[?&#]preview=1\b/.test(location.search + location.hash);
  function readDraftEvent() {
    if (!PREVIEW) return null;
    try { var d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); return d && d.event ? d.event : null; } catch (e) { return null; }
  }
  var liveEvent = window.SeatLive && window.SeatLive.early && window.SeatLive.early.event;
  var initial = normalize(readDraftEvent() || liveEvent || cfg.event, cfg);
  current = initial;

  function boot() { apply(current); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  if (PREVIEW) {
    window.addEventListener('storage', function (e) {
      if (e.key !== DRAFT_KEY) return;
      var d = readDraftEvent();
      if (d) apply(normalize(d, cfg));
    });
  }

  window.EventInfo = {
    FORMATS: FORMATS, SEPARATORS: SEPARATORS,
    normalize: normalize, names: names, initials: initials, autoInitials: autoInitials,
    formatDate: formatDate, formatTime: formatTime, values: values, suggestHashtag: suggestHashtag,
    apply: apply, fit: fit, fitAll: fitAll, faviconSvg: faviconSvg, fill: fill, bakeHtml: bakeHtml,
    get current() { return current; }
  };
})();
