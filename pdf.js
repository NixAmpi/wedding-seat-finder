/* Print-ready PDFs for the editor (admin.html → "Export PDF" tab).
   Everything happens in the browser: nothing is uploaded.

   How it works: each document is laid out once as a list of drawing operations
   (rectangles, circles, lines, text, SVG artwork). The same list is then drawn
   - into a PDF with jsPDF (+ svg2pdf.js for the theme's decorations),
   - as SVG for the page-1 preview,
   - and as SVG pages for the Print fallback (window.print) if the PDF library can't load.
   Text is measured with the very same TTF files that get embedded in the PDF,
   so what the preview shows is what the PDF prints.

   Outside requests (only when you use this tab): jsPDF, svg2pdf.js, JSZip and
   qrcode.js from public CDNs (pinned versions with integrity checks), and the
   theme's fonts as TTF files from the Fontsource CDN (Google Fonts only serves
   WOFF2 to browsers, which jsPDF can't embed). */
(function () {
  'use strict';

  var T = window.Theme, TC = T.color, P = window.SeatPlan, E = window.EventInfo;
  var IN = 72, MM = 72 / 25.4;

  /* ======================= Libraries (loaded on first use) ======================= */
  var CDN = {
    jspdf: ['https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js', 'sha384-en/ztfPSRkGfME4KIm05joYXynqzUgbsG5nMrj/xEFAHXkeZfO3yMK8QQ+mP7p1/',
      function () { return window.jspdf && window.jspdf.jsPDF; }],
    svg2pdf: ['https://cdn.jsdelivr.net/npm/svg2pdf.js@2.2.4/dist/svg2pdf.umd.min.js', 'sha384-HoxAKaOOcVifYbcey45SDVl9ja1q3b04qwykef9f6tzQAkkmNNGH3lclNdTquUX9',
      function () { return window.svg2pdf; }],
    jszip: ['https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js', 'sha384-+mbV2IY1Zk/X1p/nWllGySJSUN8uMs+gUAN10Or95UBH0fpj6GfKgPmgC5EXieXG',
      function () { return window.JSZip; }],
    qrcode: ['https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js', 'sha384-3zSEDfvllQohrq0PHL1fOXJuC/jSOO34H46t6UQfobFOmxE5BpjjaIJY5F2/bMnU',
      function () { return window.QRCode; }]
  };
  var loading = {};
  function lib(name) {
    var c = CDN[name];
    if (c[2]()) return Promise.resolve(c[2]());
    if (loading[name]) return loading[name];
    loading[name] = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = c[0]; s.integrity = c[1]; s.crossOrigin = 'anonymous'; s.referrerPolicy = 'no-referrer';
      s.onload = function () { if (c[2]()) resolve(c[2]()); else { delete loading[name]; reject(new Error(name + ' did not start')); } };
      s.onerror = function () { delete loading[name]; s.remove(); reject(new Error('Could not load ' + name + '. Check the internet connection.')); };
      document.head.appendChild(s);
    });
    return loading[name];
  }

  /* ======================= Sizes, documents, options ======================= */
  var SIZES = {
    a6: [297.64, 419.53], a4: [595.28, 841.89], a3: [841.89, 1190.55], a2: [1190.55, 1683.78],
    letter: [612, 792], '18x24': [18 * IN, 24 * IN], '24x36': [24 * IN, 36 * IN], '4x6': [4 * IN, 6 * IN], '5x7': [5 * IN, 7 * IN]
  };
  var SIZE_NAMES = { a4: 'A4', a3: 'A3', a2: 'A2', a6: 'A6', letter: 'US Letter', '18x24': '18 × 24 in', '24x36': '24 × 36 in', '4x6': '4 × 6 in', '5x7': '5 × 7 in' };
  var MARGINS = { narrow: 10, normal: 15, wide: 20 }; // mm
  var DOCS = [
    { id: 'poster', name: 'Seating Chart Poster', file: 'Seating-Chart' },
    { id: 'byTable', name: 'Guest List by Table', file: 'Guest-List-by-Table' },
    { id: 'alpha', name: 'Alphabetical Guest List', file: 'Alphabetical-Guest-List' },
    { id: 'cards', name: 'Table Number Cards', file: 'Table-Number-Cards' },
    { id: 'qr', name: 'QR Stand Card', file: 'QR-Stand-Card' }
  ];
  var DEFAULTS = {
    color: 'theme', margin: 'normal', seatCounts: true, showQr: true,
    posterSize: 'a2', posterOrient: 'portrait',
    listSize: 'a4', listOrient: 'portrait',
    cardSize: '4x6', perPage: 2, cardSheet: 'a4', cardNames: true
  };
  function docInfo(id) { for (var i = 0; i < DOCS.length; i++) if (DOCS[i].id === id) return DOCS[i]; return null; }
  function paper(key, orient) {
    var s = SIZES[key] || SIZES.a4, a = Math.min(s[0], s[1]), b = Math.max(s[0], s[1]);
    return orient === 'landscape' ? [b, a] : [a, b];
  }

  /* ======================= Fonts ======================= */
  // Each role is one font file. Weights are tried in order until the font has one.
  var ROLES = {
    display: ['display', [[600, 'normal'], [500, 'normal'], [700, 'normal'], [400, 'normal']]],
    displayItalic: ['display', [[500, 'italic'], [400, 'italic'], [600, 'italic'], [500, 'normal'], [400, 'normal']]],
    ui: ['body', [[400, 'normal']]],
    uiBold: ['body', [[600, 'normal'], [500, 'normal'], [700, 'normal'], [400, 'normal']]],
    script: ['script', [[400, 'normal']]]
  };
  // Used only if a font file can't be fetched: the PDF's built-in fonts.
  var FALLBACK = {
    display: ['times', 'bold', 'Georgia, "Times New Roman", serif', '700', 'normal'],
    displayItalic: ['times', 'italic', 'Georgia, "Times New Roman", serif', '400', 'italic'],
    ui: ['helvetica', 'normal', 'Helvetica, Arial, sans-serif', '400', 'normal'],
    uiBold: ['helvetica', 'bold', 'Helvetica, Arial, sans-serif', '700', 'normal'],
    script: ['times', 'italic', 'Georgia, "Times New Roman", serif', '400', 'italic']
  };
  var fontFiles = {}, fontSets = {}, fontSetCount = 0;
  function fontId(family) { return String(family).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
  function fetchFont(family, weight, style) {
    var url = 'https://cdn.jsdelivr.net/fontsource/fonts/' + fontId(family) + '@latest/latin-' + weight + '-' + style + '.ttf';
    if (!fontFiles[url]) {
      fontFiles[url] = fetch(url).then(function (r) { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
        .catch(function () { delete fontFiles[url]; return null; });
    }
    return fontFiles[url];
  }
  function toB64(buf) {
    var b = new Uint8Array(buf), s = '', CH = 0x8000;
    for (var i = 0; i < b.length; i += CH) s += String.fromCharCode.apply(null, b.subarray(i, i + CH));
    return btoa(s);
  }
  function fallbackFont(role) {
    var f = FALLBACK[role];
    return { pdf: f[0], pdfStyle: f[1], css: f[2], cssWeight: f[3], cssStyle: f[4], family: f[0], embedded: false };
  }
  // The theme's fonts as TTF: bytes for the PDF, and the same bytes registered as browser fonts
  // (under private names) so measuring and the preview use exactly the PDF's letter widths.
  function loadFonts(theme) {
    var key = JSON.stringify(theme.fonts);
    if (fontSets[key]) return fontSets[key];
    var tag = 'pdffont' + (++fontSetCount);
    fontSets[key] = Promise.all(Object.keys(ROLES).map(function (role) {
      var fam = theme.fonts[ROLES[role][0]], tries = ROLES[role][1];
      function attempt(i) {
        if (!fam || i >= tries.length) return Promise.resolve(null);
        return fetchFont(fam, tries[i][0], tries[i][1]).then(function (buf) { return buf ? { buf: buf, w: tries[i][0], s: tries[i][1] } : attempt(i + 1); });
      }
      return attempt(0).then(function (f) {
        if (!f || typeof FontFace === 'undefined') return [role, fallbackFont(role)];
        var name = tag + '-' + role, face = new FontFace(name, f.buf);
        return face.load().then(function () {
          document.fonts.add(face);
          return [role, { pdf: name, pdfStyle: 'normal', css: '"' + name + '"', cssWeight: 'normal', cssStyle: 'normal', family: fam + ' ' + f.w + (f.s === 'italic' ? ' italic' : ''), b64: toB64(f.buf), embedded: true }];
        }, function () { return [role, fallbackFont(role)]; });
      });
    })).then(function (pairs) { var o = {}; pairs.forEach(function (p) { o[p[0]] = p[1]; }); return o; });
    fontSets[key].then(function (F) { if (!Object.keys(F).some(function (k) { return F[k].embedded; })) delete fontSets[key]; }); // retry later if offline
    return fontSets[key];
  }

  /* ======================= Measuring & fitting text ======================= */
  var mctx = document.createElement('canvas').getContext('2d');
  function cssFont(f, size) { return f.cssStyle + ' ' + f.cssWeight + ' ' + size + 'px ' + f.css; }
  // width in pt of str at size pt; ls = extra space after each letter, in pt
  function textW(F, role, size, str, ls) {
    str = String(str);
    mctx.font = cssFont(F[role], size);
    return mctx.measureText(str).width + (ls || 0) * Math.max(0, str.length - 1);
  }
  // largest size from max down to min at which str fits width (lsEm = letter spacing in em)
  function fitSize(F, role, str, max, min, width, lsEm) {
    var s = max;
    while (s > min && textW(F, role, s, str, (lsEm || 0) * s) > width) s = Math.max(min, s * 0.96);
    return s;
  }
  // word-wrap; a single word wider than the line is broken with a hyphen
  function wrap(F, role, size, str, width, lsEm) {
    var ls = (lsEm || 0) * size, lines = [], cur = '';
    String(str).split(/\s+/).filter(Boolean).forEach(function (w) {
      var t = cur ? cur + ' ' + w : w;
      if (textW(F, role, size, t, ls) <= width) { cur = t; return; }
      if (cur) lines.push(cur);
      while (w.length > 1 && textW(F, role, size, w, ls) > width) {
        var k = w.length - 1;
        while (k > 1 && textW(F, role, size, w.slice(0, k) + '-', ls) > width) k--;
        lines.push(w.slice(0, k) + '-');
        w = w.slice(k);
      }
      cur = w;
    });
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  }
  // a little smaller if that makes it fit on one line, otherwise wrapped at the normal size: { size, lines }
  function fitOrWrap(F, role, str, size, width, minScale) {
    var s = fitSize(F, role, str, size, size * (minScale || 0.85), width);
    if (textW(F, role, s, str) <= width) return { size: s, lines: [String(str)] };
    return { size: size, lines: wrap(F, role, size, str, width) };
  }

  /* ======================= Page model ======================= */
  function Page(w, h) { this.w = w; this.h = h; this.ops = []; }
  Page.prototype.rect = function (x, y, w, h, o) { o = o || {}; this.ops.push({ t: 'rect', x: x, y: y, w: w, h: h, r: o.r || 0, fill: o.fill || null, stroke: o.stroke || null, lw: o.lw || 1, dash: o.dash || null }); };
  Page.prototype.circle = function (x, y, r, o) { o = o || {}; this.ops.push({ t: 'circle', x: x, y: y, r: r, fill: o.fill || null, stroke: o.stroke || null, lw: o.lw || 1 }); };
  // polygon / polyline through absolute points [[x,y],…]; closed = filled shape
  Page.prototype.poly = function (pts, o) { o = o || {}; if (pts && pts.length > 1) this.ops.push({ t: 'poly', pts: pts, closed: !!o.closed, fill: o.fill || null, stroke: o.stroke || null, lw: o.lw || 1, dash: o.dash || null, cap: o.cap || 'round' }); };
  Page.prototype.line = function (x1, y1, x2, y2, o) { o = o || {}; this.ops.push({ t: 'line', x: x1, y: y1, x2: x2, y2: y2, stroke: o.stroke || '#000000', lw: o.lw || 1, dash: o.dash || null, cap: o.cap || 'butt' }); };
  // text at baseline y; align left/center/right; ls in em; box = [left, right] it must stay inside (checked by the tests)
  Page.prototype.text = function (F, str, x, y, o) {
    o = o || {};
    str = String(str);
    var size = o.size || 10, role = o.font || 'ui', ls = (o.ls || 0) * size, w = textW(F, role, size, str, ls);
    var x0 = o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x;
    this.ops.push({ t: 'text', s: str, x: x0, y: y, w: w, size: size, font: role, color: o.color || '#000000', ls: ls, box: o.box || null });
    return w;
  };
  Page.prototype.art = function (svg, x, y, w, h) { if (svg) this.ops.push({ t: 'svg', x: x, y: y, w: w, h: h, vb: svg.vb, inner: svg.inner }); };
  Page.prototype.image = function (img, x, y, w, h) { if (img) this.ops.push({ t: 'image', x: x, y: y, w: w, h: h, src: img.src, fmt: img.fmt }); };

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function n2(v) { return Math.round(v * 100) / 100; }

  /* ======================= Renderer: SVG (preview + print fallback) ======================= */
  function svgPage(pg, F) {
    var o = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + n2(pg.w) + ' ' + n2(pg.h) + '" width="' + n2(pg.w) + 'pt" height="' + n2(pg.h) + 'pt">'];
    function paint(op) {
      return ' fill="' + (op.fill || 'none') + '"' + (op.stroke ? ' stroke="' + op.stroke + '" stroke-width="' + n2(op.lw) + '"' + (op.dash ? ' stroke-dasharray="' + op.dash.join(' ') + '"' : '') : '');
    }
    pg.ops.forEach(function (op) {
      switch (op.t) {
        case 'rect': o.push('<rect x="' + n2(op.x) + '" y="' + n2(op.y) + '" width="' + n2(op.w) + '" height="' + n2(op.h) + '"' + (op.r ? ' rx="' + n2(op.r) + '"' : '') + paint(op) + '/>'); break;
        case 'circle': o.push('<circle cx="' + n2(op.x) + '" cy="' + n2(op.y) + '" r="' + n2(op.r) + '"' + paint(op) + '/>'); break;
        case 'line': o.push('<line x1="' + n2(op.x) + '" y1="' + n2(op.y) + '" x2="' + n2(op.x2) + '" y2="' + n2(op.y2) + '" stroke="' + op.stroke + '" stroke-width="' + n2(op.lw) + '" stroke-linecap="' + op.cap + '"' + (op.dash ? ' stroke-dasharray="' + op.dash.join(' ') + '"' : '') + '/>'); break;
        case 'poly':
          o.push('<' + (op.closed ? 'polygon' : 'polyline') + ' points="' + op.pts.map(function (p) { return n2(p[0]) + ',' + n2(p[1]); }).join(' ') + '"' + paint(op) +
            (op.stroke ? ' stroke-linecap="' + op.cap + '" stroke-linejoin="round"' : '') + '/>');
          break;
        case 'text':
          var f = F[op.font];
          o.push('<text x="' + n2(op.x) + '" y="' + n2(op.y) + '" font-family="' + esc(f.css) + '" font-weight="' + f.cssWeight + '" font-style="' + f.cssStyle + '" font-size="' + n2(op.size) + '" fill="' + op.color + '"' +
            (op.ls ? ' letter-spacing="' + n2(op.ls) + '"' : '') + ' xml:space="preserve">' + esc(op.s) + '</text>');
          break;
        case 'svg': o.push('<svg x="' + n2(op.x) + '" y="' + n2(op.y) + '" width="' + n2(op.w) + '" height="' + n2(op.h) + '" viewBox="' + op.vb + '" preserveAspectRatio="xMidYMid meet">' + op.inner + '</svg>'); break;
        case 'image': o.push('<image href="' + esc(op.src) + '" x="' + n2(op.x) + '" y="' + n2(op.y) + '" width="' + n2(op.w) + '" height="' + n2(op.h) + '" preserveAspectRatio="xMidYMid meet"/>'); break;
      }
    });
    o.push('</svg>');
    return o.join('');
  }

  /* ======================= Renderer: PDF (jsPDF + svg2pdf.js) ======================= */
  function toPdf(res, base) {
    var F = base.F, pages = res.pages, needsArt = pages.some(function (p) { return p.ops.some(function (op) { return op.t === 'svg'; }); });
    return lib('jspdf').then(function (JsPDF) {
      return (needsArt ? lib('svg2pdf').catch(function () { return null; }) : Promise.resolve(null)).then(function (svgLib) {
        var p0 = pages[0];
        var doc = new JsPDF({ unit: 'pt', format: [p0.w, p0.h], orientation: p0.w > p0.h ? 'l' : 'p', compress: true, putOnlyUsedFonts: true });
        var done = {};
        Object.keys(F).forEach(function (role) {
          var f = F[role];
          if (!f.embedded || done[f.pdf]) return;
          doc.addFileToVFS(f.pdf + '.ttf', f.b64);
          doc.addFont(f.pdf + '.ttf', f.pdf, 'normal');
          done[f.pdf] = true;
        });
        var chain = Promise.resolve();
        pages.forEach(function (pg, i) {
          chain = chain.then(function () {
            if (i) doc.addPage([pg.w, pg.h], pg.w > pg.h ? 'l' : 'p');
            return drawPdfOps(doc, pg, F, svgLib);
          });
        });
        return chain.then(function () {
          doc.setProperties({ title: res.title, subject: res.title + ' · ' + base.ev.names, author: base.ev.names, creator: 'Find your Seat' });
          return doc;
        });
      });
    });
  }
  function pdfStyle(doc, op) {
    if (op.fill) doc.setFillColor(op.fill);
    if (op.stroke) { doc.setDrawColor(op.stroke); doc.setLineWidth(op.lw); }
    doc.setLineDashPattern(op.dash || [], 0);
    return op.fill && op.stroke ? 'FD' : op.fill ? 'F' : op.stroke ? 'S' : null;
  }
  function drawPdfOps(doc, pg, F, svgLib) {
    var chain = Promise.resolve();
    pg.ops.forEach(function (op) {
      chain = chain.then(function () {
        var st;
        switch (op.t) {
          case 'rect':
            st = pdfStyle(doc, op);
            if (!st) return;
            if (op.r) doc.roundedRect(op.x, op.y, op.w, op.h, op.r, op.r, st); else doc.rect(op.x, op.y, op.w, op.h, st);
            return;
          case 'circle':
            st = pdfStyle(doc, op);
            if (st) doc.circle(op.x, op.y, op.r, st);
            return;
          case 'line':
            doc.setDrawColor(op.stroke); doc.setLineWidth(op.lw); doc.setLineDashPattern(op.dash || [], 0); doc.setLineCap(op.cap === 'round' ? 'round' : 'butt');
            doc.line(op.x, op.y, op.x2, op.y2);
            doc.setLineCap('butt');
            return;
          case 'poly':
            st = pdfStyle(doc, op);
            if (!st) return;
            if (!op.closed) st = 'S';
            var segs = [];
            for (var i = 1; i < op.pts.length; i++) segs.push([op.pts[i][0] - op.pts[i - 1][0], op.pts[i][1] - op.pts[i - 1][1]]);
            doc.setLineCap(op.cap === 'round' ? 'round' : 'butt');
            doc.setLineJoin('round');
            doc.lines(segs, op.pts[0][0], op.pts[0][1], [1, 1], st, op.closed);
            doc.setLineCap('butt');
            doc.setLineJoin('miter');
            return;
          case 'text':
            var f = F[op.font];
            doc.setFont(f.pdf, f.pdfStyle); doc.setFontSize(op.size); doc.setTextColor(op.color);
            doc.text(op.s, op.x, op.y, { charSpace: op.ls || 0, baseline: 'alphabetic' });
            return;
          case 'image':
            try { doc.addImage(op.src, op.fmt, op.x, op.y, op.w, op.h); } catch (e) { /* unreadable logo: leave it out */ }
            return;
          case 'svg':
            if (!svgLib) return;
            var host = document.createElement('div');
            host.style.cssText = 'position:fixed;left:-10000px;top:0;width:10px;height:10px;overflow:hidden';
            host.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + op.vb + '">' + op.inner + '</svg>';
            document.body.appendChild(host);
            var el = host.firstChild, opts = { x: op.x, y: op.y, width: op.w, height: op.h };
            var p = doc.svg ? doc.svg(el, opts) : svgLib.svg2pdf(el, doc, opts);
            return Promise.resolve(p).then(function () { host.remove(); }, function () { host.remove(); });
        }
      });
    });
    return chain;
  }

  /* ======================= Assets: decorations, logo, QR ======================= */
  var DECO = {
    eucalyptus: ['assets/eucalyptus.svg', 'assets/sprig.svg'],
    roses: ['assets/deco/roses-tl.svg', 'assets/deco/roses-br.svg'],
    'baby-breath': ['assets/deco/baby-breath-tl.svg', 'assets/deco/baby-breath-br.svg'],
    geometric: ['assets/deco/geometric-tl.svg', 'assets/deco/geometric-br.svg']
  };
  var textCache = {};
  function getText(url) {
    if (!textCache[url]) textCache[url] = fetch(url).then(function (r) { if (!r.ok) throw new Error(url); return r.text(); }).catch(function () { delete textCache[url]; return null; });
    return textCache[url];
  }
  // the decoration files are masks drawn in black; the colour is swapped in per document
  function parseSvg(text) {
    if (!text) return null;
    var vb = /viewBox="([^"]+)"/.exec(text);
    var inner = text.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')
      .replace(/<defs>[\s\S]*?<\/defs>/g, '').replace(/\sfilter="[^"]*"/g, ''); // watercolour filters don't print
    return { vb: vb ? vb[1] : '0 0 300 300', inner: inner };
  }
  function tint(svg, color) {
    if (!svg || !color) return null;
    return { vb: svg.vb, inner: svg.inner.replace(/#000000|#000\b|"black"/g, function (m) { return m === '"black"' ? '"' + color + '"' : color; }) };
  }
  function loadImage(src) {
    return new Promise(function (resolve) {
      var im = new Image();
      im.onload = function () { resolve(im); };
      im.onerror = function () { resolve(null); };
      im.src = src;
    });
  }
  // logo as PNG/JPEG for the PDF (SVG and WebP logos are converted to PNG at print resolution)
  function prepareLogo(src) {
    if (!src) return Promise.resolve(null);
    return loadImage(src).then(function (im) {
      if (!im || !im.naturalWidth && !/^data:image\/svg/.test(src)) return null;
      var w = im.naturalWidth || 600, h = im.naturalHeight || 600, m = /^data:image\/(png|jpe?g)/i.exec(src);
      if (m) return { src: src, fmt: m[1].toUpperCase().replace('JPG', 'JPEG'), ratio: w / h };
      var k = 1200 / Math.max(w, h), c = document.createElement('canvas');
      c.width = Math.round(w * k); c.height = Math.round(h * k);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      return { src: c.toDataURL('image/png'), fmt: 'PNG', ratio: w / h };
    });
  }
  var qrCache = {};
  function qrMatrix(text) {
    if (!text) return Promise.resolve(null);
    if (!qrCache[text]) {
      qrCache[text] = lib('qrcode').then(function (Q) {
        var q = new Q(document.createElement('div'), { text: text, width: 64, height: 64, correctLevel: Q.CorrectLevel.H });
        var m = q._oQRCode, n = m.getModuleCount(), rows = [];
        for (var r = 0; r < n; r++) { var row = []; for (var c = 0; c < n; c++) row.push(m.isDark(r, c)); rows.push(row); }
        return rows;
      }).catch(function () { delete qrCache[text]; return null; });
    }
    return qrCache[text];
  }

  /* ======================= Data ======================= */
  var collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  function isNumeric(l) { return /^\d+$/.test(String(l).trim()); }
  function tableTitle(o) { var l = String(o.label != null ? o.label : o.id).trim(); return isNumeric(l) ? 'Table ' + l : l; }
  function shortLabel(o) { return String(o.label != null ? o.label : o.id).trim(); }
  // VIP tables first, then 1, 2, 3... in natural order (10 after 9)
  function tableOrder(a, b) {
    var va = a.type === 'rect' ? 0 : 1, vb = b.type === 'rect' ? 0 : 1;
    return va !== vb ? va - vb : collator.compare(shortLabel(a), shortLabel(b));
  }
  function model(layout, guests) {
    var tables = layout.objects.filter(function (o) { return P.isSeatable(o); }).slice().sort(tableOrder);
    var by = {}, unseated = [], all = [];
    tables.forEach(function (t) { by[t.id] = []; });
    guests.forEach(function (g) {
      var name = String(g.name || '').trim();
      if (!name) return;
      var o = P.findObject(layout, g.table);
      if (o) by[o.id].push(name); else unseated.push({ name: name, note: String(g.table || '').trim() });
      all.push({ name: name, table: o ? shortLabel(o) : '', missing: !o && !!String(g.table || '').trim() });
    });
    var byName = function (a, b) { return collator.compare(a, b); };
    return {
      tables: tables.map(function (o) { return { o: o, title: tableTitle(o), short: shortLabel(o), guests: by[o.id].sort(byName), seats: o.seats || 0 }; }),
      unseated: unseated.sort(function (a, b) { return byName(a.name, b.name); }),
      all: all.sort(function (a, b) { return byName(a.name, b.name); }),
      count: all.length
    };
  }

  function palette(theme, bw) {
    var C = theme.colors, k = T.tokens(theme).light, W = '#FFFFFF';
    if (bw) {
      return { bw: true, bg: W, card: W, text: '#000000', soft: '#4A4A4A', accent: '#000000', gold: '#000000', rule: '#8C8C8C', faint: '#D6D6D6', head: '#000000',
        table: W, tableText: '#000000', tableStroke: '#000000', vip: W, vipText: '#000000', stage: '#E6E6E6', stageText: '#000000',
        dance: '#F2F2F2', danceText: '#3A3A3A', chair: '#9A9A9A', deco: null, warn: '#000000', qr: '#000000', band: '#EDEDED', bandText: '#000000', frame: '#000000' };
    }
    return {
      bw: false, bg: C.background, card: C.card, text: TC.ensure(k.text, [W, C.background], 4.5), soft: TC.ensure(k['text-soft'], [W, C.background], 4.5, C.text),
      accent: TC.ensure(C.accent, [W, C.background], 3, C.text), gold: C.accent, rule: k['field-line'], faint: C.light,
      head: TC.ensure(C.primaryDark, [W, C.light], 4.5, C.text),
      table: k['plan-table'], tableText: k['plan-table-text'], tableStroke: null, vip: k['plan-vip'], vipText: k['plan-vip-text'],
      stage: k['plan-stage'], stageText: k['plan-stage-text'], dance: k['plan-dance'], danceText: TC.ensure(C.muted, C.light, 4.5, C.text),
      chair: TC.mix(C.background, C.primary, 0.55), deco: TC.mix(C.background, C.primary, 0.42), warn: '#B3261E',
      qr: TC.ensure(C.text, W, 7, '#000000'), band: C.light, bandText: TC.ensure(mix3(C.primaryDark, C.text), C.light, 4.5, C.text), frame: C.accent
    };
  }
  function mix3(a, b) { return TC.mix(a, b, 0.45); }

  /* ======================= Shared pieces ======================= */
  function monogram(pg, b, pal, cx, cy, r) {
    pg.circle(cx, cy, r, { fill: pal.bw ? '#FFFFFF' : pal.card, stroke: pal.gold, lw: Math.max(0.6, r * 0.045) });
    pg.circle(cx, cy, r * 0.87, { stroke: pal.bw ? '#8C8C8C' : TC.mix(pal.card, pal.gold, 0.7), lw: Math.max(0.3, r * 0.02) });
    if (b.logo) {
      var s = r * 1.3, w = b.logo.ratio >= 1 ? s : s * b.logo.ratio, h = b.logo.ratio >= 1 ? s / b.logo.ratio : s;
      pg.image(b.logo, cx - w / 2, cy - h / 2, w, h);
      return;
    }
    var ini = b.ev.initials || '';
    var size = fitSize(b.F, 'script', ini, r * 0.72, r * 0.3, r * 1.45);
    pg.text(b.F, ini, cx, cy + size * 0.3, { font: 'script', size: size, color: pal.text, align: 'center' });
  }
  function corners(pg, b, color, x, y, w, h, size) {
    if (!color || !b.deco) return;
    pg.art(tint(b.deco[0], color), x, y, size, size);
    pg.art(tint(b.deco[1], color), x + w - size, y + h - size, size, size);
  }
  function drawQr(pg, M, x, y, size, color) {
    var n = M.length, cell = size / n, ov = Math.min(cell * 0.06, 0.4); // tiny overlap: no hairline seams between modules
    for (var r = 0; r < n; r++) {
      var c = 0;
      while (c < n) {
        if (!M[r][c]) { c++; continue; }
        var s = c;
        while (c < n && M[r][c]) c++;
        pg.rect(x + s * cell, y + r * cell, (c - s) * cell + ov, cell + ov, { fill: color });
      }
    }
  }
  function countText(t, seatCounts) {
    var n = t.guests.length;
    return seatCounts && t.seats ? n + '/' + t.seats + ' seats' : n + (n === 1 ? ' guest' : ' guests');
  }
  function metaLine(ev) { return [ev.date, ev.venue, ev.location].filter(Boolean).join(' · '); }

  /* ======================= 1. Seating Chart Poster ======================= */
  function buildPoster(b, o, pal) {
    var F = b.F, sz = paper(o.posterSize, o.posterOrient), W = sz[0], H = sz[1], pg = new Page(W, H);
    var u = Math.min(W, H) / 595.28, m = MARGINS[o.margin] * MM * Math.max(1, u * 0.75);
    if (!pal.bw) pg.rect(0, 0, W, H, { fill: pal.bg });
    corners(pg, b, pal.deco, 0, 0, W, H, Math.min(W, H) * 0.3);
    pg.rect(m * 0.6, m * 0.6, W - m * 1.2, H - m * 1.2, { stroke: pal.frame, lw: 1.1 * u });
    pg.rect(m * 0.6 + 5 * u, m * 0.6 + 5 * u, W - m * 1.2 - 10 * u, H - m * 1.2 - 10 * u, { stroke: pal.bw ? '#8C8C8C' : TC.mix(pal.bg, pal.gold, 0.6), lw: 0.45 * u });

    // header: monogram, names, date · venue
    var inner = W - 2 * m - 40 * u, y = m + 10 * u, r = 30 * u;
    monogram(pg, b, pal, W / 2, y + r, r);
    y += 2 * r + 16 * u;
    var ns = fitSize(F, 'displayItalic', b.ev.names, 36 * u, 16 * u, inner);
    var nl = textW(F, 'displayItalic', ns, b.ev.names) <= inner ? [b.ev.names] : wrap(F, 'displayItalic', ns, b.ev.names, inner);
    nl.forEach(function (l) { y += ns * 1.05; pg.text(F, l, W / 2, y, { font: 'displayItalic', size: ns, color: pal.text, align: 'center', box: [m, W - m] }); });
    var meta = metaLine(b.ev).toUpperCase();
    if (meta) {
      var ms = fitSize(F, 'ui', meta, 10 * u, 6 * u, inner, 0.2);
      y += ms * 2.1;
      pg.text(F, meta, W / 2, y, { size: ms, ls: 0.2, color: pal.soft, align: 'center', box: [m, W - m] });
    }
    y += 14 * u;
    pg.line(W / 2 - 60 * u, y, W / 2 - 8 * u, y, { stroke: pal.gold, lw: 0.8 * u });
    pg.line(W / 2 + 8 * u, y, W / 2 + 60 * u, y, { stroke: pal.gold, lw: 0.8 * u });
    pg.circle(W / 2, y, 2.4 * u, { fill: pal.gold });
    y += 14 * u;

    // footer: "Scan the QR to find your seat" + QR
    var bottom = H - m - 10 * u, qs = 74 * u, top;
    if (o.showQr && b.qr) {
      top = bottom - qs - 12 * u - 26 * u;
      var cap = 'SCAN THE QR TO FIND YOUR SEAT', cs = fitSize(F, 'uiBold', cap, 9.5 * u, 6 * u, inner, 0.2);
      pg.text(F, cap, W / 2, top + cs * 1.2, { font: 'uiBold', size: cs, ls: 0.2, color: pal.text, align: 'center', box: [m, W - m] });
      var qy = top + 26 * u, pad = 6 * u;
      pg.rect(W / 2 - qs / 2 - pad, qy - pad, qs + 2 * pad, qs + 2 * pad, { fill: '#FFFFFF', stroke: pal.bw ? '#000000' : pal.rule, lw: 0.7 * u, r: 8 * u });
      drawQr(pg, b.qr, W / 2 - qs / 2, qy, qs, pal.qr);
      var url = b.urlText;
      if (url) pg.text(F, url, W / 2, qy + qs + pad + 11 * u, { size: 7.5 * u, color: pal.soft, align: 'center', box: [m, W - m] });
      top -= 6 * u;
    } else {
      top = bottom - 18 * u;
      if (b.urlText) pg.text(F, 'Find your seat at ' + b.urlText, W / 2, bottom - 4 * u, { size: 9 * u, color: pal.soft, align: 'center', box: [m, W - m] });
    }

    drawMap(pg, b, o, pal, { x: m + 14 * u, y: y, w: W - 2 * m - 28 * u, h: top - y - 8 * u, u: u });
    return { pages: [pg], notes: [] };
  }

  // The venue map from layout.json, drawn as vectors (same shapes as the website's plan).
  function drawMap(pg, b, o, pal, area) {
    var F = b.F, L = b.layout, CAP = 6.4, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    var counts = {};
    b.M.tables.forEach(function (t) { counts[t.o.id] = t; });
    L.objects.forEach(function (ob) {
      var bb = P.bbox(ob), extra = P.isSeatable(ob) ? CAP * 1.6 : 0;
      x0 = Math.min(x0, bb.x); y0 = Math.min(y0, bb.y); x1 = Math.max(x1, bb.x + bb.w); y1 = Math.max(y1, bb.y + bb.h + extra);
    });
    if (!isFinite(x0)) return;
    var s = Math.min(area.w / (x1 - x0), area.h / (y1 - y0));
    var ox = area.x + (area.w - (x1 - x0) * s) / 2 - x0 * s, oy = area.y + (area.h - (y1 - y0) * s) / 2 - y0 * s;
    var X = function (v) { return ox + v * s; }, Y = function (v) { return oy + v * s; };
    var XY = function (p) { return [X(p[0]), Y(p[1])]; };
    var objs = L.objects.map(function (ob, i) { return { ob: ob, i: i }; })
      .sort(function (a, c) { return (P.LAYER[a.ob.type] - P.LAYER[c.ob.type]) || (a.i - c.i); })
      .map(function (x) { return x.ob; });
    var stroke = pal.tableStroke, slw = 0.7 * s;
    // A custom colour from the editor, unless the poster is black & white.
    function col(ob, fallback) { return ob.color && !pal.bw ? ob.color : fallback; }
    // Box body: a rounded rect, or a polygon when the object is rotated.
    function box(ob, style) {
      if (ob.rotation) pg.poly(P.corners(ob).map(XY), { closed: true, fill: style.fill, stroke: style.stroke, lw: style.lw });
      else pg.rect(X(ob.x), Y(ob.y), ob.w * s, ob.h * s, style);
    }
    function rotChair(ob, p) { var c = P.center(ob), q = P.rotatePt(p[0], p[1], c.x, c.y, ob.rotation || 0); return [q.x, q.y]; }
    function boxLabel(ob, font, max, color, ls, upper) {
      if (!ob.label) return;
      var c = P.center(ob), txt = upper ? String(ob.label).toUpperCase() : String(ob.label);
      var sideMin = ob.rotation ? Math.min(ob.w, ob.h) : ob.w;
      var fsz = fitSize(F, font, txt, Math.min(max, (ob.rotation ? Math.min(ob.w, ob.h) : ob.h) * 0.34) * s, 3 * s, sideMin * 0.86 * s, ls || 0);
      pg.text(F, txt, X(c.x), Y(c.y) + fsz * 0.36, { font: font, size: fsz, ls: ls || 0, color: color, align: 'center' });
    }
    objs.forEach(function (ob) {
      var fs, t;
      switch (ob.type) {
        case 'wall':
          pg.poly(ob.points.map(XY), { stroke: col(ob, pal.bw ? '#555555' : pal.stage), lw: 3.5 * s, closed: false });
          if (ob.closed) pg.line(X(ob.points[ob.points.length - 1][0]), Y(ob.points[ob.points.length - 1][1]), X(ob.points[0][0]), Y(ob.points[0][1]), { stroke: col(ob, pal.bw ? '#555555' : pal.stage), lw: 3.5 * s, cap: 'round' });
          break;
        case 'sketch':
          pg.poly(ob.points.map(XY), { stroke: col(ob, pal.soft), lw: 2 * s });
          break;
        case 'dancefloor':
          box(ob, { fill: col(ob, pal.dance), stroke: pal.bw ? '#8C8C8C' : null, lw: 0.5 * s, r: Math.min(18, ob.h / 3) * s });
          fs = Math.min(8.5, ob.h * 0.16, ob.w * 1.4 / Math.max(1, ob.label.length) / 0.75) * s;
          pg.text(F, ob.label.toUpperCase(), X(P.center(ob).x), Y(P.center(ob).y) + fs * 0.35, { size: fs, ls: 0.18, color: pal.danceText, align: 'center' });
          break;
        case 'decor':
          var dfill = col(ob, pal.dance), dline = pal.bw ? '#8C8C8C' : pal.soft;
          if (ob.shape === 'ellipse') {
            var dc = P.center(ob), ep = [];
            for (var k = 0; k < 36; k++) { var an = k / 36 * Math.PI * 2; ep.push([dc.x + Math.cos(an) * ob.w / 2, dc.y + Math.sin(an) * ob.h / 2]); }
            pg.poly(ep.map(function (p) { var q = P.rotatePt(p[0], p[1], dc.x, dc.y, ob.rotation || 0); return [X(q.x), Y(q.y)]; }), { closed: true, fill: dfill, stroke: dline, lw: 0.5 * s });
          } else box(ob, { fill: dfill, stroke: dline, lw: 0.5 * s, r: Math.min(8, ob.w / 4, ob.h / 4) * s });
          if (ob.label) {
            fs = Math.min(8.5, ob.h * 0.3, ob.w * 1.4 / Math.max(1, ob.label.length) / 0.75) * s;
            pg.text(F, ob.label.toUpperCase(), X(P.center(ob).x), Y(P.center(ob).y) + fs * 0.35, { size: fs, ls: 0.18, color: pal.soft, align: 'center' });
          }
          break;
        case 'aisle':
          var ap = ob.points.map(XY);
          for (var a2 = 1; a2 < ap.length; a2++) pg.line(ap[a2 - 1][0], ap[a2 - 1][1], ap[a2][0], ap[a2][1], { stroke: col(ob, pal.gold), lw: 1.4 * s, dash: [0.01, 6 * s], cap: 'round' });
          break;
        case 'label':
          fs = (ob.size || 8.5) * s;
          pg.text(F, ob.label.toUpperCase(), X(ob.x), Y(ob.y) + fs * 0.35, { size: fs, ls: 0.18, color: col(ob, pal.soft), align: 'center' });
          break;
        case 'stage':
          box(ob, { fill: col(ob, pal.stage), stroke: stroke, lw: slw, r: Math.min(ob.h / 2, ob.w / 2, 14) * s });
          boxLabel(ob, 'uiBold', 12, pal.stageText, 0.25, true);
          break;
        case 'buffet':
          box(ob, { fill: col(ob, pal.vip), stroke: stroke, lw: slw, r: Math.min(6, ob.h / 3) * s });
          boxLabel(ob, 'uiBold', 11, pal.vipText, 0.15, true);
          break;
        default: // round / long / rect tables
          t = counts[ob.id];
          var fill = col(ob, ob.type === 'rect' ? pal.vip : pal.table), tc = ob.type === 'rect' ? pal.vipText : pal.tableText;
          P.chairPoints(ob).forEach(function (p) {
            var q = ob.type === 'round' ? p : rotChair(ob, p);
            pg.circle(X(q[0]), Y(q[1]), (ob.type === 'round' ? 3.6 : 3.4) * s, { fill: pal.chair });
          });
          if (ob.type === 'round') {
            pg.circle(X(ob.x), Y(ob.y), ob.r * s, { fill: fill, stroke: stroke, lw: slw });
            fs = Math.min(16, ob.r * 0.76, (ob.r * 1.7) / (Math.max(1, String(ob.label).length) * 0.6)) * s;
            pg.text(F, ob.label, X(ob.x), Y(ob.y) + fs * 0.35, { font: 'display', size: fs, color: tc, align: 'center' });
          } else {
            box(ob, { fill: fill, stroke: stroke, lw: slw, r: (ob.type === 'rect' ? Math.min(12, ob.w / 3, ob.h / 3) : Math.min(6, ob.h / 3)) * s });
            var cc = P.center(ob), cx = X(cc.x), cy = Y(cc.y), parts = String(ob.label).split(' ');
            if (!ob.rotation && ob.h > ob.w * 1.3 && parts.length > 1) {
              var big = Math.min(17, ob.w * 0.36) * s, small = Math.min(9, ob.w * 0.2) * s;
              pg.text(F, parts[0].toUpperCase(), cx, cy - big * 0.35, { font: 'uiBold', size: small, ls: 0.15, color: tc, align: 'center' });
              pg.text(F, parts.slice(1).join(' '), cx, cy + big * 0.75, { font: 'display', size: big, color: tc, align: 'center' });
            } else {
              var lw = ob.rotation ? Math.min(ob.w, ob.h) : ob.w, lh = ob.rotation ? Math.min(ob.w, ob.h) : ob.h;
              fs = fitSize(F, 'display', ob.label, Math.min(15, lh * 0.5) * s, 3 * s, lw * 0.86 * s);
              pg.text(F, ob.label, cx, cy + fs * 0.35, { font: 'display', size: fs, color: tc, align: 'center' });
            }
          }
          // under each table: how many guests are seated there
          if (t) {
            var bb = P.bbox(ob), cs = Math.max(CAP * s, 7 * area.u), over = t.seats && t.guests.length > t.seats;
            pg.text(F, countText(t, o.seatCounts), X(bb.x + bb.w / 2), Y(bb.y + bb.h + 2) + cs * 0.9, { font: over ? 'uiBold' : 'ui', size: cs, color: over ? pal.warn : pal.soft, align: 'center' });
          }
      }
    });
  }

  /* ======================= Multi-page lists: header, footer, column flow ======================= */
  function listSetup(b, o, pal, title, cols) {
    var sz = paper(o.listSize, o.listOrient), W = sz[0], H = sz[1], m = MARGINS[o.margin] * MM;
    var gap = 18, n = cols || ((W - 2 * m) >= 700 ? 3 : 2), colW = (W - 2 * m - gap * (n - 1)) / n;
    return { W: W, H: H, m: m, gap: gap, cols: n, colW: colW, title: title, pal: pal, b: b, footH: 26, pages: [] };
  }
  function listPage(S) {
    var F = S.b.F, pal = S.pal, pg = new Page(S.W, S.H), first = !S.pages.length, m = S.m, W = S.W, y;
    if (first) {
      var r = 17;
      monogram(pg, S.b, pal, W / 2, m + r, r);
      y = m + 2 * r + 26;
      var ts = fitSize(F, 'display', S.title, 24, 14, W - 2 * m);
      pg.text(F, S.title, W / 2, y, { font: 'display', size: ts, color: pal.text, align: 'center', box: [m, W - m] });
      var sub = [S.b.ev.names, metaLine(S.b.ev)].filter(Boolean).join(' · ');
      var ss = fitSize(F, 'ui', sub, 9.5, 6.5, W - 2 * m);
      y += 17;
      pg.text(F, sub, W / 2, y, { size: ss, color: pal.soft, align: 'center', box: [m, W - m] });
      if (S.summary) { y += 14; pg.text(F, S.summary, W / 2, y, { size: 8.5, color: pal.soft, align: 'center', box: [m, W - m] }); }
      y += 12;
      pg.line(m, y, W - m, y, { stroke: pal.gold, lw: 0.8 });
      y += 16;
    } else {
      y = m + 10;
      var t = S.title.toUpperCase(), tw = (S.W - 2 * m) * 0.55;
      pg.text(F, t, m, y, { font: 'uiBold', size: fitSize(F, 'uiBold', t, 8, 6, tw, 0.16), ls: 0.16, color: pal.head, box: [m, m + tw] });
      var nm = S.b.ev.names, nw = (S.W - 2 * m) * 0.42;
      pg.text(F, nm, W - m, y, { font: 'displayItalic', size: fitSize(F, 'displayItalic', nm, 10.5, 6, nw), color: pal.soft, align: 'right', box: [W - m - nw, W - m] });
      y += 7;
      pg.line(m, y, W - m, y, { stroke: pal.rule, lw: 0.5 });
      y += 14;
    }
    var page = { pg: pg, top: y, bottom: S.H - m - S.footH, col: 0, y: y };
    S.pages.push(page);
    return page;
  }
  // page numbers + the couple's names on every page, added once the page count is known
  function listFooters(S) {
    var F = S.b.F, n = S.pages.length, m = S.m;
    S.pages.forEach(function (p, i) {
      var y = S.H - m - 6;
      p.pg.line(m, y - 12, S.W - m, y - 12, { stroke: S.pal.rule, lw: 0.5 });
      var nm = S.b.ev.names, nw = (S.W - 2 * m) * 0.6;
      p.pg.text(F, nm, m, y, { font: 'displayItalic', size: fitSize(F, 'displayItalic', nm, 9.5, 6, nw), color: S.pal.soft, box: [m, m + nw] });
      p.pg.text(F, 'Page ' + (i + 1) + ' of ' + n, S.W - m, y, { size: 8, color: S.pal.soft, align: 'right', box: [S.W - m - 90, S.W - m] });
    });
  }
  // Column-by-column flow. Items are never split: one that doesn't fit moves to the next column or page.
  // keep: also require room for this many px of what follows (keeps a letter heading with its first name).
  function place(S, item, keep) {
    var page = S.pages[S.pages.length - 1] || listPage(S);
    var need = item.h + (keep || 0);
    if (page.y + need > page.bottom && page.y > page.top) {
      page.col++;
      page.y = page.top;
      if (page.col >= S.cols) page = listPage(S);
    }
    var x = S.m + page.col * (S.colW + S.gap);
    item.draw(page.pg, x, page.y, S.colW);
    var at = { page: S.pages.length - 1, col: page.col, y: page.y, h: item.h, top: page.top, bottom: page.bottom };
    page.y += item.h + (item.after || 0);
    return at;
  }

  /* ======================= 2. Guest List by Table ======================= */
  function buildByTable(b, o, pal) {
    var F = b.F, S = listSetup(b, o, pal, 'Guest List by Table');
    S.summary = b.M.count + ' guests · ' + b.M.tables.length + ' tables' + (b.M.unseated.length ? ' · ' + b.M.unseated.length + ' not seated yet' : '');
    var FS = 9.5, LH = 13, HEAD = 22, PAD = 7, NUMW = 22, placed = [];
    listPage(S);
    var maxH = S.pages[0].bottom - (S.m + 31); // a later page's column height: the tallest block that can stay whole
    var blocks = b.M.tables.map(function (t) {
      var over = t.seats && t.guests.length > t.seats;
      return { key: t.o.id, head: (isNumeric(t.short) ? 'TABLE ' + t.short : t.short.toUpperCase()), count: countText(t, o.seatCounts), over: over,
        names: t.guests.map(function (g) { return { name: g }; }), empty: 'No guests yet' };
    });
    if (b.M.unseated.length) {
      blocks.push({ key: '_unseated', head: 'NOT SEATED YET', count: b.M.unseated.length + (b.M.unseated.length === 1 ? ' guest' : ' guests'), over: false,
        names: b.M.unseated.map(function (u) { return { name: u.name, note: u.note ? '(“' + u.note + '” is not on the plan)' : '' }; }) });
    }
    blocks.forEach(function (bl) {
      var textW0 = S.colW - 2 * PAD - NUMW;
      var rows = bl.names.map(function (r, i) {
        var f = fitOrWrap(F, 'ui', r.name, FS, textW0, 0.86);
        var note = r.note ? wrap(F, 'ui', 7.5, r.note, textW0) : [];
        return { n: i + 1, f: f, note: note, h: f.lines.length * LH + note.length * 10.5 };
      });
      // split only when one table is taller than a whole column
      var chunks = [], cur = [], h = HEAD + PAD * 1.5;
      rows.forEach(function (r) {
        if (cur.length && h + r.h > maxH) { chunks.push(cur); cur = []; h = HEAD + PAD * 1.5; }
        cur.push(r); h += r.h;
      });
      chunks.push(cur);
      chunks.forEach(function (rowsK, ci) {
        var bh = HEAD + PAD * 1.5 + (rowsK.length ? rowsK.reduce(function (a, r) { return a + r.h; }, 0) : LH);
        var at = place(S, { h: bh, after: 14, draw: function (pg, x, y, w) {
          if (pal.bw) { pg.line(x, y, x + w, y, { stroke: '#000000', lw: 1.2 }); pg.line(x, y + HEAD, x + w, y + HEAD, { stroke: '#8C8C8C', lw: 0.5 }); }
          else pg.rect(x, y, w, HEAD, { fill: pal.band, r: 3 });
          var head = bl.head + (ci ? ' (continued)' : ''), cntW = textW(F, 'ui', 8.5, bl.count) + 6;
          pg.text(F, head, x + PAD, y + HEAD * 0.66, { font: 'uiBold', size: fitSize(F, 'uiBold', head, 9.5, 6.5, w - 2 * PAD - cntW, 0.14), ls: 0.14, color: pal.bandText, box: [x, x + w - cntW] });
          pg.text(F, bl.count, x + w - PAD, y + HEAD * 0.66, { font: bl.over ? 'uiBold' : 'ui', size: 8.5, color: bl.over ? pal.warn : pal.bandText, align: 'right', box: [x, x + w] });
          var yy = y + HEAD + PAD * 0.5;
          if (!rowsK.length) { pg.text(F, bl.empty, x + PAD + NUMW, yy + LH * 0.8, { size: 8.5, color: pal.soft, box: [x, x + w] }); return; }
          rowsK.forEach(function (r) {
            pg.text(F, r.n + '.', x + PAD + NUMW - 6, yy + LH * 0.78, { size: 8.5, color: pal.soft, align: 'right', box: [x, x + PAD + NUMW] });
            r.f.lines.forEach(function (l, li) {
              pg.text(F, l, x + PAD + NUMW, yy + LH * 0.78 + li * LH, { size: r.f.size, color: pal.text, box: [x + PAD + NUMW, x + w - PAD + 0.5] });
            });
            r.note.forEach(function (l, li) {
              pg.text(F, l, x + PAD + NUMW, yy + r.f.lines.length * LH + 7.5 + li * 10.5, { size: 7.5, color: pal.soft, box: [x + PAD + NUMW, x + w - PAD + 0.5] });
            });
            yy += r.h;
          });
        } });
        at.key = bl.key; at.chunk = ci; at.chunks = chunks.length;
        placed.push(at);
      });
    });
    listFooters(S);
    return { pages: S.pages.map(function (p) { return p.pg; }), notes: [], placed: placed };
  }

  /* ======================= 3. Alphabetical Guest List ======================= */
  function letterOf(name) {
    var c = String(name).normalize('NFD').replace(/[̀-ͯ]/g, '').charAt(0).toUpperCase();
    return /[A-Z]/.test(c) ? c : '#';
  }
  function buildAlpha(b, o, pal) {
    var F = b.F, S = listSetup(b, o, pal, 'Alphabetical Guest List', 2);
    S.summary = b.M.count + ' guests · find your name, then your table';
    var FS = 9.5, LH = 13, DIV = 24, placed = [];
    var current = null;
    b.M.all.forEach(function (g, i) {
      var L = letterOf(g.name);
      var label = g.table || '—', tw = textW(F, 'uiBold', FS, label);
      var nameMax = S.colW - tw - 16;
      var f = fitOrWrap(F, 'ui', g.name, FS, nameMax, 0.85);
      var row = { h: f.lines.length * LH + 2.5, draw: function (pg, x, y, w) {
        var base = y + LH * 0.8;
        f.lines.forEach(function (l, li) { pg.text(F, l, x, base + li * LH, { size: f.size, color: pal.text, box: [x, x + w - tw - 8] }); });
        var lastY = base + (f.lines.length - 1) * LH, endX = x + textW(F, 'ui', f.size, f.lines[f.lines.length - 1]) + 4;
        var tx = x + w - tw;
        if (tx - 4 > endX + 2) pg.line(endX, lastY - 1, tx - 4, lastY - 1, { stroke: pal.bw ? '#8C8C8C' : pal.rule, lw: 0.9, dash: [0.01, 3], cap: 'round' });
        pg.text(F, label, x + w, lastY, { font: 'uiBold', size: FS, color: g.table ? pal.text : pal.soft, align: 'right', box: [x, x + w] });
      } };
      if (L !== current) {
        current = L;
        var at = place(S, { h: DIV, draw: function (pg, x, y, w) {
          var ls = 15, lw = textW(F, 'display', ls, L);
          pg.text(F, L, x, y + DIV * 0.7, { font: 'display', size: ls, color: pal.accent, box: [x, x + w] });
          pg.line(x + lw + 8, y + DIV * 0.7 - 4.5, x + w, y + DIV * 0.7 - 4.5, { stroke: pal.bw ? '#8C8C8C' : pal.gold, lw: 0.6 });
        } }, row.h);
        at.letter = L; placed.push(at);
      }
      var a2 = place(S, row);
      a2.name = g.name; a2.index = i; placed.push(a2);
    });
    // column headings ("GUEST ... TABLE") on every page
    S.pages.forEach(function (p) {
      for (var c = 0; c < S.cols; c++) {
        var x = S.m + c * (S.colW + S.gap), y = p.top - 6;
        p.pg.text(F, 'GUEST', x, y, { size: 6.5, ls: 0.2, color: pal.soft });
        p.pg.text(F, 'TABLE', x + S.colW, y, { size: 6.5, ls: 0.2, color: pal.soft, align: 'right' });
      }
    });
    listFooters(S);
    return { pages: S.pages.map(function (p) { return p.pg; }), notes: [], placed: placed };
  }

  /* ======================= 4. Table Number Cards ======================= */
  var CARD = { '4x6': [4 * IN, 6 * IN], '5x7': [5 * IN, 7 * IN], a6: [297.64, 419.53] };
  var GUTTER = 18, MARK_ROOM = 18;
  // How the cards sit on the sheet: the grid that fits with room for crop marks.
  function cardSheet(o) {
    var c = CARD[o.cardSize] || CARD['4x6'], sheet = SIZES[o.cardSheet] || SIZES.a4, notes = [];
    function tryFit(per) {
      var grids = per === 4 ? [[2, 2]] : [[2, 1], [1, 2]];
      for (var g = 0; g < grids.length; g++) {
        for (var or = 0; or < 2; or++) {
          var W = or ? Math.max(sheet[0], sheet[1]) : Math.min(sheet[0], sheet[1]), H = or ? Math.min(sheet[0], sheet[1]) : Math.max(sheet[0], sheet[1]);
          var gw = grids[g][0] * c[0] + (grids[g][0] - 1) * GUTTER, gh = grids[g][1] * c[1] + (grids[g][1] - 1) * GUTTER;
          if (gw + 2 * MARK_ROOM <= W && gh + 2 * MARK_ROOM <= H) return { W: W, H: H, cols: grids[g][0], rows: grids[g][1], x: (W - gw) / 2, y: (H - gh) / 2, per: per };
        }
      }
      return null;
    }
    var fit = tryFit(+o.perPage === 4 ? 4 : 2);
    if (!fit && +o.perPage === 4) {
      fit = tryFit(2);
      notes.push('4 cards of ' + SIZE_NAMES[o.cardSize] + ' don’t fit on one ' + SIZE_NAMES[o.cardSheet] + ' sheet with room to cut, so this uses 2 per page. Choose A3 paper for 4 per page.');
    }
    if (!fit) {
      fit = { W: c[0], H: c[1], cols: 1, rows: 1, x: 0, y: 0, per: 1, noMarks: true };
      notes.push('The cards are larger than the sheet, so each card is its own page.');
    }
    fit.cw = c[0]; fit.ch = c[1];
    return { fit: fit, notes: notes };
  }
  function cropMarks(pg, x, y, w, h) {
    var off = 4, len = 10, st = { stroke: '#000000', lw: 0.4 };
    [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].forEach(function (p, i) {
      var sx = i % 2 ? 1 : -1, sy = i < 2 ? -1 : 1;
      pg.line(p[0] + sx * off, p[1], p[0] + sx * (off + len), p[1], st);
      pg.line(p[0], p[1] + sy * off, p[0], p[1] + sy * (off + len), st);
    });
  }
  function buildCards(b, o, pal) {
    var F = b.F, cs = cardSheet(o), fit = cs.fit, pages = [], pg = null, placed = [];
    b.M.tables.forEach(function (t, i) {
      var k = i % fit.per;
      if (!k) { pg = new Page(fit.W, fit.H); pages.push(pg); }
      var col = k % fit.cols, row = Math.floor(k / fit.cols);
      var x = fit.x + col * (fit.cw + GUTTER), y = fit.y + row * (fit.ch + GUTTER);
      drawCard(pg, b, o, pal, t, x, y, fit.cw, fit.ch);
      if (!fit.noMarks) cropMarks(pg, x, y, fit.cw, fit.ch);
      placed.push({ page: pages.length - 1, key: t.o.id, x: x, y: y, w: fit.cw, h: fit.ch });
    });
    if (!pages.length) { pages.push(new Page(fit.W, fit.H)); cs.notes.push('There are no tables on the plan yet.'); }
    return { pages: pages, notes: cs.notes, placed: placed, sheet: fit };
  }
  function drawCard(pg, b, o, pal, t, x, y, w, h) {
    var F = b.F, k = w / 288, cx = x + w / 2, inner = w - 56 * k;
    pg.rect(x, y, w, h, { fill: pal.bw ? '#FFFFFF' : pal.bg, stroke: pal.bw ? '#BDBDBD' : null, lw: 0.4 });
    corners(pg, b, pal.deco, x, y, w, h, w * 0.4);
    pg.rect(x + 9 * k, y + 9 * k, w - 18 * k, h - 18 * k, { stroke: pal.frame, lw: 0.9 * k });
    pg.rect(x + 13 * k, y + 13 * k, w - 26 * k, h - 26 * k, { stroke: pal.bw ? '#8C8C8C' : TC.mix(pal.bg, pal.gold, 0.6), lw: 0.4 * k });
    monogram(pg, b, pal, cx, y + 50 * k, 21 * k);

    // footer: the couple and the date
    var fy = y + h - 26 * k;
    var nm = b.ev.names, ns = fitSize(F, 'displayItalic', nm, 13 * k, 7 * k, inner);
    pg.text(F, nm, cx, fy - 10 * k, { font: 'displayItalic', size: ns, color: pal.text, align: 'center', box: [x + 20 * k, x + w - 20 * k] });
    if (b.ev.date) pg.text(F, b.ev.date.toUpperCase(), cx, fy + 2 * k, { size: fitSize(F, 'ui', b.ev.date.toUpperCase(), 6.5 * k, 5 * k, inner, 0.22), ls: 0.22, color: pal.soft, align: 'center', box: [x + 20 * k, x + w - 20 * k] });

    // big table number ("TABLE" / "VIP" above it in small capitals)
    var label = t.short, small = 'TABLE', big = label;
    if (!isNumeric(label)) {
      var parts = label.split(' ');
      if (parts.length > 1 && parts[0].length <= 5) { small = parts[0].toUpperCase(); big = parts.slice(1).join(' '); }
      else { small = ''; big = label; }
    }
    var showNames = o.cardNames && t.guests.length;
    var top = y + 86 * k, bottomLimit = fy - 30 * k;
    var bigMax = showNames ? 96 * k : 150 * k;
    var bs = fitSize(F, 'display', big, bigMax, 18 * k, inner);
    var blockH = (small ? 18 * k : 0) + bs * 0.95;
    var by = showNames ? top : top + Math.max(0, (bottomLimit - top - blockH) / 2);
    if (small) { pg.text(F, small, cx, by + 10 * k, { font: 'uiBold', size: 9.5 * k, ls: 0.32, color: pal.soft, align: 'center', box: [x, x + w] }); by += 18 * k; }
    pg.text(F, big, cx, by + bs * 0.78, { font: 'display', size: bs, color: pal.text, align: 'center', box: [x + 20 * k, x + w - 20 * k] });
    by += bs * 0.95;
    if (!showNames) return;

    // names, as many as fit: smaller text first, then two columns, then "+ N more"
    by += 8 * k;
    pg.line(cx - 22 * k, by, cx + 22 * k, by, { stroke: pal.gold, lw: 0.6 * k });
    by += 10 * k;
    var avail = bottomLimit - by, names = t.guests;
    function count(col) { return col.reduce(function (a, f) { return a + f.lines.length; }, 0); }
    function arrange(cols, size, truncate) {
      var lh = size * 1.38, cw = cols === 1 ? inner : (inner - 10 * k) / 2, per = Math.floor(avail / lh);
      if (per < 1) return null;
      var fs = names.map(function (n) { return fitOrWrap(F, 'ui', n, size, cw, 0.8); });
      var total = count(fs), target = cols === 2 ? Math.min(per, Math.ceil(total / 2)) : per;
      var out = [[]], more = 0;
      for (var i = 0; i < fs.length; i++) {
        var col = out[out.length - 1];
        if (count(col) + fs[i].lines.length > (out.length === 1 ? target : per)) {
          if (out.length < cols && col.length) { out.push([]); col = out[out.length - 1]; }
          if (count(col) + fs[i].lines.length > per) { if (!truncate) return null; more = fs.length - i; break; }
        }
        col.push(fs[i]);
      }
      if (more) { var last = out[out.length - 1]; while (last.length && count(last) + 1 > per) { last.pop(); more++; } }
      return { cols: out, cw: cw, lh: lh, size: size, more: more };
    }
    var plan = null, s1;
    for (s1 = 9; s1 >= 6 && !plan; s1 -= 0.5) plan = arrange(1, s1 * k, false);
    for (s1 = 8; s1 >= 6 && !plan; s1 -= 0.5) plan = arrange(2, s1 * k, false);
    if (!plan) plan = arrange(2, 6 * k, true);
    if (!plan) return;
    plan.cols.forEach(function (col, j) {
      var colX = plan.cols.length === 1 ? cx : cx + (j ? 1 : -1) * (plan.cw / 2 + 5 * k), li = 0;
      col.forEach(function (f) {
        f.lines.forEach(function (l) {
          pg.text(F, l, colX, by + li * plan.lh + plan.size, { size: f.size, color: pal.text, align: 'center', box: [colX - plan.cw / 2 - 0.5, colX + plan.cw / 2 + 0.5] });
          li++;
        });
      });
      if (plan.more && j === plan.cols.length - 1) pg.text(F, '+ ' + plan.more + ' more', colX, by + li * plan.lh + plan.size, { size: plan.size, color: pal.soft, align: 'center' });
    });
  }

  /* ======================= 5. QR Stand Card (same design as qr.html) ======================= */
  function buildQrCard(b, o, pal) {
    var F = b.F, W = 4 * IN, H = 6 * IN, pg = new Page(W, H), px = 0.75; // qr.html is 384 × 576 CSS px
    var card = pal.bw ? '#FFFFFF' : pal.card;
    pg.rect(0, 0, W, H, { fill: card });
    corners(pg, b, pal.bw ? null : TC.mix(card, b.theme.colors.primary, 0.4), -6 * px, -6 * px, W + 12 * px, H + 12 * px, W * 0.38);
    pg.rect(10 * px, 10 * px, W - 20 * px, H - 20 * px, { stroke: pal.bw ? '#8C8C8C' : TC.mix(card, pal.gold, 0.7), lw: 0.6 * px });
    var inner = W * 0.82, notes = [];
    // measure the column first, then centre it vertically like the page does
    var ns = fitSize(F, 'displayItalic', b.ev.names, 26 * px, 12 * px, inner);
    var nl = textW(F, 'displayItalic', ns, b.ev.names) <= inner ? [b.ev.names] : wrap(F, 'displayItalic', ns, b.ev.names, inner);
    var meta = [b.ev.date, b.ev.location].filter(Boolean).join(' · ').toUpperCase();
    var qs = W * 0.58 - 20 * px;
    var hBlock = 64 * px + 10 * px + nl.length * ns * 1.1 + (meta ? 4 * px + 12 * px : 0) + 39 * px + 30 * px + 12 * px + (qs + 20 * px) + 14 * px + 14 * px + 14 * px + (b.ev.hashtag ? 6 * px + 16 * px : 0);
    var y = (H - hBlock) / 2;
    monogram(pg, b, pal, W / 2, y + 32 * px, 32 * px);
    y += 74 * px;
    nl.forEach(function (l) { y += ns * 1.1; pg.text(F, l, W / 2, y - ns * 0.25, { font: 'displayItalic', size: ns, color: pal.text, align: 'center', box: [W * 0.09, W * 0.91] }); });
    if (meta) { y += 16 * px; pg.text(F, meta, W / 2, y - 3 * px, { size: fitSize(F, 'ui', meta, 9.5 * px, 6 * px, inner, 0.2), ls: 0.2, color: pal.soft, align: 'center', box: [W * 0.09, W * 0.91] }); }
    y += 12 * px + 6.5 * px;
    pg.line(W / 2 - 50 * px, y, W / 2 - 10 * px, y, { stroke: pal.gold, lw: 0.75 * px });
    pg.line(W / 2 + 10 * px, y, W / 2 + 50 * px, y, { stroke: pal.gold, lw: 0.75 * px });
    pg.circle(W / 2, y, 2.4 * px, { stroke: pal.gold, lw: 0.9 * px });
    y += 6.5 * px + 14 * px;
    pg.text(F, 'Find your Seat', W / 2, y + 24 * px, { font: 'display', size: 30 * px, color: pal.text, align: 'center', box: [0, W] });
    y += 30 * px + 12 * px;
    var fx = W / 2 - qs / 2 - 10 * px;
    pg.rect(fx - 5 * px, y - 5 * px, qs + 30 * px, qs + 30 * px, { stroke: pal.bw ? '#8C8C8C' : TC.mix(card, pal.gold, 0.6), lw: 0.75 * px, r: 22 * px });
    pg.rect(fx, y, qs + 20 * px, qs + 20 * px, { fill: '#FFFFFF', stroke: pal.bw ? '#8C8C8C' : b.theme.colors.light, lw: 0.75 * px, r: 18 * px });
    if (b.qr) drawQr(pg, b.qr, fx + 10 * px, y + 10 * px, qs, pal.qr);
    else { notes.push('The QR code library could not load, so the QR code is missing. Check the connection and try again.'); }
    y += qs + 20 * px + 14 * px;
    pg.text(F, 'SCAN WITH YOUR PHONE CAMERA', W / 2, y + 8 * px, { size: 10 * px, ls: 0.2, color: pal.soft, align: 'center', box: [0, W] });
    y += 16 * px;
    if (b.urlText) pg.text(F, b.urlText, W / 2, y + 9 * px, { size: fitSize(F, 'ui', b.urlText, 10 * px, 6 * px, inner), color: pal.soft, align: 'center', box: [W * 0.09, W * 0.91] });
    y += 14 * px;
    if (b.ev.hashtag) pg.text(F, b.ev.hashtag, W / 2, y + 16 * px, { font: 'displayItalic', size: fitSize(F, 'displayItalic', b.ev.hashtag, 13 * px, 7 * px, inner), color: pal.text, align: 'center', box: [W * 0.09, W * 0.91] });
    return { pages: [pg], notes: notes };
  }

  /* ======================= Public API ======================= */
  var BUILDERS = { poster: buildPoster, byTable: buildByTable, alpha: buildAlpha, cards: buildCards, qr: buildQrCard };

  // Everything a document needs that takes a download: fonts, decorations, logo, QR code.
  function prepare(data) {
    var theme = T.normalize(data.theme), ev = E.normalize(data.event, {}), v = E.values(ev);
    var url = String(data.siteUrl || '').trim();
    var deco = DECO[theme.decoration];
    return Promise.all([
      loadFonts(theme),
      deco ? Promise.all(deco.map(getText)).then(function (t) { return t[0] && t[1] ? [parseSvg(t[0]), parseSvg(t[1])] : null; }) : Promise.resolve(null),
      prepareLogo(theme.logo),
      qrMatrix(url)
    ]).then(function (r) {
      return {
        F: r[0], deco: r[1], logo: r[2], qr: r[3], theme: theme, ev: v, event: ev,
        layout: P.normalizeLayout(data.layout), M: model(P.normalizeLayout(data.layout), data.guests || []),
        url: url, urlText: url.replace(/^https?:\/\//, '').replace(/\/$/, ''),
        fontsEmbedded: Object.keys(r[0]).every(function (k) { return r[0][k].embedded; })
      };
    });
  }
  function layout(docId, base, opts) {
    var o = {}, k;
    for (k in DEFAULTS) o[k] = DEFAULTS[k];
    for (k in opts || {}) if (opts[k] != null) o[k] = opts[k];
    var pal = palette(base.theme, o.color === 'bw');
    var res = BUILDERS[docId](base, o, pal);
    res.id = docId; res.title = docInfo(docId).name; res.opts = o;
    if (!base.fontsEmbedded) res.notes.push('Some theme fonts could not be downloaded, so standard PDF fonts are used for them.');
    if (docId === 'poster' && o.showQr && !base.qr) res.notes.push('The QR code could not be made (no site address, or the QR library did not load).');
    return res;
  }
  function fileName(base, docId, ext) {
    var clean = function (s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, ''); };
    var first = function (s) { return clean(String(s || '').trim().split(/\s+/)[0]); };
    var couple = [first(base.event.partner1), first(base.event.partner2)].filter(Boolean).join('-') || 'Wedding';
    var what = docId === 'all' ? 'Seating-Documents' : docInfo(docId).file;
    return [couple, what, base.event.date].filter(Boolean).join('-') + '.' + (ext || 'pdf');
  }
  function pdfBlob(res, base) { return toPdf(res, base).then(function (doc) { return doc.output('blob'); }); }
  function zip(files) {
    return lib('jszip').then(function (JSZip) {
      var z = new JSZip();
      files.forEach(function (f) { z.file(f.name, f.blob); });
      return z.generateAsync({ type: 'blob', compression: 'DEFLATE' });
    });
  }
  // Fallback: the same pages as SVG, printed with the browser's own Print dialog (Save as PDF works too).
  function printPages(res, base) {
    var old = document.getElementById('pdfPrintArea');
    if (old) old.remove();
    var w = res.pages[0].w, h = res.pages[0].h;
    var area = document.createElement('div');
    area.id = 'pdfPrintArea';
    area.innerHTML = res.pages.map(function (p) { return '<div class="pdf-print-page">' + svgPage(p, base.F) + '</div>'; }).join('');
    var st = document.createElement('style');
    st.id = 'pdfPrintStyle';
    st.textContent = '@page { size: ' + n2(w) + 'pt ' + n2(h) + 'pt; margin: 0; }' +
      '#pdfPrintArea { display: none; }' +
      '@media print {' +
      ' html, body { height: auto !important; min-height: 0 !important; overflow: visible !important; background: #fff !important; margin: 0 !important; padding: 0 !important; }' +
      ' body > *:not(#pdfPrintArea) { display: none !important; }' +
      ' #pdfPrintArea { display: block !important; }' +
      ' .pdf-print-page { width: ' + n2(w) + 'pt; height: ' + n2(h) + 'pt; overflow: hidden; break-after: page; page-break-after: always; -webkit-print-color-adjust: exact; print-color-adjust: exact; }' +
      ' .pdf-print-page:last-child { break-after: auto; page-break-after: auto; }' +
      ' .pdf-print-page svg { display: block; width: 100%; height: 100%; }' +
      '}';
    document.head.appendChild(st);
    document.body.appendChild(area);
    var cleanup = function () { area.remove(); st.remove(); window.removeEventListener('afterprint', cleanup); };
    window.addEventListener('afterprint', cleanup);
    setTimeout(function () { window.print(); }, 50);
  }

  window.SeatPDF = {
    DOCS: DOCS, SIZES: SIZES, SIZE_NAMES: SIZE_NAMES, DEFAULTS: DEFAULTS,
    prepare: prepare, layout: layout, svg: svgPage, pdf: toPdf, pdfBlob: pdfBlob, zip: zip, print: printPages, fileName: fileName,
    cardSheet: cardSheet, lib: lib
  };
})();
