/*
 * LayoutTools: geometry helpers for the seat plan editor (admin.html → Layout).
 * No DOM here, so everything can be tested on its own:
 *   recognize(points)       freehand stroke → circle / rectangle / line / polyline / polygon
 *   simplify(points, eps)   Ramer–Douglas–Peucker
 *   arrayOffsets(pattern…)  positions for the Array tool (row, column, grid, zigzag, arc)
 *   template(kind, opts)    starter floor plans
 *   align / distribute      for multi-selection
 */
(function (root) {
  'use strict';

  function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }
  function r1(v) { return Math.round(v * 10) / 10; }
  function pathLength(pts) { var L = 0; for (var i = 1; i < pts.length; i++) L += dist(pts[i - 1], pts[i]); return L; }
  function box(pts) {
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    pts.forEach(function (p) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  function area(pts) { // shoelace, closed polygon
    var a = 0;
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
    return Math.abs(a / 2);
  }
  function segDist(p, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    if (!L2) return dist(p, a);
    var t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
  }
  function simplify(pts, eps) {
    if (pts.length < 3) return pts.slice();
    var keep = new Array(pts.length), stack = [[0, pts.length - 1]];
    keep[0] = keep[pts.length - 1] = true;
    while (stack.length) {
      var s = stack.pop(), a = s[0], b = s[1], best = -1, idx = -1;
      for (var i = a + 1; i < b; i++) { var d = segDist(pts[i], pts[a], pts[b]); if (d > best) { best = d; idx = i; } }
      if (best > eps) { keep[idx] = true; stack.push([a, idx], [idx, b]); }
    }
    return pts.filter(function (p, i) { return keep[i]; });
  }
  function dedupe(pts) {
    var out = [];
    pts.forEach(function (p) { if (!out.length || dist(out[out.length - 1], p) >= 1.5) out.push([p[0], p[1]]); });
    return out;
  }
  // Simplify a closed loop: start from the point farthest from the first one so corners are not cut.
  function simplifyClosed(pts, eps) {
    var far = 0, fd = -1;
    pts.forEach(function (p, i) { var d = dist(p, pts[0]); if (d > fd) { fd = d; far = i; } });
    var a = simplify(pts.slice(0, far + 1), eps), b = simplify(pts.slice(far).concat([pts[0]]), eps);
    var loop = a.concat(b.slice(1, -1));
    // merge vertices that ended up very close together
    var out = [];
    loop.forEach(function (p) { if (!out.length || dist(out[out.length - 1], p) > eps * 1.2) out.push(p); });
    if (out.length > 2 && dist(out[0], out[out.length - 1]) <= eps * 1.2) out.pop();
    // drop nearly straight vertices
    var changed = true;
    while (changed && out.length > 3) {
      changed = false;
      for (var i = 0; i < out.length; i++) {
        var p = out[(i - 1 + out.length) % out.length], q = out[i], r = out[(i + 1) % out.length];
        if (segDist(q, p, r) < eps * 0.9) { out.splice(i, 1); changed = true; break; }
      }
    }
    return out;
  }
  function snapAngle(deg, step, tol) {
    var s = Math.round(deg / step) * step;
    return Math.abs(deg - s) <= tol ? s : deg;
  }

  /*
   * Turn a freehand stroke into the nearest clean shape.
   * Returns { kind: 'circle', cx, cy, r } | { kind: 'ellipse', x, y, w, h } | { kind: 'rect', x, y, w, h, rotation }
   *       | { kind: 'line', points } | { kind: 'polyline', points } | { kind: 'polygon', points } | { kind: 'none' }
   */
  function recognize(raw) {
    var pts = dedupe(raw || []);
    if (pts.length < 3) return { kind: 'none' };
    var len = pathLength(pts), b = box(pts), diag = Math.hypot(b.w, b.h);
    if (diag < 10) return { kind: 'none' };
    var first = pts[0], last = pts[pts.length - 1];
    var closed = dist(first, last) < Math.max(16, len * 0.14);

    if (!closed) {
      if (dist(first, last) / len > 0.92) return { kind: 'line', points: [first, last] };
      var simp = simplify(pts, Math.max(5, diag * 0.05));
      if (simp.length <= 8) return { kind: 'polyline', points: simp };
      return { kind: 'none' };
    }

    var loop = pts.slice();
    if (dist(first, last) > 1) loop.push(first);
    var cx = 0, cy = 0;
    loop.forEach(function (p) { cx += p[0]; cy += p[1]; });
    cx /= loop.length; cy /= loop.length;
    var fill = area(loop) / Math.max(1, b.w * b.h);
    var eps = Math.max(5, diag * 0.075), corners = simplifyClosed(pts, eps);
    var aspect = b.w / Math.max(1, b.h);

    // Four clear corners: a rectangle, possibly drawn at an angle.
    if (corners.length === 4) {
      var e0 = [corners[1][0] - corners[0][0], corners[1][1] - corners[0][1]];
      var e1 = [corners[2][0] - corners[1][0], corners[2][1] - corners[1][1]];
      var e2 = [corners[3][0] - corners[2][0], corners[3][1] - corners[2][1]];
      var e3 = [corners[0][0] - corners[3][0], corners[0][1] - corners[3][1]];
      var cos = function (u, v) { return Math.abs(u[0] * v[0] + u[1] * v[1]) / (Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]) || 1); };
      var square = Math.max(cos(e0, e1), cos(e1, e2), cos(e2, e3), cos(e3, e0)) < 0.35; // corners within ~20° of 90°
      if (square) {
        var w = (Math.hypot(e0[0], e0[1]) + Math.hypot(e2[0], e2[1])) / 2, h = (Math.hypot(e1[0], e1[1]) + Math.hypot(e3[0], e3[1])) / 2;
        var ang = Math.atan2(e0[1], e0[0]) * 180 / Math.PI;
        ang = ((ang % 180) + 180) % 180;      // 0…180
        if (ang > 90) { ang -= 90; var t = w; w = h; h = t; } // 0…90 with w along the angle
        if (ang > 45) { ang -= 90; t = w; w = h; h = t; }    // -45…45
        ang = snapAngle(ang, 15, 7);
        if (Math.abs(ang) < 0.5) ang = 0;
        var mx = (corners[0][0] + corners[1][0] + corners[2][0] + corners[3][0]) / 4;
        var my = (corners[0][1] + corners[1][1] + corners[2][1] + corners[3][1]) / 4;
        return { kind: 'rect', x: r1(mx - w / 2), y: r1(my - h / 2), w: r1(w), h: r1(h), rotation: ((ang % 360) + 360) % 360 };
      }
    }
    // Round: smooth outline (many corners after simplifying) and an elliptical fill ratio (π/4 ≈ 0.785).
    if (corners.length >= 5 && fill > 0.6 && fill < 0.88) {
      if (aspect > 0.75 && aspect < 1.33) return { kind: 'circle', cx: r1(b.x + b.w / 2), cy: r1(b.y + b.h / 2), r: r1((b.w + b.h) / 4) };
      return { kind: 'ellipse', x: r1(b.x), y: r1(b.y), w: r1(b.w), h: r1(b.h) };
    }
    if (fill >= 0.88) return { kind: 'rect', x: r1(b.x), y: r1(b.y), w: r1(b.w), h: r1(b.h), rotation: 0 };
    if (corners.length >= 3 && corners.length <= 10) return { kind: 'polygon', points: corners.map(function (p) { return [r1(p[0]), r1(p[1])]; }) };
    return { kind: 'none' };
  }

  /*
   * Offsets for the Array tool, relative to the source object's centre (index 0 is the source itself).
   * pattern: row | column | grid | zigzag | arc
   * o: { count, dx, dy, cols, radius, angle (degrees of the arc) }
   */
  function arrayOffsets(pattern, o) {
    var n = Math.max(1, Math.round(o.count || 1)), out = [], i;
    var dx = o.dx || 60, dy = o.dy || 60;
    for (i = 0; i < n; i++) {
      switch (pattern) {
        case 'column': out.push({ x: 0, y: i * dy }); break;
        case 'grid': var cols = Math.max(1, Math.round(o.cols || Math.ceil(Math.sqrt(n)))); out.push({ x: (i % cols) * dx, y: Math.floor(i / cols) * dy }); break;
        case 'zigzag': out.push({ x: (i % 2) * dx, y: i * dy }); break;
        case 'arc':
          var R = Math.max(20, o.radius || 160), A = (o.angle == null ? 120 : o.angle) * Math.PI / 180;
          var phi = n > 1 ? -A / 2 + A * i / (n - 1) : 0, phi0 = n > 1 ? -A / 2 : 0;
          // arc curving around a point below the first copy (like tables around a stage)
          out.push({ x: R * Math.sin(phi) - R * Math.sin(phi0), y: -R * Math.cos(phi) + R * Math.cos(phi0) });
          break;
        default: out.push({ x: i * dx, y: 0 }); // row
      }
    }
    return out.map(function (p) { return { x: r1(p.x), y: r1(p.y) }; });
  }

  /* ---------- Alignment for a multi-selection (boxes are { id, x, y, w, h }) ---------- */
  // Returns { id: { dx, dy } } to apply.
  function align(boxes, how) {
    var out = {};
    if (boxes.length < 2) return out;
    var x0 = Math.min.apply(null, boxes.map(function (b) { return b.x; })), x1 = Math.max.apply(null, boxes.map(function (b) { return b.x + b.w; }));
    var y0 = Math.min.apply(null, boxes.map(function (b) { return b.y; })), y1 = Math.max.apply(null, boxes.map(function (b) { return b.y + b.h; }));
    boxes.forEach(function (b) {
      var d = { dx: 0, dy: 0 };
      if (how === 'left') d.dx = x0 - b.x;
      else if (how === 'center') d.dx = (x0 + x1) / 2 - (b.x + b.w / 2);
      else if (how === 'right') d.dx = x1 - (b.x + b.w);
      else if (how === 'top') d.dy = y0 - b.y;
      else if (how === 'middle') d.dy = (y0 + y1) / 2 - (b.y + b.h / 2);
      else if (how === 'bottom') d.dy = y1 - (b.y + b.h);
      out[b.id] = d;
    });
    return out;
  }
  // Equal gaps between neighbours along x ('h') or y ('v'); the outer two stay put.
  function distribute(boxes, axis) {
    var out = {};
    if (boxes.length < 3) return out;
    var k = axis === 'v' ? 'y' : 'x', s = axis === 'v' ? 'h' : 'w';
    var list = boxes.slice().sort(function (a, b) { return (a[k] + a[s] / 2) - (b[k] + b[s] / 2); });
    var total = list.reduce(function (t, b) { return t + b[s]; }, 0);
    var span = (list[list.length - 1][k] + list[list.length - 1][s]) - list[0][k];
    var gap = (span - total) / (list.length - 1), pos = list[0][k];
    list.forEach(function (b) {
      out[b.id] = axis === 'v' ? { dx: 0, dy: pos - b.y } : { dx: pos - b.x, dy: 0 };
      pos += b[s] + gap;
    });
    return out;
  }

  /* ---------- Templates ---------- */
  // opts: { tables, seats, width }. Tables are numbered 1…n so existing guest assignments still match.
  function template(kind, opts) {
    opts = opts || {};
    var n = Math.max(1, Math.min(80, Math.round(opts.tables || 10)));
    var seats = Math.max(1, Math.round(opts.seats || 10));
    var W = Math.max(320, Math.round(opts.width || 360));
    var objs = [], num = 0, H;
    function round(x, y) { num++; objs.push({ id: String(num), type: 'round', label: String(num), x: r1(x), y: r1(y), r: 21, seats: seats }); }
    function long(x, y, w, h) { num++; objs.push({ id: String(num), type: 'long', label: String(num), x: r1(x), y: r1(y), w: w, h: h, seats: seats }); }
    function stage(w) { objs.push({ id: 'stage', type: 'stage', label: 'STAGE', x: r1((W - w) / 2), y: 16, w: w, h: 42 }); }
    function entrance(y) { objs.push({ id: 'entrance', type: 'label', label: 'ENTRANCE', x: W / 2, y: y }); }

    if (kind === 'blank') return { canvas: { width: W, height: 580 }, objects: [] };

    if (kind === 'zigzag') { // the original sample: stage, dance floor, two VIP tables, two zigzag columns
      stage(180);
      objs.push({ id: 'dance', type: 'dancefloor', label: 'DANCE FLOOR', x: r1(W / 2 - 76), y: 86, w: 152, h: 86 });
      objs.push({ id: 'VIP A', type: 'rect', label: 'VIP A', x: 20, y: 84, w: 50, h: 120, seats: seats });
      objs.push({ id: 'VIP B', type: 'rect', label: 'VIP B', x: W - 70, y: 84, w: 50, h: 120, seats: seats });
      var rows = Math.ceil(n / 2), top = 248, step = 62;
      H = top + (rows - 1) * step + 84;
      objs.push({ id: 'aisle', type: 'aisle', points: [[W / 2, 188], [W / 2, H - 52]] });
      for (var i = 0; i < n; i++) {
        var side = i < rows ? 0 : 1, k = side ? i - rows : i;
        var x = side ? (k % 2 ? W - 118 : W - 52) : (k % 2 ? 118 : 52);
        round(x, top + k * step);
      }
      entrance(H - 20);
    } else if (kind === 'banquet') { // long tables in rows on both sides of a centre aisle
      stage(180);
      var tw = Math.min(130, (W - 80) / 2), per = Math.ceil(n / 2), y0 = 100, gapY = 56;
      H = y0 + per * gapY + 50;
      for (var b = 0; b < n; b++) {
        var left = b < per, row = left ? b : b - per;
        long(left ? 24 : W - 24 - tw, y0 + row * gapY, tw, 24);
      }
      objs.push({ id: 'aisle', type: 'aisle', points: [[W / 2, 80], [W / 2, H - 46]] });
      entrance(H - 20);
    } else if (kind === 'ushape') { // long tables down the left, across the bottom, up the right
      var side2 = Math.max(1, Math.round(n * 0.38)), bottom = n - side2 * 2;
      if (bottom < 1) { bottom = n % 2 ? 1 : 0; side2 = Math.floor((n - bottom) / 2); }
      W = Math.max(W, bottom * 82 + 150); // room for the bottom row (each table at least 72 wide)
      stage(160);
      var th = 70, tw2 = 26, top2 = 90;
      H = top2 + side2 * (th + 10) + 120;
      for (var l = 0; l < side2; l++) long(30, top2 + l * (th + 10), tw2, th);
      var bw = bottom ? Math.min(90, (W - 140) / bottom - 10) : 0, bx0 = (W - (bottom * (bw + 10) - 10)) / 2;
      for (var m = 0; m < bottom; m++) long(bx0 + m * (bw + 10), H - 96, bw, tw2);
      for (var rgt = 0; rgt < side2; rgt++) long(W - 30 - tw2, top2 + (side2 - 1 - rgt) * (th + 10), tw2, th);
      var dh = H - top2 - 160; // dance floor inside the U, only when there is room
      if (dh >= 60) objs.push({ id: 'dance', type: 'dancefloor', label: 'DANCE FLOOR', x: r1(W / 2 - 70), y: r1(top2 + 20), w: 140, h: dh });
      entrance(H - 20);
    } else if (kind === 'garden') { // clusters of round tables, like a garden reception
      objs.push({ id: 'arch', type: 'decor', label: 'ARCH', shape: 'ellipse', x: r1(W / 2 - 40), y: 18, w: 80, h: 36 });
      var cols = W >= 480 ? 4 : 3, dxg = (W - 60) / cols, dyg = 72;
      var rowsG = Math.ceil(n / cols);
      H = 110 + rowsG * dyg + 50;
      for (var g = 0; g < n; g++) {
        var rr = Math.floor(g / cols), cc = g % cols, inRow = Math.min(cols, n - rr * cols);
        var off = (cols - inRow) * dxg / 2 + (rr % 2 ? dxg / 4 : -dxg / 4) * (inRow === cols ? 1 : 0);
        round(30 + off + dxg * (cc + 0.5), 110 + rr * dyg);
      }
      objs.push({ id: 'aisle', type: 'aisle', points: [[W / 2, 62], [W / 2, 84]] });
      entrance(H - 20);
    } else if (kind === 'ballroom') { // dance floor in the middle, round tables in a ring around it
      // rings with a gap at the top for the stage; each table needs ~74px of arc, rings are 78px apart
      var SPAN = 1.6 * Math.PI, PITCH = 74, RING = 78, R0 = 120, rings = [], left2 = n;
      while (left2 > 0) {
        var Rk = R0 + rings.length * RING, cap = Math.max(1, Math.floor(SPAN * Rk / PITCH) + 1);
        if (rings.length === 0 && n <= 22) { Rk = Math.max(R0, (n - 1) * PITCH / SPAN); cap = n; }
        var take = Math.min(cap, left2);
        rings.push({ R: Rk, n: take });
        left2 -= take;
      }
      var Rmax = rings[rings.length - 1].R;
      W = Math.max(W, Math.round(2 * Rmax + 100));
      stage(160);
      var cyB = 70 + Rmax + 10;
      H = cyB + Rmax + 70;
      var dfs = Math.round(Math.SQRT2 * (rings[0].R - 42)); // square that fits inside the first ring
      objs.push({ id: 'dance', type: 'dancefloor', label: 'DANCE FLOOR', x: r1(W / 2 - dfs / 2), y: r1(cyB - dfs / 2), w: dfs, h: dfs });
      rings.forEach(function (ring) {
        for (var q = 0; q < ring.n; q++) {
          var a = -Math.PI / 2 + (Math.PI * 2 - SPAN) / 2 + SPAN * (ring.n > 1 ? q / (ring.n - 1) : 0.5);
          round(W / 2 + Math.cos(a) * ring.R, cyB + Math.sin(a) * ring.R);
        }
      });
      entrance(H - 20);
    } else return null;
    return { canvas: { width: W, height: Math.round(H) }, objects: objs };
  }

  var api = {
    recognize: recognize, simplify: simplify, arrayOffsets: arrayOffsets,
    align: align, distribute: distribute, template: template,
    TEMPLATES: [
      { id: 'blank', name: 'Blank' },
      { id: 'zigzag', name: 'Two-column zigzag' },
      { id: 'banquet', name: 'Banquet rows' },
      { id: 'ushape', name: 'U-shape' },
      { id: 'garden', name: 'Garden clusters' },
      { id: 'ballroom', name: 'Ballroom (centre dance floor)' }
    ]
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LayoutTools = api;
})(this);
