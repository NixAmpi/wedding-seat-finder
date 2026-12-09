/*
 * SeatPlan: draws the venue map from layout.json.
 * Shared by the guest page (index.html), the editor (admin.html) and the PDF export (pdf.js).
 *
 * Object types (x/y are the top-left corner, except round tables and labels, which use the centre):
 *   round      { id, label, x, y, r, seats }             round table (x,y = centre)
 *   long       { id, label, x, y, w, h, seats }          rectangular banquet table
 *   rect       { id, label, x, y, w, h, seats }          VIP table / booth
 *   stage      { id, label, x, y, w, h }
 *   dancefloor { id, label, x, y, w, h }
 *   buffet     { id, label, x, y, w, h }                 buffet / cake / bar counter
 *   decor      { id, label, x, y, w, h, shape }          plants, photo booth, arch… shape: "rect" | "ellipse"
 *   label      { id, label, x, y, size }                 small caption (x,y = centre)
 *   aisle      { id, points: [[x,y],…], petals }         dashed walkway (older files: { x, y, h } = straight down)
 *   wall       { id, points: [[x,y],…], closed }         room walls / venue outline
 *   sketch     { id, points: [[x,y],…] }                 a freehand line kept as drawn
 *
 * Optional on any object: rotation (degrees, around the centre; not for round tables or paths),
 * color (#hex, overrides the theme colour), locked (true = not draggable in the editor),
 * group (objects with the same group move together in the editor).
 * Tables (round, long, rect) also take assignable: false to keep guests off them (e.g. a cake table).
 */
