/*
 * SeatPlan: draws the venue map from layout.json.
 * Shared by the guest page (index.html) and the editor (admin.html).
 *
 * Object types (x/y are the top-left corner, except round tables, aisles and labels, which use the centre):
 *   round      { id, label, x, y, r, seats }        round table (x,y = centre)
 *   long       { id, label, x, y, w, h, seats }     rectangular banquet table
 *   rect       { id, label, x, y, w, h, seats }     VIP table / booth
 *   stage      { id, label, x, y, w, h }
 *   dancefloor { id, label, x, y, w, h }
 *   aisle      { id, x, y, h }                      dashed line from (x,y) down h px
 *   label      { id, label, x, y }                  small caption (x,y = centre)
 */
(function () {
  'use strict';

  var TYPES = ['round', 'long', 'rect', 'stage', 'dancefloor', 'aisle', 'label'];
  var SEATABLE = { round: true, long: true, rect: true };
  var LAYER = { dancefloor: 0, aisle: 1, label: 2, stage: 3, rect: 4, long: 4, round: 4 };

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

  var DEFAULTS = {
    round: { r: 22, seats: 10 },
    long: { w: 90, h: 30, seats: 10 },
    rect: { w: 44, h: 100, seats: 6 },
    stage: { w: 160, h: 40, label: 'STAGE' },
    dancefloor: { w: 140, h: 80, label: 'DANCE FLOOR' },
    aisle: { h: 200 },
    label: { label: 'LABEL' }
  };

  // Fill in defaults and coerce types so hand-edited JSON is forgiving.
  function normalizeLayout(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var c = raw.canvas || {};
    var out = { canvas: { width: Math.max(120, n(c.width, 400)), height: Math.max(120, n(c.height, 520)) }, objects: [] };
    var seen = {};
    (Array.isArray(raw.objects) ? raw.objects : []).forEach(function (o, i) {
      if (!o || TYPES.indexOf(o.type) < 0) return;
      var d = DEFAULTS[o.type];
      var obj = { id: String(o.id != null && o.id !== '' ? o.id : o.type + (i + 1)), type: o.type };
      while (seen[obj.id]) obj.id += '*';
      seen[obj.id] = true;
      obj.label = o.label != null ? String(o.label) : (d.label || obj.id);
      obj.x = n(o.x, 0);
      obj.y = n(o.y, 0);
      if (o.type === 'round') obj.r = Math.max(8, n(o.r, d.r));
      if (d.w != null) { obj.w = Math.max(6, n(o.w, d.w)); obj.h = Math.max(6, n(o.h, d.h)); }
      if (o.type === 'aisle') obj.h = Math.max(10, n(o.h, d.h));
      if (SEATABLE[o.type]) obj.seats = Math.max(0, Math.round(n(o.seats, d.seats)));
      if (o.type === 'label' && o.size != null) obj.size = n(o.size, 8.5);
      out.objects.push(obj);
    });
    return out;
  }

  function displayLabel(o) {
    var l = String(o.label != null ? o.label : o.id).trim();
    return /^\d+$/.test(l) ? 'Table ' + l : l;
  }

  // Find the layout object a guest's "table" refers to: by id first, then by label.
  function findObject(layout, table) {
    if (table == null) return null;
    var t = String(table).trim(), k = norm(t).replace(/^table /, ''), objs = layout.objects, i;
    for (i = 0; i < objs.length; i++) if (SEATABLE[objs[i].type] && objs[i].id === t) return objs[i];
    for (i = 0; i < objs.length; i++) if (SEATABLE[objs[i].type] && norm(objs[i].id) === k) return objs[i];
    for (i = 0; i < objs.length; i++) if (SEATABLE[objs[i].type] && norm(objs[i].label).replace(/^table /, '') === k) return objs[i];
    return null;
  }

  // Bounding box including chairs, used for selection, hit-testing and auto-arrange.
  function bbox(o) {
    switch (o.type) {
      case 'round': var e = o.r + (o.seats ? 12 : 2); return { x: o.x - e, y: o.y - e, w: e * 2, h: e * 2 };
      case 'long': case 'rect':
        var pad = o.seats ? 10 : 0, tall = o.h >= o.w;
        return tall ? { x: o.x - pad, y: o.y, w: o.w + pad * 2, h: o.h } : { x: o.x, y: o.y - pad, w: o.w, h: o.h + pad * 2 };
      case 'aisle': return { x: o.x - 7, y: o.y, w: 14, h: o.h };
      case 'label': var lw = Math.max(24, String(o.label).length * (o.size || 8.5) * 0.85); return { x: o.x - lw / 2, y: o.y - 8, w: lw, h: 16 };
      default: return { x: o.x, y: o.y, w: o.w, h: o.h };
    }
  }

  function chairsAlong(o) {
    var s = o.seats || 0, out = '';
    if (!s) return out;
    var tall = o.h >= o.w, a = Math.ceil(s / 2), b = s - a;
    function side(count, fixed, start, len, vertical) {
      for (var k = 0; k < count; k++) {
        var p = start + len * (k + .5) / count;
        out += '<circle class="f-chair" cx="' + r1(vertical ? fixed : p) + '" cy="' + r1(vertical ? p : fixed) + '" r="3.4"/>';
      }
    }
    if (tall) { side(a, o.x - 6.5, o.y, o.h, true); side(b, o.x + o.w + 6.5, o.y, o.h, true); }
    else { side(a, o.y - 6.5, o.x, o.w, false); side(b, o.y + o.h + 6.5, o.x, o.w, false); }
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
      var wrapStart = '<g class="obj obj-' + ob.type + '" data-id="' + id + '">', wrapEnd = '</g>';
      switch (ob.type) {
        case 'dancefloor':
          s = '<rect class="f-dance" x="' + ob.x + '" y="' + ob.y + '" width="' + ob.w + '" height="' + ob.h + '" rx="' + Math.min(18, ob.h / 3) + '"/>' +
              '<text class="p-caption" x="' + r1(ob.x + ob.w / 2) + '" y="' + r1(ob.y + ob.h / 2) + '">' + esc(ob.label) + '</text>';
          break;
        case 'aisle':
          var rnd = seeded(ob.id), petals = '';
          for (var py = ob.y + 12; py < ob.y + ob.h - 4; py += 22) {
            var px = ob.x + (rnd() - .5) * 18, rot = Math.round(rnd() * 180);
            petals += '<ellipse class="' + (rnd() > .45 ? 'f-gold' : 'f-petal') + '" cx="' + r1(px) + '" cy="' + py + '" rx="3.4" ry="1.9" transform="rotate(' + rot + ' ' + r1(px) + ' ' + py + ')" opacity=".8"/>';
          }
          s = '<line class="s-gold" x1="' + ob.x + '" y1="' + ob.y + '" x2="' + ob.x + '" y2="' + (ob.y + ob.h) + '" stroke-width="1.4" stroke-dasharray="2 6" stroke-linecap="round"/>' + petals;
          if (opts.editor) s += '<rect class="ed-hit" x="' + (ob.x - 7) + '" y="' + ob.y + '" width="14" height="' + ob.h + '"/>';
          break;
        case 'label':
          s = '<text class="p-caption" x="' + ob.x + '" y="' + ob.y + '"' + (ob.size ? ' style="font-size:' + ob.size + 'px"' : '') + '>' + esc(ob.label) + '</text>';
          if (opts.editor) { var lb = bbox(ob); s += '<rect class="ed-hit" x="' + lb.x + '" y="' + lb.y + '" width="' + lb.w + '" height="' + lb.h + '"/>'; }
          break;
        case 'stage':
          var fs = Math.min(13, ob.h * .32);
          s = '<g filter="url(#ps)"><rect class="f-stage" x="' + ob.x + '" y="' + ob.y + '" width="' + ob.w + '" height="' + ob.h + '" rx="' + Math.min(ob.h / 2, ob.w / 2) + '"/></g>' +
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
          var lbl = displayLabel(ob), cnt = counts[ob.id] || 0;
          wrapStart = '<g class="obj obj-' + ob.type + ' p-table' + (me ? ' is-me' : '') + '" data-id="' + id + '" data-table="' + id + '"' +
            (opts.editor ? '' : ' tabindex="0" role="button" aria-label="' + esc(lbl) + ', ' + cnt + (cnt === 1 ? ' guest' : ' guests') + (me ? ', your table' : '') + '"') + '>';
          var body = ob.type === 'rect' ? 'f-vip' : 'f-table', text = ob.type === 'rect' ? 't-vip' : 't-table';
          if (ob.type === 'round') {
            for (var c = 0; c < (ob.seats || 0); c++) {
              var a = (c / ob.seats) * Math.PI * 2 - Math.PI / 2 + Math.PI / ob.seats;
              s += '<circle class="f-chair" cx="' + r1(ob.x + Math.cos(a) * (ob.r + 8)) + '" cy="' + r1(ob.y + Math.sin(a) * (ob.r + 8)) + '" r="3.6"/>';
            }
            if (me) s += '<circle class="p-pulse" cx="' + ob.x + '" cy="' + ob.y + '" r="' + (ob.r + 2) + '"/><circle class="p-ring" cx="' + ob.x + '" cy="' + ob.y + '" r="' + (ob.r + 4) + '"/>';
            s += '<g filter="url(#ps)"><circle class="p-body ' + body + '" cx="' + ob.x + '" cy="' + ob.y + '" r="' + ob.r + '"/></g>';
            var L = String(ob.label);
            var tfs = Math.min(16, ob.r * .76, (ob.r * 1.7) / (Math.max(1, L.length) * .6));
            s += '<text class="p-label ' + text + '" x="' + ob.x + '" y="' + ob.y + '" font-size="' + r1(tfs) + '">' + esc(L) + '</text>';
          } else {
            var rx = ob.type === 'rect' ? Math.min(12, ob.w / 3, ob.h / 3) : Math.min(6, ob.h / 3);
            s += chairsAlong(ob);
            if (me) s += '<rect class="p-pulse" x="' + ob.x + '" y="' + ob.y + '" width="' + ob.w + '" height="' + ob.h + '" rx="' + rx + '"/>' +
                         '<rect class="p-ring" x="' + (ob.x - 5) + '" y="' + (ob.y - 5) + '" width="' + (ob.w + 10) + '" height="' + (ob.h + 10) + '" rx="' + (rx + 3) + '"/>';
            s += '<g filter="url(#ps)"><rect class="p-body ' + body + '" x="' + ob.x + '" y="' + ob.y + '" width="' + ob.w + '" height="' + ob.h + '" rx="' + rx + '"/></g>';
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
      if (hlObj.type === 'round') pinSvg = pin(hlObj.x, hlObj.y - hlObj.r - (hlObj.seats ? 10 : 4), W);
      else if (hlObj.h > hlObj.w * 1.4) pinSvg = pin(hlObj.x + hlObj.w / 2, hlObj.y + hlObj.h / 2 - 22, W);
      else pinSvg = pin(hlObj.x + hlObj.w / 2, hlObj.y - (hlObj.seats ? 12 : 6), W);
    }
    o.push(pinSvg);
    o.push('</svg>');
    return o.join('');
  }

  // Apply config.js colours to the CSS variables (used by index.html and admin.html).
  window.SeatPlan = {
    TYPES: TYPES, SEATABLE: SEATABLE, DEFAULTS: DEFAULTS,
    normalizeLayout: normalizeLayout, render: render, bbox: bbox,
    displayLabel: displayLabel, findObject: findObject, norm: norm,
    DRAFT_KEY: 'findYourSeat.draft'
  };
})();
