/* Theme engine: turns a theme from themes.json into every colour, font and
   decoration the site uses. Shared by the guest page, the seat plan, the QR
   card, the link-preview template and the editor.

   Load it right after config.js, in <head>, without "defer":
     <script src="config.js"></script>
     <script src="theme.js"></script>

   The active theme is chosen in this order:
     1. ?theme=<id> in the address (a temporary preview link for the couple)
     2. the editor's unsaved draft (only inside the editor's live preview)
     3. `theme` in config.js
     4. "sage-garden" (built in, so the site still looks right if themes.json is missing) */
(function () {
  'use strict';

  var script = document.currentScript;
  var BASE = script && script.src ? script.src.replace(/[^\/]*$/, '') : '';
  var CACHE_KEY = 'findYourSeat.themeCache';
  var DRAFT_KEY = 'findYourSeat.draft';

  /* ======================= Colour maths ======================= */
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function hexToRgb(hex) {
    var h = String(hex || '').trim().replace('#', '');
    if (h.length === 3) h = h.replace(/./g, '$&$&');
    if (!/^[0-9a-f]{6}$/i.test(h)) return null;
    var n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHex(rgb) {
    return '#' + rgb.map(function (v) { return ('0' + Math.round(clamp(v, 0, 255)).toString(16)).slice(-2); }).join('').toUpperCase();
  }
  function isHex(v) { return !!hexToRgb(v); }
  function hexToHsl(hex) {
    var c = hexToRgb(hex) || [0, 0, 0];
    var r = c[0] / 255, g = c[1] / 255, b = c[2] / 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, h = 0, s = 0, d = max - min;
    if (d) {
      s = l > .5 ? d / (2 - max - min) : d / (max + min);
      h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h *= 60;
    }
    return { h: h, s: s, l: l };
  }
  function hsl(h, s, l) {
    h = ((h % 360) + 360) % 360; s = clamp(s, 0, 1); l = clamp(l, 0, 1);
    var c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
    var p = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return rgbToHex(p.map(function (v) { return (v + m) * 255; }));
  }
  function mix(a, b, t) { // t = share of b
    var x = hexToRgb(a) || [0, 0, 0], y = hexToRgb(b) || [0, 0, 0];
    return rgbToHex([0, 1, 2].map(function (i) { return x[i] + (y[i] - x[i]) * t; }));
  }
  function luminance(hex) {
    var c = hexToRgb(hex) || [0, 0, 0];
    var v = c.map(function (x) { x /= 255; return x <= .03928 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4); });
    return .2126 * v[0] + .7152 * v[1] + .0722 * v[2];
  }
  function contrast(a, b) {
    var x = luminance(a), y = luminance(b);
    return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
  }
  // Move `color` toward `toward` in small steps until it reaches `ratio` against every background.
  function ensure(color, bgs, ratio, toward) {
    bgs = [].concat(bgs);
    var ok = function (c) { return bgs.every(function (bg) { return contrast(c, bg) >= ratio; }); };
    if (ok(color)) return color;
    var extreme = luminance(bgs[0]) > .4 ? '#000000' : '#FFFFFF';
    var steps = function (from, to) {
      for (var t = .05; t <= 1.0001; t += .05) { var c = mix(from, to, t); if (ok(c)) return c; }
      return null;
    };
    // Try the preferred direction first (e.g. toward the theme's text colour), then toward black/white.
    return (toward && steps(color, toward)) || steps(toward && ok(toward) ? toward : color, extreme) || extreme;
  }
  // Readable text for a filled background: prefer the theme's own light/dark colours.
  function onColor(bg, light, dark) {
    var cands = [light, dark, '#FFFFFF', '#111111'].filter(isHex);
    for (var i = 0; i < cands.length; i++) if (contrast(cands[i], bg) >= 4.5) return cands[i];
    var best = contrast(light, bg) >= contrast(dark, bg) ? light : dark;
    return ensure(isHex(best) ? best : '#111111', bg, 4.5, luminance(bg) > .18 ? '#000000' : '#FFFFFF');
  }

  /* ======================= Fonts ======================= */
  // Google Fonts specs for families we know (anything else is requested at its default weight).
  var FONT_SPECS = {
    'Cormorant Garamond': 'ital,wght@0,500;0,600;1,500;1,600',
    'Playfair Display': 'ital,wght@0,500;0,600;1,500;1,600',
    'EB Garamond': 'ital,wght@0,500;0,600;1,500;1,600',
    'Josefin Sans': 'ital,wght@0,400;0,500;0,600;1,500',
    'Lora': 'ital,wght@0,500;0,600;1,500;1,600',
    'Fraunces': 'ital,wght@0,500;0,600;1,500;1,600',
    'Cinzel': 'wght@500;600',
    'Jost': 'wght@400;500;600',
    'Montserrat': 'wght@400;500;600',
    'Mulish': 'wght@400;500;600',
    'Work Sans': 'wght@400;500;600',
    'Karla': 'wght@400;500;600',
    'DM Sans': 'wght@400;500;600'
  };
  var FONT_PAIRS = [
    { id: 'classic-romance', name: 'Classic romance: serif + flowing script', display: 'Cormorant Garamond', script: 'Great Vibes', body: 'Jost' },
    { id: 'modern-elegance', name: 'Modern elegance: high-contrast serif', display: 'Playfair Display', script: 'Parisienne', body: 'Montserrat' },
    { id: 'timeless', name: 'Timeless: old-style serif + formal script', display: 'EB Garamond', script: 'Pinyon Script', body: 'Mulish' },
    { id: 'modern-sans', name: 'Modern minimal: geometric sans', display: 'Josefin Sans', script: 'Allura', body: 'Work Sans' },
    { id: 'romantic-script', name: 'Romantic: soft serif + brush script', display: 'Lora', script: 'Alex Brush', body: 'Karla' },
    { id: 'boho', name: 'Boho editorial: warm serif + hand script', display: 'Fraunces', script: 'Sacramento', body: 'DM Sans' }
  ];
  function fontsUrl(f) {
    var fams = [f.display, f.script, f.body].filter(function (v, i, a) { return v && a.indexOf(v) === i; });
    return 'https://fonts.googleapis.com/css2?' + fams.map(function (n) {
      return 'family=' + encodeURIComponent(n).replace(/%20/g, '+') + (FONT_SPECS[n] ? ':' + FONT_SPECS[n] : '');
    }).join('&') + '&display=swap';
  }
  function fontStack(name, kind) {
    var tail = kind === 'script' ? 'cursive' : kind === 'display' ? 'Georgia, "Times New Roman", serif' : 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    return '"' + String(name).replace(/["\\]/g, '') + '", ' + tail;
  }
  function loadFonts(f, doc) {
    doc = doc || document;
    var url = fontsUrl(f), link = doc.getElementById('theme-fonts');
    if (link && link.getAttribute('href') === url) return;
    if (!link) {
      link = doc.createElement('link');
      link.id = 'theme-fonts';
      link.rel = 'stylesheet';
      doc.head.appendChild(link);
    }
    link.href = url;
  }

  /* ======================= Themes ======================= */
  var DECORATIONS = ['eucalyptus', 'roses', 'baby-breath', 'geometric', 'none'];
  var EFFECTS = ['petals', 'confetti', 'sparkles', 'none'];
  var DECO_FILES = {
    eucalyptus: ['assets/eucalyptus.svg', 'assets/sprig.svg'],
    roses: ['assets/deco/roses-tl.svg', 'assets/deco/roses-br.svg'],
    'baby-breath': ['assets/deco/baby-breath-tl.svg', 'assets/deco/baby-breath-br.svg'],
    geometric: ['assets/deco/geometric-tl.svg', 'assets/deco/geometric-br.svg']
  };
  var COLOR_KEYS = ['background', 'card', 'primary', 'primaryDark', 'light', 'accent', 'text', 'muted', 'tableHighlight', 'ring'];

  // Built-in copy of the default preset (the same as "sage-garden" in themes.json).
  var DEFAULT = {
    id: 'sage-garden', name: 'Sage Garden',
    colors: {
      background: '#FAF8F3', card: '#FFFFFF', primary: '#8AA394', primaryDark: '#5E7A6A', light: '#E8EEE9',
      accent: '#C9A96E', text: '#1F2A24', muted: '#7A847E', tableHighlight: '#5E7A6A', ring: '#C9A96E'
    },
    dark: { background: '#16201B', surface: '#1D2A23', text: '#F3EFE6', muted: '#A9B3AD', accent: '#D4B77F' },
    fonts: { display: 'Cormorant Garamond', script: 'Great Vibes', body: 'Jost' },
    decoration: 'eucalyptus', effect: 'petals', radius: 20
  };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function normalize(t) {
    t = t && typeof t === 'object' ? clone(t) : {};
    var out = { id: String(t.id || 'custom'), name: String(t.name || t.id || 'Custom') };
    out.colors = {};
    var c = t.colors || {};
    COLOR_KEYS.forEach(function (k) { out.colors[k] = isHex(c[k]) ? rgbToHex(hexToRgb(c[k])) : null; });
    // Fill any missing colour from the ones that are there.
    var C = out.colors;
    if (!C.primary) C.primary = DEFAULT.colors.primary;
    var p = hexToHsl(C.primary);
    C.primaryDark = C.primaryDark || hsl(p.h, p.s, Math.min(.38, p.l - .16));
    C.light = C.light || hsl(p.h, Math.min(p.s, .45) * .6, .91);
    C.background = C.background || hsl(p.h, Math.min(p.s, .3) * .5, .975);
    C.card = C.card || '#FFFFFF';
    C.text = C.text || hsl(p.h, Math.min(p.s, .35), .14);
    C.muted = C.muted || mix(C.text, C.background, .45);
    C.accent = C.accent || DEFAULT.colors.accent;
    C.tableHighlight = C.tableHighlight || C.primaryDark;
    C.ring = C.ring || C.accent;
    if (t.dark && typeof t.dark === 'object') {
      out.dark = {};
      ['background', 'surface', 'text', 'muted', 'accent'].forEach(function (k) { if (isHex(t.dark[k])) out.dark[k] = t.dark[k]; });
    }
    var f = t.fonts || {};
    out.fonts = { display: f.display || DEFAULT.fonts.display, script: f.script || DEFAULT.fonts.script, body: f.body || DEFAULT.fonts.body };
    out.decoration = DECORATIONS.indexOf(t.decoration) >= 0 ? t.decoration : 'eucalyptus';
    out.effect = EFFECTS.indexOf(t.effect) >= 0 ? t.effect : 'petals';
    out.radius = isFinite(+t.radius) && t.radius !== '' && t.radius != null ? clamp(+t.radius, 0, 32) : 20;
    if (t.logo && /^data:image\/(png|jpe?g|webp|svg\+xml);base64,/.test(t.logo)) out.logo = t.logo;
    return out;
  }

  // Old config.js format (theme: { ivory, sage500, ... }) still works.
  function fromLegacy(t, d) {
    t = t || {}; d = d || {};
    return normalize({
      id: 'custom', name: 'Custom',
      colors: { background: t.ivory, card: t.paper, primary: t.sage500, primaryDark: t.sage700, light: t.sage100, accent: t.champagne, text: t.ink, muted: t.muted, ring: t.champagne },
      dark: { background: d.background, surface: d.surface, text: d.text, muted: d.muted, accent: d.champagne },
      fonts: DEFAULT.fonts, decoration: 'eucalyptus', effect: 'petals', radius: 20
    });
  }

  /* ---------- All derived tokens (light + dark) ---------- */
  function tokens(theme) {
    var t = normalize(theme), C = t.colors;
    var L = {}, D = {};
    // palette
    L['background'] = C.background; L['card'] = C.card;
    L['light'] = C.light; L['mid'] = mix(C.light, C.primary, .5); L['primary'] = C.primary; L['primary-dark'] = C.primaryDark;
    L['accent'] = C.accent; L['ink'] = C.text; L['muted'] = C.muted;
    L['highlight'] = C.tableHighlight; L['ring-color'] = C.ring;

    // light semantic tokens
    var bgs = [C.background, C.card];
    L['bg'] = C.background; L['surface'] = C.card;
    L['text'] = ensure(C.text, bgs, 4.5);
    L['text-soft'] = ensure(C.muted, bgs, 4.5, C.text);
    L['line'] = C.light;
    L['field-line'] = ensure(L['mid'], C.card, 1.6, C.text);
    L['gold'] = C.accent;
    L['gold-strong'] = ensure(C.accent, C.card, 3, C.text);
    L['ring'] = ensure(C.ring, C.card, 3, C.text);
    L['btn-bg'] = L['text'];
    L['btn-fg'] = onColor(L['btn-bg'], C.background, C.text);
    L['chip-bg'] = C.light;
    L['chip-fg'] = ensure(mix(C.primaryDark, C.text, .45), C.light, 4.5, C.text);
    L['row-hover'] = mix(C.card, C.light, .55);
    L['focus'] = ensure(C.primaryDark, bgs, 3, C.text);
    L['botanical'] = C.primary;
    L['plan-floor'] = mix(C.card, C.light, .3);
    L['plan-table'] = L['mid'];
    L['plan-table-text'] = onColor(L['plan-table'], C.card, C.text);
    L['plan-me'] = C.tableHighlight;
    L['plan-me-text'] = onColor(C.tableHighlight, C.card, C.text);
    L['plan-vip'] = C.primary;
    L['plan-vip-text'] = onColor(C.primary, C.card, C.text);
    L['plan-stage'] = C.primaryDark;
    L['plan-stage-text'] = onColor(C.primaryDark, C.card, C.text);
    L['plan-chair'] = C.primary;
    L['plan-dance'] = C.light;
    L['shadow-rgb'] = (hexToRgb(C.text) || [0, 0, 0]).join(', ');

    // dark mode: derived from the theme unless it gives its own "dark" colours
    var pd = hexToHsl(C.primaryDark), bh = hexToHsl(C.background), ah = hexToHsl(C.accent), rh = hexToHsl(C.ring);
    var dk = t.dark || {};
    var grey = pd.s < .05;
    var dBg = dk.background || hsl(pd.h, grey ? 0 : clamp(pd.s * 1.4, .08, .4), .105);
    var dSurf = dk.surface || hsl(pd.h, grey ? 0 : clamp(pd.s * 1.3, .08, .36), .145);
    var dText = dk.text || hsl(bh.h, Math.min(bh.s, .5), .93);
    var dAccent = dk.accent || hsl(ah.h, Math.min(ah.s, .55), Math.max(ah.l, .66));
    var dRing = dk.accent && C.ring === C.accent ? dk.accent : hsl(rh.h, Math.min(rh.s, .6), Math.max(rh.l, .64));
    var dMuted = ensure(dk.muted || mix(dText, C.primary, .35), [dBg, dSurf], 4.5, dText);
    D['bg'] = dBg; D['surface'] = dSurf;
    D['text'] = ensure(dText, [dBg, dSurf], 7);
    D['text-soft'] = dMuted;
    D['line'] = mix(dSurf, dText, .1);
    D['field-line'] = mix(dSurf, C.primary, .45);
    D['gold'] = dAccent;
    D['gold-strong'] = ensure(dAccent, dSurf, 3);
    D['ring'] = ensure(dRing, dSurf, 3);
    D['btn-bg'] = D['text'];
    D['btn-fg'] = onColor(D['btn-bg'], dBg, D['text']);
    D['chip-bg'] = mix(dSurf, C.primary, .22);
    D['chip-fg'] = ensure(D['text'], D['chip-bg'], 4.5);
    D['row-hover'] = mix(dSurf, dText, .05);
    D['focus'] = ensure(dAccent, [dBg, dSurf], 3);
    D['botanical'] = C.primary;
    D['plan-floor'] = mix(dSurf, dText, .03);
    D['plan-table'] = ensure(C.primary, dSurf, 1.8, '#FFFFFF');
    D['plan-table-text'] = onColor(D['plan-table'], dText, dBg);
    D['plan-me'] = C.light;
    D['plan-me-text'] = onColor(C.light, dText, dBg);
    D['plan-vip'] = L['mid'];
    D['plan-vip-text'] = onColor(L['mid'], dText, dBg);
    D['plan-stage'] = C.primaryDark;
    D['plan-stage-text'] = onColor(C.primaryDark, dText, dBg);
    D['plan-chair'] = C.primaryDark;
    D['plan-dance'] = mix(dSurf, C.primary, .14);
    D['dark-bg'] = dBg;
    return { theme: t, light: L, dark: D };
  }

  function decoUrl(i, deco) {
    var f = DECO_FILES[deco];
    return f ? 'url("' + BASE + f[i] + '")' : 'none';
  }

  function css(theme, opts) {
    opts = opts || {};
    var k = tokens(theme), t = k.theme;
    var line = function (o) { return Object.keys(o).map(function (n) { return '--' + n + ':' + o[n] + ';'; }).join(''); };
    var r = t.radius;
    var common = '--font-display:' + fontStack(t.fonts.display, 'display') + ';' +
      '--font-script:' + fontStack(t.fonts.script, 'script') + ';' +
      '--font-ui:' + fontStack(t.fonts.body, 'body') + ';' +
      '--radius:' + r + 'px;--radius-ui:' + Math.round(r * .7) + 'px;--radius-sm:' + Math.round(r * .45) + 'px;' +
      '--deco-tl:' + decoUrl(0, t.decoration) + ';--deco-br:' + decoUrl(1, t.decoration) + ';';
    var s = ':root{' + line(k.light) + common + '}';
    if (opts.darkMode !== false) s += '@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){' + line(k.dark) + '}}';
    return s;
  }

  /* ---------- Apply to a document ---------- */
  var current = null;
  function apply(theme, opts) {
    opts = opts || {};
    var doc = opts.doc || document, root = doc.documentElement;
    var t = normalize(theme);
    var darkMode = opts.darkMode != null ? opts.darkMode : (window.SEAT_CONFIG || {}).darkMode !== false;
    var style = doc.getElementById('theme-vars');
    if (!style) {
      style = doc.createElement('style');
      style.id = 'theme-vars';
      doc.head.appendChild(style);
    }
    style.textContent = css(t, { darkMode: darkMode });
    if (!darkMode) {
      root.setAttribute('data-theme', 'light');
      var cs = doc.querySelector('meta[name="color-scheme"]');
      if (cs) cs.content = 'light';
    }
    root.setAttribute('data-decoration', t.decoration);
    root.setAttribute('data-effect', t.effect);
    root.setAttribute('data-theme-id', t.id);
    loadFonts(t.fonts, doc);
    var k = tokens(t);
    doc.querySelectorAll('meta[name="theme-color"]').forEach(function (m) {
      m.content = /dark/.test(m.getAttribute('media') || '') && darkMode ? k.dark.bg : k.light.bg;
    });
    current = t;
    applyLogo(doc);
    try { window.dispatchEvent(new CustomEvent('themechange', { detail: t })); } catch (e) { /* old browsers */ }
    return t;
  }
  // The couple's own monogram/logo replaces the script initials wherever there is a .monogram.
  function applyLogo(doc) {
    doc = doc || document;
    var logo = current && current.logo;
    doc.querySelectorAll('.monogram').forEach(function (m) {
      var img = m.querySelector('.monogram-logo');
      if (logo) {
        if (!img) { img = doc.createElement('img'); img.className = 'monogram-logo'; img.alt = ''; m.appendChild(img); }
        if (img.getAttribute('src') !== logo) img.src = logo;
      } else if (img) img.remove();
      m.classList.toggle('has-logo', !!logo);
    });
  }

  /* ======================= Palette generator ======================= */
  // Builds a full palette from one motif colour: tints, a deep shade and a complementary accent.
  function generate(hex, base) {
    var p = hexToHsl(hex);
    var s = p.s, h = p.h;
    var primary = hsl(h, s, clamp(p.l, .32, .66));
    var accentHue = (h + 180) % 360;
    var accent = s < .08 ? '#C9A96E' : hsl(accentHue, .42, .64);  // near-grey motif: classic champagne
    var colors = {
      background: hsl(h, Math.min(s, .35) * .45, .975),
      card: '#FFFFFF',
      primary: primary,
      primaryDark: hsl(h, Math.min(s * 1.05, .9), clamp(hexToHsl(primary).l - .2, .18, .4)),
      light: hsl(h, Math.min(s, .5) * .75, .91),
      accent: accent,
      text: hsl(h, Math.min(s, .4) * .8, .14),
      muted: hsl(h, Math.min(s, .25) * .45, .48),
      tableHighlight: null,
      ring: hsl(accentHue, .5, .55)
    };
    colors.tableHighlight = colors.primaryDark;
    var out = normalize(Object.assign({}, base || DEFAULT, { colors: colors }));
    delete out.dark;
    return out;
  }

  /* ======================= Contrast report ======================= */
  // Checks the theme's own colour pairs. Small text is fixed automatically,
  // but the editor shows what was weak so the couple can choose better colours.
  function contrastIssues(theme) {
    var t = normalize(theme), C = t.colors, k = tokens(t), out = [];
    // minor = adjusted automatically and expected (soft greys, thin rings); everything else is a real warning
    function chk(label, fg, bg, need, fixed, minor) {
      var r = contrast(fg, bg);
      if (r < need) out.push({ label: label, ratio: Math.round(r * 100) / 100, need: need, fg: fg, bg: bg, fixed: fixed, minor: !!minor });
    }
    chk('Text on background', C.text, C.background, 4.5, contrast(k.light.text, C.background) >= 4.5);
    chk('Text on cards', C.text, C.card, 4.5, contrast(k.light.text, C.card) >= 4.5);
    chk('Muted text on cards', C.muted, C.card, 4.5, true, true);
    chk('Button text', k.light['btn-fg'], k.light['btn-bg'], 4.5, false);
    chk('Table number on highlighted table', k.light['plan-me-text'], C.tableHighlight, 4.5, false);
    chk('Stage label', k.light['plan-stage-text'], C.primaryDark, 4.5, false);
    chk('Highlight ring on cards', C.ring, C.card, 3, true, true);
    chk('Dark mode text', k.dark.text, k.dark.surface, 4.5, false);
    return out;
  }

  /* ======================= Choosing & loading ======================= */
  // Read from ?query or #hash (the hash survives servers that redirect qr.html to /qr).
  function param(name) {
    var re = new RegExp('[?&#]' + name + '=([^&#]*)');
    var m = re.exec(location.search) || re.exec(location.hash);
    return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : null;
  }
  var PREVIEW = param('preview') === '1';
  function readDraftTheme() {
    if (!PREVIEW) return null;
    try { var d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); return d && d.theme ? d.theme : null; } catch (e) { return null; }
  }
  function wantedId(cfg) {
    var p = param('theme');
    if (p) return p.trim().toLowerCase();
    return cfg && typeof cfg.theme === 'string' && cfg.theme ? cfg.theme : DEFAULT.id;
  }
  function readCache() { try { return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch (e) { return null; } }
  function writeCache(t) { try { localStorage.setItem(CACHE_KEY, JSON.stringify(t)); } catch (e) { /* ignore */ } }

  var themesPromise = null;
  function loadThemes() {
    if (!themesPromise) {
      themesPromise = fetch(BASE + 'themes.json', { cache: 'no-cache' }).then(function (r) {
        if (!r.ok) throw new Error('themes.json (HTTP ' + r.status + ')');
        return r.json();
      }).then(function (list) {
        return (Array.isArray(list) ? list : (list && list.themes) || []).map(normalize);
      });
    }
    return themesPromise;
  }

  // Applies the right theme as early as possible, and hides the page briefly
  // only when it has to wait for themes.json (first visit with a non-default theme).
  function boot(cfg) {
    cfg = cfg || window.SEAT_CONFIG || {};
    var root = document.documentElement;
    var draft = readDraftTheme();
    if (draft) { apply(draft); return Promise.resolve(current); }
    // Published through the editor (live.js): the copy this browser saw last, refreshed by setLive().
    var live = window.SeatLive && window.SeatLive.early && window.SeatLive.early.theme;
    if (live && !param('theme')) { apply(live); return Promise.resolve(current); }
    if (cfg.theme && typeof cfg.theme === 'object') { apply(fromLegacy(cfg.theme, cfg.darkTheme)); return Promise.resolve(current); }
    var id = wantedId(cfg), cached = readCache();
    var early = cached && cached.id === id ? cached : id === DEFAULT.id ? DEFAULT : null;
    if (early) apply(early);
    else {
      root.classList.add('theme-pending');
      apply(DEFAULT);
    }
    var safety = setTimeout(function () { root.classList.remove('theme-pending'); }, 2500);
    return loadThemes().then(function (list) {
      if (liveSet) return current;
      var t = list.filter(function (x) { return x.id === id; })[0];
      if (!t) {
        if (param('theme')) console.warn('Theme "' + id + '" is not in themes.json. Showing the default.');
        t = list.filter(function (x) { return x.id === wantedId({ theme: cfg.theme }); })[0] || DEFAULT;
      }
      if (!early || JSON.stringify(normalize(early)) !== JSON.stringify(t)) apply(t);
      if (t.id === id) writeCache(t);
      return current;
    }, function (err) {
      if (!early && !liveSet) apply(DEFAULT);
      if (location.protocol !== 'file:') console.warn('Could not load themes.json, using the default theme.', err.message);
      return current;
    }).then(function (t) {
      clearTimeout(safety);
      root.classList.remove('theme-pending');
      return t;
    });
  }

  // The published theme from the database (live.js). A ?theme= link still shows the theme it asks for.
  var liveSet = false;
  function setLive(t) {
    if (param('theme')) return;
    liveSet = true;
    if (JSON.stringify(normalize(t)) !== JSON.stringify(current)) apply(t);
    document.documentElement.classList.remove('theme-pending');
  }

  // In the editor's live preview, follow the draft as it changes.
  if (PREVIEW) {
    window.addEventListener('storage', function (e) {
      if (e.key !== DRAFT_KEY) return;
      var t = readDraftTheme();
      if (t && JSON.stringify(normalize(t)) !== JSON.stringify(current)) apply(t);
    });
  }

  // Colours for the celebration effect, taken from the active theme.
  function effectColors() {
    var C = (current || DEFAULT).colors;
    return [C.ring, C.accent, mix(C.light, C.primary, .5), C.primary, mix(C.accent, '#FFFFFF', .35), C.light];
  }

  window.Theme = {
    DEFAULT: DEFAULT, FONT_PAIRS: FONT_PAIRS, DECORATIONS: DECORATIONS, EFFECTS: EFFECTS, COLOR_KEYS: COLOR_KEYS,
    normalize: normalize, tokens: tokens, css: css, apply: apply, applyLogo: applyLogo, loadFonts: loadFonts, fontsUrl: fontsUrl,
    generate: generate, contrastIssues: contrastIssues, loadThemes: loadThemes, wantedId: wantedId, boot: boot, setLive: setLive,
    effectColors: effectColors, get current() { return current; },
    color: { hexToRgb: hexToRgb, rgbToHex: rgbToHex, hexToHsl: hexToHsl, hsl: hsl, mix: mix, contrast: contrast, ensure: ensure, onColor: onColor, isHex: isHex },
    BASE: BASE
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { applyLogo(); });
  window.Theme.ready = window.SEAT_NO_THEME_BOOT ? Promise.resolve(null) : boot();
})();