(function () {
  'use strict';

  var TYPES = ['round', 'long', 'rect', 'stage', 'dancefloor', 'buffet', 'decor', 'label', 'aisle', 'wall', 'sketch'];
  var SEATABLE = { round: true, long: true, rect: true };
  var BOX = { long: true, rect: true, stage: true, dancefloor: true, buffet: true, decor: true };
  var PATH = { aisle: true, wall: true, sketch: true };
  var LAYER = { wall: -1, dancefloor: 0, decor: 1, sketch: 1, aisle: 1, label: 2, stage: 3, buffet: 3, rect: 4, long: 4, round: 4 };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function n(v, d) { v = parseFloat(v); return isFinite(v) ? v : d; }
  function r1(v) { return Math.round(v * 10) / 10; }
  function seeded(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return function () { h = (Math.imul(h, 1664525) + 1013904223) >>> 0; return h / 4294967296; };
  }
  function norm(s) {
    return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function isHex(c) { return typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c); }

  var DEFAULTS = {
    round: { r: 22, seats: 10 },
    long: { w: 90, h: 30, seats: 10 },
    rect: { w: 44, h: 100, seats: 6 },
    stage: { w: 160, h: 40, label: 'STAGE' },
    dancefloor: { w: 140, h: 80, label: 'DANCE FLOOR' },
    buffet: { w: 100, h: 26, label: 'BUFFET' },
    decor: { w: 40, h: 40, label: '' },
    aisle: { h: 200 },
    label: { label: 'LABEL' },
    wall: {},
    sketch: {}
  };

  function cleanPoints(pts) {
    return (Array.isArray(pts) ? pts : []).map(function (p) {
      return Array.isArray(p) ? [r1(n(p[0], 0)), r1(n(p[1], 0))] : p && typeof p === 'object' ? [r1(n(p.x, 0)), r1(n(p.y, 0))] : null;
    }).filter(Boolean);
  }

  // Fill in defaults and coerce types so hand-edited JSON is forgiving.
  function normalizeLayout(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var c = raw.canvas || {};
    var out = { canvas: { width: Math.max(120, n(c.width, 400)), height: Math.max(120, n(c.height, 520)) }, objects: [] };
    if (raw.scale && n(raw.scale.pxPerM, 0) > 0) out.scale = { pxPerM: n(raw.scale.pxPerM, 0), unit: raw.scale.unit === 'ft' ? 'ft' : 'm' };
    var seen = {};
    (Array.isArray(raw.objects) ? raw.objects : []).forEach(function (o, i) {
      if (!o || TYPES.indexOf(o.type) < 0) return;
      var d = DEFAULTS[o.type];
      var obj = { id: String(o.id != null && o.id !== '' ? o.id : o.type + (i + 1)), type: o.type };
      while (seen[obj.id]) obj.id += '*';
      seen[obj.id] = true;
      obj.label = o.label != null ? String(o.label) : (d.label != null ? d.label : (PATH[o.type] ? '' : obj.id));
      if (PATH[o.type]) {
        var pts = cleanPoints(o.points);
        if (o.type === 'aisle' && pts.length < 2) { // older files: a straight line down from (x, y)
          var ax = n(o.x, 0), ay = n(o.y, 0);
          pts = [[ax, ay], [ax, ay + Math.max(10, n(o.h, d.h))]];
        }
        if (pts.length < 2) return;
        obj.points = pts;
        if (o.type === 'aisle' && o.petals === false) obj.petals = false;
        if (o.type === 'wall' && o.closed) obj.closed = true;
      } else {
        obj.x = n(o.x, 0);
        obj.y = n(o.y, 0);
        if (o.type === 'round') obj.r = Math.max(8, n(o.r, d.r));
        if (d.w != null) { obj.w = Math.max(6, n(o.w, d.w)); obj.h = Math.max(6, n(o.h, d.h)); }
        if (o.type === 'label' && o.size != null) obj.size = n(o.size, 8.5);
        if (o.type === 'decor' && o.shape === 'ellipse') obj.shape = 'ellipse';
        var rot = ((n(o.rotation, 0) % 360) + 360) % 360;
        if (rot && o.type !== 'round') obj.rotation = r1(rot);
      }
      if (SEATABLE[o.type]) {
        obj.seats = Math.max(0, Math.round(n(o.seats, d.seats)));
        if (o.assignable === false) obj.assignable = false;
      }
      if (isHex(o.color)) obj.color = o.color;
      if (o.locked) obj.locked = true;
      if (o.group != null && o.group !== '') obj.group = String(o.group);
      out.objects.push(obj);
    });
    return out;
  }

  // Tables guests can be seated at.
  function isSeatable(o) { return !!(o && SEATABLE[o.type] && o.assignable !== false); }

  function displayLabel(o) {
    var l = String(o.label != null && o.label !== '' ? o.label : o.id).trim();
    return /^\d+$/.test(l) ? 'Table ' + l : l;
  }

  // Find the layout object a guest's "table" refers to: by id first, then by label.
  function findObject(layout, table) {
    if (table == null) return null;
    var t = String(table).trim(), k = norm(t).replace(/^table /, ''), objs = layout.objects, i;
    for (i = 0; i < objs.length; i++) if (isSeatable(objs[i]) && objs[i].id === t) return objs[i];
    for (i = 0; i < objs.length; i++) if (isSeatable(objs[i]) && norm(objs[i].id) === k) return objs[i];
    for (i = 0; i < objs.length; i++) if (isSeatable(objs[i]) && norm(objs[i].label).replace(/^table /, '') === k) return objs[i];
    return null;
  }

  /* ---------- Geometry ---------- */
  function rotatePt(x, y, cx, cy, deg) {
    if (!deg) return { x: x, y: y };
    var a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), dx = x - cx, dy = y - cy;
    return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c };
  }
  function pointsBox(pts, pad) {
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    pts.forEach(function (p) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
    pad = pad || 0;
    return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 };
  }
  function labelWidth(o) { return Math.max(24, String(o.label).length * (o.size || 8.5) * 0.85); }
  // The object's own box before rotation (chairs included).
  function localBox(o) {
    switch (o.type) {
      case 'round': var e = o.r + (o.seats ? 12 : 2); return { x: o.x - e, y: o.y - e, w: e * 2, h: e * 2 };
      case 'long': case 'rect':
        var pad = o.seats ? 10 : 0, tall = o.h >= o.w;
        return tall ? { x: o.x - pad, y: o.y, w: o.w + pad * 2, h: o.h } : { x: o.x, y: o.y - pad, w: o.w, h: o.h + pad * 2 };
      case 'label': var lw = labelWidth(o); return { x: o.x - lw / 2, y: o.y - 8, w: lw, h: 16 };
      case 'aisle': return pointsBox(o.points, 7);
      case 'wall': return pointsBox(o.points, 3);
      case 'sketch': return pointsBox(o.points, 2);
      default: return { x: o.x, y: o.y, w: o.w, h: o.h };
    }
  }
  function center(o) {
    if (o.type === 'round' || o.type === 'label') return { x: o.x, y: o.y };
    if (PATH[o.type]) { var b = pointsBox(o.points); return { x: b.x + b.w / 2, y: b.y + b.h / 2 }; }
    return { x: o.x + o.w / 2, y: o.y + o.h / 2 };
  }
  // Bounding box including chairs and rotation, used for selection, hit-testing and auto-arrange.
  function bbox(o) {
    var b = localBox(o);
    if (!o.rotation) return b;
    var c = center(o), pts = [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]].map(function (p) {
      var q = rotatePt(p[0], p[1], c.x, c.y, o.rotation); return [q.x, q.y];
    });
    return pointsBox(pts);
  }
  // Corners of a box-shaped object, rotated (for the PDF).
  function corners(o) {
    var c = center(o);
    return [[o.x, o.y], [o.x + o.w, o.y], [o.x + o.w, o.y + o.h], [o.x, o.y + o.h]].map(function (p) {
      var q = rotatePt(p[0], p[1], c.x, c.y, o.rotation || 0); return [q.x, q.y];
    });
  }
  // Chair positions (unrotated) for any table.
  function chairPoints(o) {
    var s = o.seats || 0, out = [];
    if (!s) return out;
    if (o.type === 'round') {
      for (var c = 0; c < s; c++) {
        var a = (c / s) * Math.PI * 2 - Math.PI / 2 + Math.PI / s;
        out.push([o.x + Math.cos(a) * (o.r + 8), o.y + Math.sin(a) * (o.r + 8)]);
      }
      return out;
    }
    var tall = o.h >= o.w, A = Math.ceil(s / 2), B = s - A;
    function side(count, fixed, start, len, vertical) {
      for (var k = 0; k < count; k++) {
        var p = start + len * (k + .5) / count;
        out.push(vertical ? [fixed, p] : [p, fixed]);
      }
    }
    if (tall) { side(A, o.x - 6.5, o.y, o.h, true); side(B, o.x + o.w + 6.5, o.y, o.h, true); }
    else { side(A, o.y - 6.5, o.x, o.w, false); side(B, o.y + o.h + 6.5, o.x, o.w, false); }
    return out;
  }
  function pathD(pts, closed) {
    return pts.map(function (p, i) { return (i ? 'L' : 'M') + r1(p[0]) + ' ' + r1(p[1]); }).join(' ') + (closed ? ' Z' : '');
  }
  // Evenly spaced points along a polyline (for aisle petals).
  function along(pts, step, offset) {
    var out = [], carry = offset;
    for (var i = 1; i < pts.length; i++) {
      var ax = pts[i - 1][0], ay = pts[i - 1][1], bx = pts[i][0], by = pts[i][1], len = Math.hypot(bx - ax, by - ay);
      var d = carry;
      while (d < len) { out.push({ x: ax + (bx - ax) * d / len, y: ay + (by - ay) * d / len, a: Math.atan2(by - ay, bx - ax) }); d += step; }
      carry = d - len;
    }
    return out;
  }

  function pin(x, y, W) {
    var dx = 0; // keep the "You are here" pill inside the canvas
    if (x - 38 < 4) dx = 4 - (x - 38);
    if (x + 38 > W - 4) dx = (W - 4) - (x + 38);
    return '<g class="p-pin" aria-hidden="true"><g transform="translate(' + r1(x) + ' ' + r1(y) + ')">' +
      '<rect class="f-pin-pill" x="' + r1(-38 + dx) + '" y="-45" width="76" height="19" rx="9.5"/>' +
      '<text class="p-pin-label t-pin" x="' + r1(dx) + '" y="-35.5">You are here</text>' +
      '<path class="f-pin" d="M0 0C-2.4-4.6-7-7.6-7-12.2a7 7 0 1 1 14 0C7-7.6 2.4-4.6 0 0z"/>' +
      '<circle class="f-pin-dot" cx="0" cy="-12.4" r="2.6"/></g></g>';
  }
  function fillStyle(o) { return o.color ? ' style="fill:' + o.color + '"' : ''; }
  function strokeStyle(o) { return o.color ? ' style="stroke:' + o.color + '"' : ''; }
  function boxText(o, cls, maxSize, ls) {
    if (!o.label) return '';
    var fs = Math.min(maxSize, o.h * .34, (o.w * 1.6) / (Math.max(1, String(o.label).length) * .66));
    return '<text class="p-label ' + cls + '" x="' + r1(o.x + o.w / 2) + '" y="' + r1(o.y + o.h / 2) + '" font-size="' + r1(fs) + '"' + (ls ? ' letter-spacing="' + ls + '"' : '') + '>' + esc(o.label) + '</text>';
  }

  /*
   * opts.highlight: id of the guest's table (or null)
   * opts.counts:    { id: number of guests } for screen-reader labels
   * opts.editor:    true in admin.html (adds hit areas, no keyboard focus on tables)
   */
  function render(layout, opts) {
    opts = opts || {};
    var W = layout.canvas.width, H = layout.canvas.height;
    var hl = opts.highlight != null ? String(opts.highlight) : null;
    var counts = opts.counts || {};
    var o = [], pinSvg = '';
    var hlObj = null;

    o.push('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet" class="' + (hl ? 'has-me' : '') + '" role="img" aria-label="Venue map">');
    o.push('<defs><filter id="ps" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1.6" stdDeviation="1.8" class="p-shadow" flood-opacity=".16"/></filter></defs>');

    var list = layout.objects.map(function (ob, i) { return { ob: ob, i: i }; });
    list.sort(function (a, b) { return (LAYER[a.ob.type] - LAYER[b.ob.type]) || (a.i - b.i); });

    list.forEach(function (item) {
      var ob = item.ob, id = esc(ob.id), s = '';
      var rot = ob.rotation ? ' transform="rotate(' + ob.rotation + ' ' + r1(center(ob).x) + ' ' + r1(center(ob).y) + ')"' : '';
      var wrapStart = '<g class="obj obj-' + ob.type + (ob.locked ? ' is-locked' : '') + '" data-id="' + id + '"' + rot + '>', wrapEnd = '</g>';
      switch (ob.type) {
        case 'dancefloor':
          s = '<rect class="f-dance" x="' + ob.x + '" y="' + ob.y + '" width="' + ob.w + '" height="' + ob.h + '" rx="' + Math.min(18, ob.h / 3) + '"' + fillStyle(ob) + '/>' +
              '<text class="p-caption" x="' + r1(ob.x + ob.w / 2) + '" y="' + r1(ob.y + ob.h / 2) + '">' + esc(ob.label) + '</text>';
          break;
        case 'buffet':
          s = '<g filter="url(#ps)"><rect class="p-body f-buffet" x="' + ob.x + '" y="' + ob.y + '" width="' + ob.w + '" height="' + ob.h + '" rx="' + Math.min(6, ob.h / 3) + '"' + fillStyle(ob) + '/></g>' +
              boxText(ob, 't-buffet', 11, 1.5);
          break;
        case 'decor':
          s = (ob.shape === 'ellipse'
            ? '<ellipse class="f-decor" cx="' + r1(ob.x + ob.w / 2) + '" cy="' + r1(ob.y + ob.h / 2) + '" rx="' + r1(ob.w / 2) + '" ry="' + r1(ob.h / 2) + '"' + fillStyle(ob) + '/>'
            : '<rect class="f-decor" x="' + ob.x + '" y="' + ob.y + '" width="' + ob.w + '" height="' + ob.h + '" rx="' + Math.min(8, ob.w / 4, ob.h / 4) + '"' + fillStyle(ob) + '/>') +
            (ob.label ? '<text class="p-caption" x="' + r1(ob.x + ob.w / 2) + '" y="' + r1(ob.y + ob.h / 2) + '">' + esc(ob.label) + '</text>' : '');
          break;
        case 'aisle':
          var rnd = seeded(ob.id), petals = '';
          if (ob.petals !== false) {
            along(ob.points, 22, 12).forEach(function (p) {
              var off = (rnd() - .5) * 18, px = p.x - Math.sin(p.a) * off, py = p.y + Math.cos(p.a) * off, rr = Math.round(rnd() * 180);
              petals += '<ellipse class="' + (rnd() > .45 ? 'f-gold' : 'f-petal') + '" cx="' + r1(px) + '" cy="' + r1(py) + '" rx="3.4" ry="1.9" transform="rotate(' + rr + ' ' + r1(px) + ' ' + r1(py) + ')" opacity=".8"/>';
            });
          }
          s = '<path class="s-gold" fill="none" d="' + pathD(ob.points) + '" stroke-width="1.4" stroke-dasharray="2 6" stroke-linecap="round" stroke-linejoin="round"' + strokeStyle(ob) + '/>' + petals;
          if (opts.editor) s += '<path class="ed-hit-line" d="' + pathD(ob.points) + '" stroke-width="14"/>';
          break;
        case 'wall':
          s = '<path class="s-wall" fill="none" d="' + pathD(ob.points, ob.closed) + '" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"' + strokeStyle(ob) + '/>';
          if (opts.editor) s += '<path class="ed-hit-line" d="' + pathD(ob.points, ob.closed) + '" stroke-width="12"/>';
          break;
        case 'sketch':
          s = '<path class="s-sketch" fill="none" d="' + pathD(ob.points) + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"' + strokeStyle(ob) + '/>';
          if (opts.editor) s += '<path class="ed-hit-line" d="' + pathD(ob.points) + '" stroke-width="12"/>';
          break;
        case 'label':
          s = '<text class="p-caption" x="' + ob.x + '" y="' + ob.y + '"' + (ob.size || ob.color ? ' style="' + (ob.size ? 'font-size:' + ob.size + 'px;' : '') + (ob.color ? 'fill:' + ob.color : '') + '"' : '') + '>' + esc(ob.label) + '</text>';
          if (opts.editor) { var lb = localBox(ob); s += '<rect class="ed-hit" x="' + lb.x + '" y="' + lb.y + '" width="' + lb.w + '" height="' + lb.h + '"/>'; }
          break;
        case 'stage':
          var fs = Math.min(13, ob.h * .32);
          s = '<g filter="url(#ps)"><rect class="f-stage" x="' + ob.x + '" y="' + ob.y + '" width="' + ob.w + '" height="' + ob.h + '" rx="' + Math.min(ob.h / 2, ob.w / 2) + '"' + fillStyle(ob) + '/></g>' +
              '<text class="p-label t-stage" x="' + r1(ob.x + ob.w / 2) + '" y="' + r1(ob.y + ob.h / 2) + '" font-size="' + r1(fs) + '" letter-spacing="' + (ob.w > 100 ? 4 : 2) + '">' + esc(ob.label) + '</text>';
          if (ob.w >= 80) { // floral garland along the bottom edge
            var gy = ob.y + ob.h, gx0 = ob.x + ob.w * .08, gx1 = ob.x + ob.w * .92, seg = 14, d = 'M' + r1(gx0) + ' ' + gy, k = 0;
            for (var gx = gx0; gx + seg <= gx1 + .1; gx += seg, k++) d += ' Q' + r1(gx + seg / 2) + ' ' + (gy + (k % 2 ? -1 : 8)) + ' ' + r1(gx + seg) + ' ' + gy;
            s += '<path class="s-garland" fill="none" stroke-width="1.1" d="' + d + '"/>';
            for (var lx = gx0 + 7, j = 0; lx < gx1; lx += 14, j++) {
              var up = j % 2 === 0, ly = up ? gy + 5.5 : gy + 1;
              s += '<ellipse class="f-leaf" cx="' + r1(lx) + '" cy="' + r1(ly) + '" rx="3.6" ry="1.6" transform="rotate(' + (up ? 28 : -28) + ' ' + r1(lx) + ' ' + r1(ly) + ')" opacity=".85"/>';
              if (!up) s += '<circle class="f-gold" cx="' + r1(lx + 7) + '" cy="' + gy + '" r="1.3"/>';
            }
          }
          break;
        case 'round':
        case 'long':
        case 'rect':
          var me = hl !== null && hl === ob.id;
          if (me) hlObj = ob;
          var seatable = isSeatable(ob), lbl = displayLabel(ob), cnt = counts[ob.id] || 0;
          wrapStart = '<g class="obj obj-' + ob.type + (seatable ? ' p-table' : ' p-table-off') + (me ? ' is-me' : '') + (ob.locked ? ' is-locked' : '') + '" data-id="' + id + '"' + (seatable ? ' data-table="' + id + '"' : '') + rot +
            (opts.editor || !seatable ? '' : ' tabindex="0" role="button" aria-label="' + esc(lbl) + ', ' + cnt + (cnt === 1 ? ' guest' : ' guests') + (me ? ', your table' : '') + '"') + '>';
          var body = ob.type === 'rect' ? 'f-vip' : 'f-table', text = ob.type === 'rect' ? 't-vip' : 't-table';
          chairPoints(ob).forEach(function (p) { s += '<circle class="f-chair" cx="' + r1(p[0]) + '" cy="' + r1(p[1]) + '" r="' + (ob.type === 'round' ? 3.6 : 3.4) + '"/>'; });
          if (ob.type === 'round') {
            if (me) s += '<circle class="p-pulse" cx="' + ob.x + '" cy="' + ob.y + '" r="' + (ob.r + 2) + '"/><circle class="p-ring" cx="' + ob.x + '" cy="' + ob.y + '" r="' + (ob.r + 4) + '"/>';
            s += '<g filter="url(#ps)"><circle class="p-body ' + body + '" cx="' + ob.x + '" cy="' + ob.y + '" r="' + ob.r + '"' + fillStyle(ob) + '/></g>';
            var L = String(ob.label);
            var tfs = Math.min(16, ob.r * .76, (ob.r * 1.7) / (Math.max(1, L.length) * .6));
            s += '<text class="p-label ' + text + '" x="' + ob.x + '" y="' + ob.y + '" font-size="' + r1(tfs) + '">' + esc(L) + '</text>';
          } else {
            var rx = ob.type === 'rect' ? Math.min(12, ob.w / 3, ob.h / 3) : Math.min(6, ob.h / 3);
            if (me) s += '<rect class="p-pulse" x="' + ob.x + '" y="' + ob.y + '" width="' + ob.w + '" height="' + ob.h + '" rx="' + rx + '"/>' +
                         '<rect class="p-ring" x="' + (ob.x - 5) + '" y="' + (ob.y - 5) + '" width="' + (ob.w + 10) + '" height="' + (ob.h + 10) + '" rx="' + (rx + 3) + '"/>';
            s += '<g filter="url(#ps)"><rect class="p-body ' + body + '" x="' + ob.x + '" y="' + ob.y + '" width="' + ob.w + '" height="' + ob.h + '" rx="' + rx + '"' + fillStyle(ob) + '/></g>';
            var cx = ob.x + ob.w / 2, cy = ob.y + ob.h / 2, parts = String(ob.label).split(' ');
            if (ob.h > ob.w * 1.3 && parts.length > 1) {
              var big = Math.min(17, ob.w * .36);
              s += '<text class="p-label ' + text + '" x="' + r1(cx) + '" y="' + r1(cy - big * .55) + '" font-size="' + r1(Math.min(11, ob.w * .24)) + '" letter-spacing="1.5">' + esc(parts[0]) + '</text>' +
                   '<text class="p-label ' + text + '" x="' + r1(cx) + '" y="' + r1(cy + big * .55) + '" font-size="' + r1(big) + '">' + esc(parts.slice(1).join(' ')) + '</text>';
            } else {
              var lfs = Math.min(15, ob.h * .5, (ob.w * 1.5) / (Math.max(1, String(ob.label).length) * .62));
              s += '<text class="p-label ' + text + '" x="' + r1(cx) + '" y="' + r1(cy) + '" font-size="' + r1(lfs) + '">' + esc(ob.label) + '</text>';
            }
          }
          break;
      }
      o.push(wrapStart + s + wrapEnd);
    });

    if (hlObj && !opts.editor) {
      var hb = bbox(hlObj), hc = center(hlObj);
      if (hlObj.type === 'round') pinSvg = pin(hlObj.x, hlObj.y - hlObj.r - (hlObj.seats ? 10 : 4), W);
      else if (!hlObj.rotation && hlObj.h > hlObj.w * 1.4) pinSvg = pin(hc.x, hc.y - 22, W);
      else if (!hlObj.rotation) pinSvg = pin(hc.x, hlObj.y - (hlObj.seats ? 12 : 6), W);
      else pinSvg = pin(hc.x, hb.y - 2, W);
    }
    o.push(pinSvg);
    o.push('</svg>');
    return o.join('');
  }

  window.SeatPlan = {
    TYPES: TYPES, SEATABLE: SEATABLE, BOX: BOX, PATH: PATH, LAYER: LAYER, DEFAULTS: DEFAULTS,
    normalizeLayout: normalizeLayout, render: render, bbox: bbox, localBox: localBox, center: center,
    corners: corners, chairPoints: chairPoints, rotatePt: rotatePt, pointsBox: pointsBox, along: along,
    isSeatable: isSeatable, displayLabel: displayLabel, findObject: findObject, norm: norm,
    DRAFT_KEY: 'findYourSeat.draft'
  };
})();
