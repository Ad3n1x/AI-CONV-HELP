/* Cuewise screenshot reader: finds the message bubbles in a chat screenshot, cleans each one, and turns the recognised
   lines into "You: …" / "Them: …". Works on plain pixels ({data, width, height}), so it runs in the browser and in tests. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CuewiseScreens = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const median = (list) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };
  const tally = new Uint32Array(256);
  /* Same as median, for n bytes that lie three apart. Counting is much quicker than sorting. */
  const middle = (d, at, n) => { if (n < 1) return 0; tally.fill(0); for (let i = 0; i < n; i++) tally[d[at + i * 3]]++; let v = 0; for (let left = n >> 1; left >= tally[v]; v++) left -= tally[v]; return v; };
  const apart = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

  /* ---------- 1. Find the bubbles: flat areas with a rounded-box outline, whatever the app or theme ---------- */
  function shrink(img, target) {
    const k = Math.max(1, img.width / target), w = Math.floor(img.width / k), h = Math.floor(img.height / k), out = new Uint8ClampedArray(w * h * 3), d = img.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, n = 0;
      for (let j = Math.floor(y * k); j < Math.max((y + 1) * k, 1) && j < img.height && (j < Math.floor((y + 1) * k) || !n); j++) for (let i = Math.floor(x * k); i < img.width && (i < Math.floor((x + 1) * k) || i === Math.floor(x * k)); i++) { const p = (j * img.width + i) * 4; r += d[p]; g += d[p + 1]; b += d[p + 2]; n++; }
      const o = (y * w + x) * 3; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
    }
    return { data: out, width: w, height: h, k };
  }
  function regions(s, soft = 7) {
    const { data: d, width: w, height: h } = s, flat = new Uint8Array(w * h);
    // A pixel is flat when its 3x3 neighbourhood hardly changes, so soft edges never join a bubble to the background.
    const row = w * 3, lo = new Uint8Array(d.length), hi = new Uint8Array(d.length);
    for (let p = 3; p < d.length - 3; p++) { const a = d[p - 3], b = d[p], c = d[p + 3]; lo[p] = a < b ? (a < c ? a : c) : b < c ? b : c; hi[p] = a > b ? (a > c ? a : c) : b > c ? b : c; }
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const p = (y * w + x) * 3; let ok = 1;
      for (let c = p; c < p + 3 && ok; c++) if (Math.max(hi[c - row], hi[c], hi[c + row]) - Math.min(lo[c - row], lo[c], lo[c + row]) > soft) ok = 0;
      flat[y * w + x] = ok;
    }
    return { flat, ...grow(s, flat, (p, q) => Math.abs(d[p * 3] - d[q * 3]) <= 5 && Math.abs(d[p * 3 + 1] - d[q * 3 + 1]) <= 5 && Math.abs(d[p * 3 + 2] - d[q * 3 + 2]) <= 5) };
  }
  function grow(s, flat, join) {
    const { data: d, width: w, height: h } = s, id = new Int32Array(w * h).fill(-1), found = [], stack = [];
    for (let start = 0; start < w * h; start++) {
      if (!flat[start] || id[start] >= 0) continue;
      const r = { id: found.length, x0: w, x1: 0, y0: h, y1: 0, area: 0, sum: [0, 0, 0], left: new Map(), right: new Map() };
      stack.push(start); id[start] = r.id;
      while (stack.length) {
        const p = stack.pop(), x = p % w, y = (p - x) / w;
        r.area++; for (let c = 0; c < 3; c++) r.sum[c] += d[p * 3 + c];
        if (x < r.x0) r.x0 = x; if (x > r.x1) r.x1 = x; if (y < r.y0) r.y0 = y; if (y > r.y1) r.y1 = y;
        if (!(r.left.get(y) <= x)) r.left.set(y, x); if (!(r.right.get(y) >= x)) r.right.set(y, x);
        for (const q of [p - 1, p + 1, p - w, p + w]) if (flat[q] && id[q] < 0 && join(p, q)) { id[q] = r.id; stack.push(q); }
      }
      r.color = r.sum.map((v) => v / r.area); found.push(r);
    }
    return { found, id };
  }
  /* Heavily compressed pictures are never quite flat. There, each pixel joins the nearest of the picture's main colours instead. */
  function regionsByColour(s, flat) {
    const { data: d, width: w, height: h } = s, bins = new Map(), of = new Uint8Array(w * h);
    for (let p = 0; p < w * h; p++) if (flat[p]) { const key = (d[p * 3] >> 3) << 10 | (d[p * 3 + 1] >> 3) << 5 | d[p * 3 + 2] >> 3, b = bins.get(key) || [0, 0, 0, 0]; for (let c = 0; c < 3; c++) b[c] += d[p * 3 + c]; b[3]++; bins.set(key, b); }
    const main = [];
    for (const b of [...bins.values()].sort((p, q) => q[3] - p[3])) { const c = [b[0] / b[3], b[1] / b[3], b[2] / b[3]]; if (b[3] > w * h * 0.002 && main.length < 16 && !main.some((m) => apart(m, c) < 11)) main.push(c); }
    for (let p = 0; p < w * h; p++) { let best = 0, gap = 15; for (let m = 0; m < main.length; m++) { const t = main[m], v = Math.max(Math.abs(t[0] - d[p * 3]), Math.abs(t[1] - d[p * 3 + 1]), Math.abs(t[2] - d[p * 3 + 2])); if (v < gap) { gap = v; best = m + 1; } } of[p] = best; }
    return grow(s, of, (p, q) => of[p] === of[q]);
  }
  function boxesIn(s, found, all = found) {
    const { width: w, height: h } = s, unit = Math.min(w, h, 420);
    const sized = found.filter((r) => { r.w = r.x1 - r.x0 + 3; r.h = r.y1 - r.y0 + 3; return r.w >= unit * 0.05 && r.h >= unit * 0.028 && r.w <= w * 0.93 && r.h <= h * 0.8 && r.area / (r.w * r.h) > 0.12; });
    for (const r of sized) { r.hull = 0; for (const [y, x] of r.left) r.hull += r.right.get(y) - x + 1; }
    return sized.filter((r) => {
      let hull = r.hull;
      if (hull / (r.w * r.h) < 0.6) for (const q of sized) if (inside(q, r) && q.w > r.w * 0.6) { for (let y = q.y0; y <= q.y1; y++) hull += r.w - 2 - (r.left.has(y) ? r.right.get(y) - r.left.get(y) + 1 : 0); r.wraps = true; } // a quoted reply sits inside
      return hull / ((r.w - 2) * (r.h - 2)) > 0.6;
    });
  }
  const inside = (a, b, slack = 2) => a !== b && a.x0 >= b.x0 - slack && a.x1 <= b.x1 + slack && a.y0 >= b.y0 - slack && a.y1 <= b.y1 + slack;
  const meets = (a, b) => a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0;
  /* Compression noise around letters can break a bubble into pieces. A piece grows for as long as the next row or column is still
     mostly its own colour, and pieces of the same bubble then become one. A whole bubble meets the page at once and stays as it is. */
  function mend(s, boxes, back) {
    const { data: d, width: w, height: h } = s, away = (p, c) => Math.max(Math.abs(d[p * 3] - c[0]), Math.abs(d[p * 3 + 1] - c[1]), Math.abs(d[p * 3 + 2] - c[2]));
    const grown = boxes.map((b) => {
      const room = back ? Math.min(24, apart(b.color, back.color) * 0.45) : 24; if (room < 6 || b.wraps || boxes.some((o) => inside(b, o) && apart(b.color, o.color) > 4)) return b;
      const n = { ...b }, test = (from, to, step, c) => { let same = 0, all = 0; const t = [0, 0, 0]; for (let p = from; p <= to; p += step) { all++; if (away(p, c) <= room) { same++; for (let q = 0; q < 3; q++) t[q] += d[p * 3 + q]; } } return all && same / all >= 0.4 ? t.map((v) => v / same) : null; };
      for (let turn = 0; turn < 3; turn++) for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        let c = b.color;
        // A gradient drifts, so the colour is taken from the rows already inside.
        for (;;) {
          const x = dx < 0 ? n.x0 - 1 : n.x1 + 1, y = dy < 0 ? n.y0 - 1 : n.y1 + 1;
          if ((dx && (x < 0 || x >= w)) || (dy && (y < 0 || y >= h))) break;
          const next = dy ? test(y * w + n.x0, y * w + n.x1, 1, c) : test(n.y0 * w + x, n.y1 * w + x, w, c);
          if (!next) {
            // Compression can spoil a column or two in the middle of a word.
            if (!dx) break; let hop = 0;
            for (let q = 1; q < 4 && !hop; q++) { const X = x + dx * q; if (X > 0 && X < w - 1 && test(n.y0 * w + X, n.y1 * w + X, w, c) && test(n.y0 * w + X + dx, n.y1 * w + X + dx, w, c)) hop = q; }
            if (!hop) break; if (dx < 0) n.x0 = x - hop; else n.x1 = x + hop; continue;
          }
          if (dy) c = c.map((v, q) => v * 0.7 + next[q] * 0.3);
          if (dx < 0) n.x0 = x; else if (dx > 0) n.x1 = x; else if (dy < 0) n.y0 = y; else n.y1 = y;
        }
      }
      if (n.y1 - n.y0 - (b.y1 - b.y0) < 5 && n.x1 - n.x0 - (b.x1 - b.x0) < 5) return b;
      if (n.x1 - n.x0 > w * 0.93 || n.y1 - n.y0 > h * 0.8) return b;
      n.left = new Map(); n.right = new Map(); n.w = n.x1 - n.x0 + 3; n.h = n.y1 - n.y0 + 3; n.mended = true;
      for (let y = n.y0; y <= n.y1; y++) {
        let a = b.left.get(y) ?? n.x1 + 1, z = b.right.get(y) ?? n.x0 - 1;
        for (let x = n.x0; x < a; x++) if (away(y * w + x, b.color) <= room * 1.4) { a = x; break; }
        for (let x = n.x1; x > z; x--) if (away(y * w + x, b.color) <= room * 1.4) { z = x; break; }
        if (a <= z) { n.left.set(y, a); n.right.set(y, z); }
      }
      return n;
    });
    // Two pieces side by side, or one above the other, with no page showing between them.
    const joined = (a, b) => {
      if (a === b || a.wraps || b.wraps || inside(a, b, 0) || inside(b, a, 0) || apart(a.color, b.color) > 16) return false;
      if (back && apart(a.color, back.color) < 12) return false;
      const X0 = Math.max(a.x0, b.x0), X1 = Math.min(a.x1, b.x1), Y0 = Math.max(a.y0, b.y0), Y1 = Math.min(a.y1, b.y1);
      const wide = (X1 - X0) / Math.min(a.x1 - a.x0, b.x1 - b.x0), tall = (Y1 - Y0) / Math.max(a.y1 - a.y0, b.y1 - b.y0);
      // Along each line between the pieces, bubble colour has to outnumber page colour.
      const open = (from, to, step) => { let mine = 0, page = 0; for (let p = from; p <= to; p += step) { const m = Math.min(away(p, a.color), away(p, b.color)), g = back ? away(p, back.color) : 255; if (m < 24 && m < g) mine++; else if (g < 24) page++; } return mine > page && mine > (to - from) / step * 0.12; };
      if (wide > 0.7 && Y0 - Y1 < 16) { for (let y = Math.min(Y0, Y1) - 1; y <= Math.max(Y0, Y1) + 1; y++) if (!open(y * w + X0, y * w + X1, 1)) return false; return true; }
      if (tall > 0.7 && X0 - X1 < 30) { for (let x = Math.min(X0, X1) - 1; x <= Math.max(X0, X1) + 1; x++) if (!open(Y0 * w + x, Y1 * w + x, w)) return false; return true; }
      return false;
    };
    for (let i = 0; i < grown.length; i++) for (let j = 0; j < grown.length; j++) {
      const a = grown[i], b = grown[j]; if (!joined(a, b)) continue;
      const n = { ...a, x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1), area: a.area + b.area, left: new Map(), right: new Map(), mended: true };
      n.w = n.x1 - n.x0 + 3; n.h = n.y1 - n.y0 + 3; n.color = a.color.map((v, c) => (v * a.area + b.color[c] * b.area) / n.area);
      for (let y = n.y0; y <= n.y1; y++) { n.left.set(y, Math.min(a.left.get(y) ?? n.x1, b.left.get(y) ?? n.x1)); n.right.set(y, Math.max(a.right.get(y) ?? n.x0, b.right.get(y) ?? n.x0)); }
      grown[i] = n; grown.splice(j, 1); i = -1; break;
    }
    // The largest version of a bubble wins; a differently coloured box inside it is a quoted reply and stays.
    const kept = [];
    for (const b of grown.sort((p, q) => q.w * q.h - p.w * p.h)) if (!kept.some((o) => (o.mended || b.mended) && inside(b, o, 3) && apart(b.color, rowFill(s, o, Math.round((b.y0 + b.y1) / 2))) < 6)) kept.push(b);
    // A quoted reply that noise has blurred into its bubble still shows down the empty right edge: an even band of another shade that ends in a step.
    for (const b of [...kept]) {
      if (b.y1 - b.y0 < 44 || b.x1 - b.x0 < 90 || kept.some((o) => o !== b && inside(o, b, 0))) continue;
      const rows = []; for (let y = b.y0 + 2; y <= b.y1 - 2; y++) { const t = [0, 0, 0]; for (let j = y - 1; j <= y + 1; j++) for (let x = b.x1 - 13; x <= b.x1 - 8; x++) for (let c = 0; c < 3; c++) t[c] += d[(j * w + x) * 3 + c] / 18; rows.push(t); }
      const own = rows.map((_, i) => rowFill(s, b, b.y0 + 2 + i)), off = rows.map((v, i) => apart(v, own[i]));
      const from = off.findIndex((v) => v > 6.5); if (from < 0 || from > 12) continue;
      const shade = rows[Math.min(from + 5, rows.length - 1)]; let to = from + 4; while (to < rows.length && apart(rows[to], shade) < 4.5 && off[to] > 5.5) to++;
      if (to - from < 18 || rows.length - to < 12 || !off.slice(to, to + 5).some((v) => v < Math.max(3.6, off[from + 5] - 3.5)) || off[to - 3] < 6 || off[from + 5] > 40) continue;
      const q = { ...b, x0: b.x0 + 4, x1: b.x1 - 4, y0: b.y0 + from, y1: b.y0 + to + 3, color: shade, left: new Map(), right: new Map(), id: -1 }; q.w = q.x1 - q.x0 + 3; q.h = q.y1 - q.y0 + 3;
      for (let y = q.y0; y <= q.y1; y++) { q.left.set(y, q.x0); q.right.set(y, q.x1); }
      kept.push(q);
    }
    return kept.map((b) => close(b, w));
  }
  /* Noise can make single rows look too narrow, which would slice through letters: no row is narrower than the rows both above and below it. */
  function close(b, w) {
    const n = b.y1 - b.y0 + 1, left = [], right = []; for (let y = b.y0; y <= b.y1; y++) { left.push(b.left.get(y) ?? w); right.push(b.right.get(y) ?? -1); }
    const even = (list, best) => { const up = [], down = []; for (let i = 0; i < n; i++) up[i] = i ? best(up[i - 1], list[i]) : list[i]; for (let i = n - 1; i >= 0; i--) down[i] = i < n - 1 ? best(down[i + 1], list[i]) : list[i]; const worst = best === Math.min ? Math.max : Math.min; return list.map((v, i) => worst(up[i], down[i])); };
    const l = even(left, Math.min), r = even(right, Math.max);
    return { ...b, left: new Map(l.map((v, i) => [b.y0 + i, v])), right: new Map(r.map((v, i) => [b.y0 + i, v])) };
  }
  /* The other way round: whatever is solid, nearly rectangular and not page is a bubble, however noisy or glossy it is inside. */
  function fromPage(s, boxes, back, like = null, noisy = false) {
    if (!back) return boxes;
    const { data: d, width: w, height: h } = s, c = back.color, mask = new Uint8Array(w * h), core = new Uint8Array(w * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      let far = 0, near = 0; for (let q = 0; q < 3; q++) { let t = 0; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) t += d[((y + j) * w + x + i) * 3 + q]; t /= 9; far = Math.max(far, Math.abs(t - c[q])); if (like) near = Math.max(near, Math.abs(t - like[q])); }
      mask[y * w + x] = like ? (near < 40 && near < far * 0.8 ? 1 : 0) : far > 10 ? 1 : 0;
    }
    // Shaving two pixels off everything removes thin wallpaper drawings, the bridges between neighbours and the bubble's own edge.
    const R = like ? 1 : 2, across = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = R; x < w - R; x++) { let ok = 1; for (let i = -R; i <= R && ok; i++) ok = mask[y * w + x + i]; across[y * w + x] = ok; }
    for (let y = R; y < h - R; y++) for (let x = R; x < w - R; x++) { let ok = 1; for (let i = -R; i <= R && ok; i++) ok = across[(y + i) * w + x]; core[y * w + x] = ok; }
    const solid = [];
    for (const g of grow(s, core, () => true).found) {
      const n = { ...g, left: new Map(), right: new Map(), mended: true, id: -2 }; n.w = n.x1 - n.x0 + 3; n.h = n.y1 - n.y0 + 3;
      if (n.w < w * 0.06 || n.h < 14 || n.w > w * 0.93 || n.h > h * 0.6 || n.w < n.h * 0.8) continue;
      let hull = 0, even = 0, all = 0; const sum = [0, 0, 0]; let count = 0;
      for (let y = n.y0; y <= n.y1; y++) {
        const a = g.left.get(y) ?? w, b = g.right.get(y) ?? -1; if (b < a) continue; const trim = like ? 0 : 2; n.left.set(y, a + trim); n.right.set(y, b - trim); hull += b - a + 1;
        const mid = [0, 1, 2].map((q) => middle(d, (y * w + a + 2) * 3 + q, b - a - 3));
        for (let x = a + 2; x <= b - 2; x++) { all++; if (apart([d[(y * w + x) * 3], d[(y * w + x) * 3 + 1], d[(y * w + x) * 3 + 2]], mid) < 22) { even++; for (let q = 0; q < 3; q++) sum[q] += d[(y * w + x) * 3 + q]; count++; } }
      }
      if (like) { const c = square(s, n, back, false); n.left = c.left; n.right = c.right; hull = 0; for (let y = n.y0; y <= n.y1; y++) hull += Math.max(0, n.right.get(y) - n.left.get(y) + 1); }
      // Photos and avatars are not even; two bubbles stuck together are not rectangular.
      if (hull / ((n.x1 - n.x0 + 1) * (n.y1 - n.y0 + 1)) < 0.8 || even < all * 0.55 || !count) continue;
      // A waist halfway down means two bubbles in one.
      let waist = false; const L = [...n.left.values()], Q = [...n.right.values()];
      for (let i = 9; i < L.length - 9 && !waist; i++) waist = (Math.min(...L.slice(0, i)) < L[i] - 2 && Math.min(...L.slice(i + 1)) < L[i] - 2 ) || (Math.max(...Q.slice(0, i)) > Q[i] + 2 && Math.max(...Q.slice(i + 1)) > Q[i] + 2);
      if (!like) { for (const y of [n.y0, n.y1]) { n.left.delete(y); n.right.delete(y); } n.y0++; n.y1--; n.x0 += 2; n.x1 -= 2; }
      n.color = sum.map((v) => v / count); n.area = hull; n.hull = hull; solid.push(n);
    }
    const size = (b) => (b.x1 - b.x0) * (b.y1 - b.y0);
    // A patch of page is not a bubble, and neither is a box holding several whole ones.
    boxes = boxes.filter((b) => { const held = solid.filter((n) => inside(n, b, 3) && size(n) < size(b) * 0.9); return !(held.length > 1 || (held.length && apart(b.color, c) < 6)); });
    for (const n of solid) {
      const met = boxes.filter((o) => meets(o, n) && !(noisy && like && apart(o.color, c) < 9 && !inside(o, n))), quotes = met.filter((o) => met.some((q) => q !== o && inside(o, q) && apart(o.color, q.color) > 4)), main = met.filter((o) => !quotes.includes(o));
      if (!met.length) boxes.push(n);
      else if (met.every((o) => inside(o, n, 4)) && main.reduce((t, o) => t + size(o), 0) < size(n) * (like ? 0.95 : 0.82)) boxes = boxes.filter((o) => !main.includes(o)).concat(n);
    }
    return boxes;
  }
  /* A quote stuck to the top of its reply: the fill changes once, in a clear step, right across the box. */
  function split(s, b, boxes, page) {
    if (b.y1 - b.y0 < 32 || !b.left || boxes.some((o) => inside(o, b) && o.h > 12)) return [b];
    const quiet = (y) => { const f = rowFill(s, { ...b, y0: y, y1: y, any: true }, y); let n = 0, all = 0; for (let x = (b.left.get(y) ?? b.x0) + 4; x <= (b.right.get(y) ?? b.x1) - 4; x++) { all++; const p = (y * s.width + x) * 3; if (apart([s.data[p], s.data[p + 1], s.data[p + 2]], f) > 16) n++; } return n <= all * 0.02; };
    const rows = []; for (let y = b.y0 + 2; y <= b.y1 - 2; y++) rows.push(rowFill(s, { ...b, y0: y, y1: y, color: [128, 128, 128], any: true }, y));
    let best = 0, at = -1;
    for (let i = 14; i < rows.length - 14; i++) {
      const up = [0, 1, 2].map((c) => median(rows.slice(i - 12, i - 2).map((q) => q[c]))), down = [0, 1, 2].map((c) => median(rows.slice(i + 2, i + 12).map((q) => q[c]))), step = apart(up, down);
      if (step > best && apart(up, rows[4]) < step * 0.35 && apart(down, rows[rows.length - 5]) < step * 0.35) { best = step; at = i; }
    }
    let cut = b.y0 + 2 + at, quote = true;
    if (best < 11 || ![-3, -2, -1, 0, 1, 2, 3].every((v) => quiet(cut + v))) {
      // Two bubbles that touch: for a few rows the page shines through between them.
      cut = 0; quote = false;
      if (page && apart(b.color, page.color) > 12) {
        // Letters leave most of a row alone; a gap changes nearly all of it. So what counts is the part of the row that changed least.
        const axis = page.color.map((v, c) => v - b.color[c]), len = axis.reduce((t, v) => t + v * v, 0), toward = [];
        for (let y = b.y0; y <= b.y1; y++) { const v = []; for (let x = (b.left.get(y) ?? b.x0) + 6; x <= (b.right.get(y) ?? b.x1) - 6; x++) { let t = 0; for (let c = 0; c < 3; c++) t += (s.data[(y * s.width + x) * 3 + c] - b.color[c]) * axis[c]; v.push(t / len); } v.sort((p, q) => p - q); toward.push(v.length ? v[Math.floor(v.length * 0.2)] : 0); }
        for (let i = 12; i < toward.length - 12; i++) if (toward[i] > 0.3 && toward[i] < 1.5 && Math.max(toward[i - 5], toward[i + 5]) < toward[i] * 0.45 && (!cut || toward[i] > toward[cut - b.y0])) cut = b.y0 + i;
      }
      if (!cut) return [b];
    }
    const part = (y0, y1) => { const n = { ...b, y0, y1, left: new Map(), right: new Map(), x0: s.width, x1: 0, color: apart(rows[Math.round((y0 + y1) / 2) - b.y0 - 2] || b.color, b.color) < 60 ? rows[Math.round((y0 + y1) / 2) - b.y0 - 2] || b.color : b.color }; for (let y = y0; y <= y1; y++) { if (!b.left.has(y)) continue; n.left.set(y, b.left.get(y)); n.right.set(y, b.right.get(y)); n.x0 = Math.min(n.x0, b.left.get(y)); n.x1 = Math.max(n.x1, b.right.get(y)); } n.w = n.x1 - n.x0 + 3; n.h = y1 - y0 + 3; return n; };
    return [{ ...part(b.y0, cut - 2), quote }, part(cut + 2, b.y1)].flatMap((n) => split(s, n, [], page));
  }
  /* A row that stops short although the rest of it is bubble as well would slice through words, so it gets its full width. */
  function square(s, b, page, quoted) {
    if (!b.left || quoted) return b;
    const n = { ...b, left: new Map(b.left), right: new Map(b.right) }, gap = page ? apart(b.color, page.color) : 60, soft = Math.min(20, gap * 0.35), near = (x, y, c) => { const p = (y * s.width + x) * 3; return apart([s.data[p], s.data[p + 1], s.data[p + 2]], c); };
    for (let y = b.y0 + 5; y <= b.y1 - 5; y++) {
      const a = n.left.get(y) ?? b.x1 + 1, z = n.right.get(y) ?? b.x0 - 1, own = a <= z ? rowFill(s, b, y) : b.color;
      const open = (from, to) => { let mine = 0, other = 0; for (let x = from; x <= to; x++) { const m = near(x, y, own); if (m < soft && (!page || m <= near(x, y, page.color))) mine++; else if (page && near(x, y, page.color) < 14) other++; } return mine > (to - from + 1) * 0.35 && other < mine * 0.4; };
      const hit = (x, step, end) => { while (x !== end && near(x, y, own) > soft) x += step; return x === end ? x : x + step; };
      if (a > z) { if (open(b.x0, b.x1)) { n.left.set(y, hit(b.x0, 1, b.x1)); n.right.set(y, hit(b.x1, -1, b.x0)); } continue; }
      if (a - b.x0 > 3 && open(b.x0, a - 1)) n.left.set(y, hit(b.x0, 1, a));
      if (b.x1 - z > 3 && open(z + 1, b.x1)) n.right.set(y, hit(b.x1, -1, z));
    }
    return close(n, s.width);
  }
  /* Wallpaper falls apart into many small areas, so the largest single area can be a bubble. The page is the colour that covers most
     of the screen and runs down both of its sides. */
  function pageColour(s, area) {
    if (!area) return area;
    const { data: d, width: w, height: h } = s, bins = new Map(), rim = Math.max(3, Math.round(w * 0.025)); let all = 0, sides = 0;
    for (let y = 1; y < h - 1; y += 2) for (let x = 1; x < w - 1; x += 2) {
      const t = [0, 0, 0]; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) for (let c = 0; c < 3; c++) t[c] += d[((y + j) * w + x + i) * 3 + c] / 9;
      const key = t.map((v) => v >> 3).join(), b = bins.get(key) || { sum: [0, 0, 0], n: 0, l: 0, r: 0 }, side = y > h * 0.12 && y < h * 0.9;
      for (let c = 0; c < 3; c++) b.sum[c] += t[c]; b.n++; all++; if (side && x < rim) b.l++; if (side && x > w - 1 - rim) b.r++; if (side && x < rim) sides++; bins.set(key, b);
    }
    const list = [...bins.values()].map((b) => ({ ...b, color: b.sum.map((v) => v / b.n) })), score = (c) => { let n = 0, l = 0, r = 0; for (const b of list) if (apart(b.color, c) < 12) { n += b.n; l += b.l; r += b.r; } return n / all + 1.5 * Math.min(l, r) / (sides || 1); };
    const best = list.sort((p, q) => q.n - p.n).slice(0, 24).map((b) => ({ color: b.color, v: score(b.color) })).sort((p, q) => q.v - p.v)[0];
    return best && apart(best.color, area.color) > 10 && best.v > score(area.color) * 1.15 ? { ...area, color: best.color } : area;
  }
  /* What every plan for finding the bubbles starts from. */
  function survey(img) {
    const s = shrink(img, img.width > img.height * 1.1 ? 1400 : 420), strict = regions(s), loose = regions(s, 13), colour = regionsByColour(s, loose.flat);
    return { s, strict, loose, colour, back: colour.found.reduce((a, b) => (b.area > (a ? a.area : 0) ? b : a), null) };
  }
  function findBubbles(img, seen = survey(img), noisy = false) {
    const { s, strict, loose, colour } = seen, { found, id } = strict, { width: w, height: h } = s;
    const back = noisy ? pageColour(s, seen.back) : seen.back, size = (b) => b.w * b.h;
    // The strict pass is right about edges. The other two only fill gaps, or replace mere pieces of a bubble with the whole of it.
    const sets = [strict.found, loose.found, colour.found].map((f) => boxesIn(s, f));
    const gather = (back) => {
    const plain = (b) => !!back && apart(b.color, back.color) < 9, stands = (b) => !!back && b.w > w * 0.1 && b.h > 14 && b.w < w * 0.93 && !plain(b);
    // Patches of wallpaper only count while there is little else that could be a bubble.
    const clear = noisy && sets.some((f) => f.filter(stands).length > 2), late = clear ? (b) => plain(b) && !sets[0].some((o) => stands(o) && inside(b, o)) : () => false;
    let boxes = [];
    for (const f of sets) for (const b of f.filter((b) => !late(b)).sort((p, q) => plain(p) - plain(q) || size(q) - size(p))) {
      const met = boxes.filter((o) => meets(o, b));
      if (!met.length) { boxes.push(b); continue; }
      const host = met.length === 1 && inside(b, met[0]) ? met[0] : null;
      if (host && apart(b.color, host.color) > 4 && b.w > host.w * 0.3) boxes.push(b); // a quoted reply
      else if (f !== sets[0] && !plain(b) && met.every((o) => inside(o, b) || plain(o)) && met.reduce((n, o) => n + (plain(o) ? 0 : size(o)), 0) < size(b) * 0.5) boxes = boxes.filter((o) => !met.includes(o) || (!plain(o) && apart(o.color, b.color) > 4 && o.w > b.w * 0.6)).concat(b);
    }
    if (clear) for (const f of sets) for (const b of f.filter(late).sort((p, q) => size(q) - size(p))) if (!boxes.some((o) => meets(o, b))) boxes.push(b);
    return boxes;
    };
    let boxes = gather(back);
    // A box around several others is the wallpaper they sit on, not a message.
    let ground = back;
    for (const b of [...boxes]) { const held = boxes.filter((o) => inside(o, b) && o.h > 12 && o.w > w * 0.08); if (held.filter((o) => !held.some((q) => q !== o && q.y0 < o.y0 && q.y1 >= o.y0)).length > 2) { boxes = boxes.filter((o) => o !== b); if (!ground || size(b) > w * h * 0.2) ground = { ...b }; } }
    if (ground !== back && ground) boxes = gather(ground).filter((b) => size(b) < size(ground) * 0.8);
    const pale = (b) => noisy && ground && apart(b.color, ground.color) < 9, give = () => { boxes = boxes.filter((b) => !pale(b) || !boxes.some((o) => o !== b && !pale(o) && o.h > 14 && meets(o, b) && !inside(b, o))); };
    boxes = mend(s, boxes, ground); give(); boxes = fromPage(s, boxes, ground);
    // A chat has two or three bubble colours. On a noisy wallpaper the ones already found show what the missed ones look like.
    if (ground) {
      const shades = []; for (const b of [...boxes].sort((p, q) => q.w * q.h - p.w * p.h)) if (b.h > 14 && b.w > w * 0.1 && b.w < w * 0.93 && apart(b.color, ground.color) > 18 && !boxes.some((o) => inside(b, o)) && !shades.some((c) => apart(c, b.color) < 14)) shades.push(b.color);
      for (const c of shades.slice(0, 4)) boxes = fromPage(s, boxes, ground, c, noisy);
    }
    give();
    boxes = boxes.flatMap((b) => split(s, b, boxes, ground));
    boxes = boxes.map((b) => square(s, b, ground, boxes.some((o) => inside(o, b) && apart(o.color, b.color) > 4)));
    // The page behind the messages: the background most boxes sit on. A sidebar or menu sits on another.
    const under = new Map();
    for (const r of boxes) {
      const votes = new Map(), add = (x, y) => { const v = x < 0 || y < 0 || x >= w || y >= h ? -1 : id[y * w + x]; if (v >= 0 && v !== r.id) votes.set(v, (votes.get(v) || 0) + 1); };
      for (const gap of [3, 5]) { for (let x = r.x0; x <= r.x1; x += 2) { add(x, r.y0 - gap); add(x, r.y1 + gap); } for (let y = r.y0; y <= r.y1; y += 2) { add(r.x0 - gap, y); add(r.x1 + gap, y); } }
      const best = [...votes].sort((a, b) => b[1] - a[1])[0]; r.on = best ? found[best[0]] : null;
      if (r.on) under.set(r.on, (under.get(r.on) || 0) + 1);
    }
    const page = [...under].sort((a, b) => b[1] - a[1] || b[0].area - a[0].area)[0]?.[0] || found.reduce((a, b) => b.area > (a ? a.area : 0) ? b : a, null);
    return { boxes: boxes.sort((a, b) => a.y0 - b.y0), page, small: s };
  }

  /* ---------- 2. Clean one area: dark text on white, emoji taken out, text split into lines ---------- */
  /* box is in small-image units. holes are areas to leave blank (quoted replies). */
  function ink(img, s, box, holes = [], fixed = null) {
    const k = s.k, X0 = Math.max(0, Math.floor(box.x0 * k)), X1 = Math.min(img.width, Math.ceil((box.x1 + 1) * k)), Y0 = Math.max(0, Math.floor(box.y0 * k)), Y1 = Math.min(img.height, Math.ceil((box.y1 + 1) * k));
    const w = X1 - X0, h = Y1 - Y0;
    if (w < 6 || h < 6) return null;
    const d = new Uint8Array(w * h); let seen = [], raw = null;
    const fills = [];
    for (let y = 0; y < h; y++) {
      const sy = Math.min(s.height - 1, Math.floor((y + Y0) / k)), a = box.left && box.left.get(sy), b = box.right && box.right.get(sy);
      const from = box.left ? (a === undefined ? X1 : a * k) : X0, to = box.left ? (b === undefined ? X0 : (b + 1) * k) : X1;
      // Gradient bubbles change colour down the screen, so the fill is measured row by row from the flat part of the bubble.
      const fill = fixed || (fills[sy] = fills[sy] || rowFill(s, box, sy));
      for (let x = Math.max(0, Math.ceil(from) - X0); x < Math.min(w, Math.floor(to) - X0); x++) {
        const p = ((y + Y0) * img.width + x + X0) * 4, v = Math.max(Math.abs(img.data[p] - fill[0]), Math.abs(img.data[p + 1] - fill[1]), Math.abs(img.data[p + 2] - fill[2]));
        if (v > 20 && !(holes.length && holes.some((q) => (x + X0) / k >= q.x0 - 2 && (x + X0) / k <= q.x1 + 3 && (y + Y0) / k >= q.y0 - 2 && (y + Y0) / k <= q.y1 + 3))) { d[y * w + x] = v; seen.push(v); }
      }
    }
    if (seen.length < 12) return null;
    if (!fixed && tinted(fills)) { raw = d.slice(); seen = clear(img, { X0, Y0, w, h, d }, (y) => fills[Math.min(s.height - 1, Math.floor((y + Y0) / k))]); }
    if (seen.length < 12) return null;
    seen.sort((a, b) => a - b);
    const strong = seen[Math.floor(seen.length * 0.93)];
    if (strong < 48) return null; // wallpaper and shadows, not text
    return { X0, Y0, w, h, d, strong, box, raw };
  }
  /* JPEG keeps brightness sharp but smears colour, which wraps white letters on a blue bubble in fuzz. So letters are taken from
     brightness, on the one side of the bubble's own that the text is on, and colour only counts where fuzz cannot explain it. */
  const tinted = (fills) => { const v = fills.filter(Boolean).map((c) => Math.max(...c) - Math.min(...c)); return v.length && median(v) > 60; };
  function clear(img, { X0, Y0, w, h, d }, fillAt) {
    const at = (c, o = 0) => [0.299 * c[o] + 0.587 * c[o + 1] + 0.114 * c[o + 2], -0.169 * c[o] - 0.331 * c[o + 1] + 0.5 * c[o + 2], 0.5 * c[o] - 0.419 * c[o + 1] - 0.081 * c[o + 2]], base = [];
    const lum = new Float32Array(w * h), cb = new Float32Array(w * h), cr = new Float32Array(w * h); let up = 0, down = 0;
    for (let y = 0; y < h; y++) {
      const f = fillAt(y); if (!f) continue; const b = base[y] = at(f);
      for (let x = 0; x < w; x++) { const i = y * w + x; if (!d[i]) continue; const q = at(img.data, ((y + Y0) * img.width + x + X0) * 4); lum[i] = q[0] - b[0]; cb[i] = q[1] - b[1]; cr[i] = q[2] - b[2]; if (lum[i] > 35) up += lum[i]; else if (lum[i] < -35) down -= lum[i]; }
    }
    const sign = up > down ? 1 : -1, tops = []; for (let i = 0; i < w * h; i++) if (d[i] && lum[i] * sign > 35) tops.push(lum[i] * sign);
    if (tops.length < 12) return Array.from(d.filter((v) => v));
    tops.sort((a, b) => a - b); const high = tops[Math.floor(tops.length * 0.8)]; let n = 0, ub = 0, ur = 0;
    for (let i = 0; i < w * h; i++) if (d[i] && lum[i] * sign >= high) { ub += cb[i]; ur += cr[i]; n++; }
    ub /= n; ur /= n; const len = ub * ub + ur * ur, out = [];
    for (let i = 0; i < w * h; i++) {
      if (!d[i]) continue;
      // How far this colour lies from the line between bubble and text colour.
      const t = len > 60 ? Math.max(0, Math.min(1.1, (cb[i] * ub + cr[i] * ur) / len)) : 0, off = Math.hypot(cb[i] - t * ub, cr[i] - t * ur);
      const v = Math.max(lum[i] * sign, off > 22 ? Math.min(d[i], off * 1.8) : 0); d[i] = v > 16 ? Math.min(255, v) : 0; if (d[i]) out.push(d[i]);
    }
    return out;
  }
  function rowFill(s, box, sy) {
    let n = 0; const t = [0, 0, 0];
    for (let y = Math.max(box.y0, sy - 3); y <= Math.min(box.y1, sy + 3); y++) {
      const a = box.left.get(y), b = box.right.get(y); if (a === undefined) continue;
      for (const [from, to] of [[a, Math.min(b, a + 3)], [Math.max(a, b - 3), b]]) for (let x = from; x <= to; x++) { const q = [0, 1, 2].map((c) => s.data[(y * s.width + x) * 3 + c]); if (box.any || apart(q, box.color) < 60) { for (let c = 0; c < 3; c++) t[c] += q[c]; n++; } }
    }
    const edge = n ? t.map((v) => v / n) : box.color;
    // Glossy bubbles are shaded at the sides. When most of the row is one other colour, that is the fill.
    const from = box.left.get(sy), to = box.right.get(sy); if (from === undefined || to - from < 12) return edge;
    const row = [0, 1, 2].map(() => []); for (let x = from + 2; x <= to - 2; x++) for (let c = 0; c < 3; c++) row[c].push(s.data[(sy * s.width + x) * 3 + c]);
    const mid = row.map(median); if (apart(mid, edge) < 7 || (!box.any && apart(mid, box.color) > 60)) return edge;
    let same = 0, side = 0; for (let i = 0; i < row[0].length; i++) { const q = [row[0][i], row[1][i], row[2][i]]; if (apart(q, mid) < 10) same++; if (apart(q, edge) < 10) side++; }
    return same > row[0].length * 0.35 && same > side * 1.2 ? mid : edge;
  }
  function marks(img, a) {
    const { w, h, d } = a, cut = a.strong * 0.38, id = new Uint8Array(w * h), out = [], stack = [];
    for (let i = 0; i < w * h; i++) {
      if (id[i] || d[i] <= cut) continue;
      const m = { at: i % w, x0: w, x1: 0, y0: h, y1: 0, area: 0, vivid: 0, rgb: [0, 0, 0], core: [0, 0, 0], full: 0 }; id[i] = 1; stack.push(i);
      while (stack.length) {
        const p = stack.pop(), x = p % w, y = (p - x) / w, q = ((y + a.Y0) * img.width + x + a.X0) * 4, c = [img.data[q], img.data[q + 1], img.data[q + 2]];
        m.area++; if (Math.max(...c) - Math.min(...c) > 70) m.vivid++; for (let n = 0; n < 3; n++) m.rgb[n] += c[n]; if (d[p] > a.strong * 0.75) { m.full++; for (let n = 0; n < 3; n++) m.core[n] += c[n]; }
        if (x < m.x0) m.x0 = x; if (x > m.x1) m.x1 = x; if (y < m.y0) m.y0 = y; if (y > m.y1) m.y1 = y;
        for (let j = -1; j < 2; j++) for (let n = -1; n < 2; n++) { const X = x + n, Y = y + j; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const t = Y * w + X; if (!id[t] && d[t] > cut) { id[t] = 1; stack.push(t); } }
      }
      m.w = m.x1 - m.x0 + 1; m.h = m.y1 - m.y0 + 1; m.rgb = m.rgb.map((v) => v / m.area); m.core = m.full ? m.core.map((v) => v / m.full) : m.rgb; out.push(m);
    }
    return out;
  }
  /* Removes one mark without touching what stands inside or beside it. */
  function erase(a, m) {
    const { w, h, d } = a, cut = a.strong * 0.38, seen = new Set(), stack = []; let start = -1;
    for (let y = m.y0; y <= m.y1 && start < 0; y++) { const x = m.y0 === y ? m.at : -1; if (x >= 0) start = y * w + x; }
    if (start < 0) return; stack.push(start); seen.add(start);
    while (stack.length) { const p = stack.pop(), x = p % w, y = (p - x) / w; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const X = x + i, Y = y + j, t = Y * w + X; if (X >= 0 && Y >= 0 && X < w && Y < h && !seen.has(t) && d[t] > cut) { seen.add(t); stack.push(t); } } }
    for (const p of seen) { const x = p % w, y = (p - x) / w; for (let j = -2; j < 3; j++) for (let i = -2; i < 3; i++) { const X = x + i, Y = y + j; if (X >= 0 && Y >= 0 && X < w && Y < h && (seen.has(Y * w + X) || d[Y * w + X] <= cut)) d[Y * w + X] = 0; } }
  }
  function wipe(a, m) { for (let y = Math.max(0, Math.floor(m.y0) - 1); y <= Math.min(a.h - 1, Math.ceil(m.y1) + 1); y++) for (let q = Math.max(0, Math.floor(m.x0) - 1); q <= Math.min(a.w - 1, Math.ceil(m.x1) + 1); q++) a.d[y * a.w + q] = 0; }
  /* The small time (and ticks) in a bubble's corner is read on its own: next to larger text it comes out garbled. */
  function splitStamp(a, x) {
    const last = a.lines[a.lines.length - 1]; if (!last || a.kind !== "bubble") return null;
    const row = a.marks.filter((m) => !m.gone && m.y1 >= last.y0 && m.y0 <= last.y1 && !a.emoji.some((e) => m.x0 >= e.x0 - 1 && m.x1 <= e.x1 + 1 && m.y0 >= e.y0 - 1 && m.y1 <= e.y1 + 1)).sort((p, q) => p.x0 - q.x0);
    let from = row.length; const reach = [];
    row.reduce((far, m, i) => { reach[i] = far; return Math.max(far, m.x1); }, -1e9);
    for (let i = row.length - 1; i >= 0 && row[i].h <= x * 1.2; i--) { const edge = Math.max(reach[i], ...a.emoji.filter((e) => e.x1 <= row[i].x0 + x && (e.y0 + e.y1) / 2 > last.y0 - x && (e.y0 + e.y1) / 2 < last.y1 + x).map((e) => e.x1), -1e9); if (row[i].x0 - edge >= x * 0.72 || (i === 0 && row[i].x0 > a.w * 0.3)) { from = i; if (row.length - i >= 3 && Math.max(...row.slice(i).map((m) => m.x1)) - row[i].x0 > x * 2.4) break; } }
    const part = row.slice(from).filter((m) => m.h > 1); if (part.length < 3 || part[part.length - 1].x1 < a.w - x * 3.5) return null;
    const x0 = Math.max(0, part[0].x0 - 2), x1 = Math.min(a.w - 1, Math.max(...part.map((m) => m.x1)) + 2), y0 = Math.max(0, Math.min(...part.map((m) => m.y0)) - 2), y1 = Math.min(a.h - 1, Math.max(...part.map((m) => m.y1)) + 2);
    const w = x1 - x0 + 1, h = y1 - y0 + 1, d = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let q = 0; q < w; q++) { const at = (y + y0) * a.w + q + x0; d[y * w + q] = a.d[at]; a.d[at] = 0; }
    linesOf(a, x);
    const vals = d.filter((v) => v).sort();
    return { kind: "stamp", of: a, X0: a.X0 + x0, Y0: a.Y0 + y0, w, h, d, strong: vals[Math.floor(vals.length * 0.9)] || a.strong, marks: [], emoji: [], lines: [{ y0: 0, y1: h - 1 }], zoom: 1.4, dx: x0, dy: y0 };
  }
  /* Emoji are dense, square and bigger than any letter. x is the height of a small letter. */
  function takeEmoji(img, a, x) {
    const found = [], letters = a.marks.filter((m) => m.h > x * 0.7 && m.h < x * 1.6 && m.area / (m.w * m.h) < 0.75), dull = letters.filter((m) => m.vivid < m.area * 0.35), some = dull.length ? dull : letters, tall = some.filter((m) => m.h > x * 1.22), text = [0, 1, 2].map((c) => median((tall.length ? tall : some).map((m) => m.rgb[c])));
    // Not the colour of the message, and not part of a coloured line such as a name or a link.
    const odd = (m) => {
      if (letters.length < 2 || apart(m.rgb, text) <= 55) return false;
      const beside = a.marks.filter((n) => n !== m && n.y0 < m.y1 && n.y1 > m.y0 && apart(n.rgb, m.rgb) < 45);
      return beside.some((n) => n.h > x * 1.6 && n.w > x * 1.3) || beside.filter((n) => n.h > x * 0.7 && n.h < x * 1.25 && n.area / (n.w * n.h) < 0.75).length < 2;
    };
    // Cleaning can hollow out an emoji, so on coloured bubbles they are looked for before it too. What holds clean letters is not one.
    const pure = [0, 1, 2].map((c) => median((tall.length ? tall : some).map((m) => m.core[c])));
    const before = a.raw ? marks(img, { ...a, d: a.raw }).filter((m) => { const held = a.marks.filter((n) => n.x0 >= m.x0 - 1 && n.x1 <= m.x1 + 1 && n.y0 >= m.y0 - 1 && n.y1 <= m.y1 + 1); return m.h <= x * 9 && held.length && held.reduce((t, n) => t + (apart(n.core, pure) < 50 ? n.area : 0), 0) < held.reduce((t, n) => t + n.area, 0) * 0.5 && !a.marks.some((n) => !held.includes(n) && n.x0 <= m.x1 && n.x1 >= m.x0 && n.y0 <= m.y1 && n.y1 >= m.y0); }) : [];
    if (before.length) a.marks = a.marks.filter((n) => !before.some((m) => n.x0 >= m.x0 - 1 && n.x1 <= m.x1 + 1 && n.y0 >= m.y0 - 1 && n.y1 <= m.y1 + 1)).concat(before);
    for (const m of a.marks) {
      if (m.w <= Math.max(3, x * 0.5) && m.h >= x * 2.1) { wipe(a, m); m.gone = true; if (a.kind === "bubble" && m.x0 < x * 2.5 && m.y1 < a.h - x * 1.6) a.bar = m; continue; } // the coloured bar beside a quote or a Snapchat message
      const dense = m.area / (m.w * m.h), vivid = m.vivid / m.area > 0.35;
      // On a page without bubbles anything larger than an emoji is an avatar, a picture or a button.
      if (a.kind === "page" && (m.h > x * 3.1 || m.w > x * 40)) { if (dense > 0.3 || m.h > x * 3.1) wipe(a, m); m.gone = true; continue; }
      if (!(m.h >= x * 1.85 && m.w >= x * 1.5 && dense > 0.42) && !(vivid && m.h >= x * 1.55 && m.w >= x * 1.4 && dense > 0.36) && !(m.h >= x * 1.3 && m.w >= x * 0.85 && dense > 0.3 && odd(m))) continue;
      if (m.h > x * 9) { wipe(a, m); continue; }
      if (m.w > m.h * 1.12) loosen(img, a, m, x);
      const cols = Math.max(1, Math.round(m.w / (x * 2.5))), rows = Math.max(1, Math.round(m.h / (x * 2.8)));
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) found.push({ x0: m.x0 + m.w * c / cols, x1: m.x0 + m.w * (c + 1) / cols, y0: m.y0 + m.h * r / rows, y1: m.y0 + m.h * (r + 1) / rows, whole: cols * rows === 1 });
    }
    for (const e of found) {
      // Loose parts (confetti, a waving hand's lines) belong to the emoji they touch.
      const cx = (e.x0 + e.x1) / 2, cy = (e.y0 + e.y1) / 2, half = Math.max(x * 1.3, (e.x1 - e.x0) / 2, (e.y1 - e.y0) / 2);
      for (const m of a.marks) if (m.x0 >= cx - half && m.x1 <= cx + half && m.y0 >= cy - half && m.y1 <= cy + half && !(m.h > x * 0.7 && ((m.vivid / m.area < 0.3 && m.area / (m.w * m.h) < 0.6) || (m.h < x * 1.7 && m.area / (m.w * m.h) < 0.8 && apart(m.core, pure) < 35 && (m.x0 > e.x1 - 1 || m.x1 < e.x0 + 1))))) { e.x0 = Math.min(e.x0, m.x0); e.x1 = Math.max(e.x1, m.x1); e.y0 = Math.min(e.y0, m.y0); e.y1 = Math.max(e.y1, m.y1); m.gone = true; }
      wipe(a, e);
    }
    // Loose coloured bits next to an emoji are part of it, unless the text itself is coloured.
    if (apart(text, [0, 0, 0].map(() => (text[0] + text[1] + text[2]) / 3)) < 40) for (const m of a.marks) if (!m.gone && m.vivid > m.area * 0.5 && m.h < x * 2 && found.some((e) => m.x0 <= e.x1 + x * 0.8 && m.x1 >= e.x0 - x * 0.8 && m.y0 <= e.y1 + 2 && m.y1 >= e.y0 - 2) && odd(m)) { wipe(a, m); m.gone = true; }
    a.emoji = found;
  }
  /* The wave of a voice message: a long row of thin upright bars. Its play button and length go with it. */
  function dropWave(a, x) {
    const thin = a.marks.filter((m) => !m.gone && m.w <= Math.max(3, x * 0.42) && m.h >= 1 && m.area / (m.w * m.h) > 0.6).sort((p, q) => p.x0 - q.x0);
    for (const m of thin) {
      const c = (m.y0 + m.y1) / 2, row = thin.filter((n) => Math.abs((n.y0 + n.y1) / 2 - c) < x * 0.3); if (row.length < 14) continue;
      const span = row[row.length - 1].x1 - row[0].x0, top = Math.min(...row.map((n) => n.y0)), end = Math.max(...row.map((n) => n.y1)), others = a.marks.filter((n) => !n.gone && !row.includes(n) && n.x0 > row[0].x0 && n.x1 < row[row.length - 1].x1 && n.y1 >= top && n.y0 <= end);
      if (span < x * 7 || others.length > row.length * 0.35) continue;
      for (const n of a.marks) if (n.y1 >= top - 1 && n.y0 <= end + 1 && n.h < x * 5) { wipe(a, n); n.gone = true; }
      a.emoji = a.emoji.filter((e) => e.y1 < top || e.y0 > end); return;
    }
  }
  /* A letter that touches an emoji stays text: the emoji starts where the colour starts. */
  function loosen(img, a, m, x) {
    const cut = a.strong * 0.38, bright = (q) => { let n = 0, all = 0; for (let y = Math.max(0, m.y0); y <= Math.min(a.h - 1, m.y1); y++) { if ((a.raw || a.d)[y * a.w + q] <= cut) continue; all++; const p = ((y + a.Y0) * img.width + q + a.X0) * 4, c = [img.data[p], img.data[p + 1], img.data[p + 2]]; if (Math.max(...c) - Math.min(...c) > 85) n++; } return all ? n / all : 0; };
    const X0 = Math.max(0, Math.floor(m.x0)), X1 = Math.min(a.w - 1, Math.ceil(m.x1)); let l = X0, r = X1;
    while (l < X1 && bright(l) < 0.4) l++; while (r > l && bright(r) < 0.4) r--;
    if (r - l < m.h * 0.75) return;
    if (l - X0 > x * 0.45 && l - X0 < x * 5) m.x0 = l; if (X1 - r > x * 0.85 && X1 - r < x * 5) m.x1 = r;
    m.w = m.x1 - m.x0 + 1;
  }
  function linesOf(a, x) {
    const cut = a.strong * 0.38, runs = [];
    let run = null;
    for (let y = 0; y < a.h; y++) {
      let n = 0; for (let q = 0; q < a.w; q++) if (a.d[y * a.w + q] > cut) n++;
      if (n) { if (run && y - run.y1 <= Math.max(1, x * 0.2)) run.y1 = y; else runs.push(run = { y0: y, y1: y }); }
    }
    for (const e of a.emoji) { const c = (e.y0 + e.y1) / 2; if (!runs.some((r) => c >= r.y0 - x * 0.6 && c <= r.y1 + x * 0.6)) runs.push({ y0: e.y0, y1: e.y1, only: true }); }
    // Specks (a stray dot, the edge of a cut-off line) are not lines of text.
    a.lines = runs.filter((r) => r.only || r.y1 - r.y0 + 1 >= x * 0.55).sort((p, q) => p.y0 - q.y0);
  }

  /* ---------- 3. Stack the clean areas on one white page for the text recogniser ---------- */
  function letters({ areas, page }) {
    const all = areas.flatMap((a) => a.marks).filter((m) => m.h >= 4 && m.w >= 2 && m.h < 120 && m.area / (m.w * m.h) < 0.9), x = median(all.map((m) => m.h)); let n = 0;
    for (const a of areas) {
      if (page && apart(a.box.color, page.color) < 7) continue;
      const own = a.marks.filter((m) => m.h > x * 0.6 && m.h < x * 1.9 && m.w < x * 3 && m.area / (m.w * m.h) < 0.85), whole = own.filter((m) => m.x0 > 0 && m.y0 > 0 && m.x1 < a.w - 1 && m.y1 < a.h - 1);
      // Letters stand in rows; wallpaper drawings do not.
      n += whole.filter((m) => whole.filter((o) => o !== m && Math.abs(o.y1 - m.y1) < x * 0.6 && Math.abs(o.x0 - m.x0) < x * 6).length > 1).length - 1.5 * (own.length - whole.length);
    }
    return n;
  }
  function layout(img, plain = false) {
    const seen = survey(img), plans = (plain ? [false] : [false, true]).map((noisy) => {
      const plan = findBubbles(img, seen, noisy), { boxes, small } = plan; if (plain) return plan;
      plan.outer = boxes.filter((b) => !boxes.some((o) => inside(b, o))); plan.areas = [];
      for (const b of plan.outer) { // A second shade of the same gradient is still the bubble itself.
        const shade = (o) => apart(o.color, b.color) < 9 && o.w > b.w * 0.8 && Math.max(...b.color) - Math.min(...b.color) > 100;
        const holes = boxes.filter((o) => inside(o, b) && !shade(o) && !(plan.page && apart(b.color, plan.page.color) > 12 && apart(o.color, plan.page.color) < 6)), a = ink(img, small, b, holes); if (a) { a.kind = "bubble"; a.holes = holes; a.marks = marks(img, a); plan.areas.push(a); } }
      // Two boxes over the same spot: the one that holds more whole letters is the bubble.
      const count = new Map(plan.areas.map((a) => [a, letters({ areas: [a] })])), over = (a, b) => { const p = a.box, q = b.box, w = Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0), h = Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0); return w > 0 && h > 3 && w * h > 0.2 * Math.min((p.x1 - p.x0) * (p.y1 - p.y0), (q.x1 - q.x0) * (q.y1 - q.y0)); };
      for (const a of [...plan.areas].sort((p, q) => count.get(p) - count.get(q))) if (plan.areas.some((o) => o !== a && over(a, o) && count.get(o) >= count.get(a))) { plan.areas.splice(plan.areas.indexOf(a), 1); plan.outer.splice(plan.outer.indexOf(a.box), 1); }
      plan.score = letters(plan); return plan;
    });
    // Clean screens and noisy wallpapers need different handling. The better plan is the one that catches more whole letters.
    const { boxes, page, small, outer, areas } = plans.length > 1 && plans[1].score > plans[0].score * 1.02 + 2 ? plans[1] : plans[0], k = small.k;
    if (plain) return whole(img, small, page);
    const x0 = median(areas.flatMap((a) => a.marks).filter((m) => m.h >= 4 && m.w >= 2 && m.h < 120 && m.area / (m.w * m.h) < 0.9).map((m) => m.h));
    // What is left of a bubble's outline and the shading in its corners is not text.
    for (const a of areas) {
      const rim = 4 * k, wide = 11 * k;
      for (const m of a.marks) {
        const side = m.x1 < wide || m.x0 > a.w - 1 - wide, corner = m.x1 < rim || m.x0 > a.w - 1 - rim, frame = (m.x0 < rim || m.x1 > a.w - 1 - rim || m.y0 < rim * 0.7 || m.y1 > a.h - 1 - rim * 0.7) && ((m.w > x0 * 3.5 && (m.h < x0 * 0.35 || m.area < m.w * m.h * 0.2)) || (m.h > x0 * 2 && m.area < m.w * m.h * 0.2) || (m.w > x0 * 1.2 && m.h < x0 * 0.3 && m.y0 > a.h - 1 - rim));
        const speck = m.h < x0 * 1.3 && m.h < a.h * 0.5 && m.x0 > 0 && m.x1 < a.w - 1 && (corner ? m.h < x0 * 0.8 || m.full < m.area * 0.04 : side && m.h < x0 * 0.75 && m.full < m.area * 0.04 && m.area > 3) && !a.marks.some((n) => n !== m && !n.gone && n.h > x0 * 0.6 && n.full > n.area * 0.1 && n.x0 <= m.x1 + 1 && n.x1 >= m.x0 - 1 && n.w < x0 * 4 && Math.max(n.y0 - m.y1, m.y0 - n.y1) < x0 * 0.6);
        if (frame || speck) { erase(a, m); m.gone = true; }
      }
      a.marks = a.marks.filter((m) => !m.gone);
    }
    for (let i = 0; i < areas.length; i++) areas[i] = widen(img, small, areas[i], outer);
    const sizes = () => median(areas.flatMap((a) => a.marks).filter((m) => m.h >= 4 && m.w >= 2 && m.h < 120 && m.area / (m.w * m.h) < 0.9).map((m) => m.h));
    let x = sizes();
    const texty = areas.filter((a) => a.marks.length >= 2);
    if (!texty.length || !page) return whole(img, small, page);
    // Small print right above a bubble: a group member's name, or "You replied to …".
    for (const a of texty) {
      const top = a.Y0, above = Math.max(0, ...outer.filter((o) => o !== a.box && o.y1 * k <= top + k && meets({ ...o, y0: 0, y1: 1 }, { ...a.box, y0: 0, y1: 1 })).map((o) => (o.y1 + 1) * k));
      const from = Math.max(above + k, top - x * 4.2); if (top - from < x * 1.1) continue;
      const strip = ink(img, small, { x0: a.box.x0, x1: Math.min(small.width - 1, Math.max(a.box.x0 + small.width * 0.55, a.box.x0 > small.width * 0.15 && a.box.x1 > small.width * 0.88 ? a.box.x1 : 0)), y0: from / k, y1: top / k - 2 }, outer, page.color);
      if (strip) { strip.kind = "label"; strip.of = a; strip.marks = marks(img, strip); if (strip.marks.length >= 2) areas.push(strip); }
    }
    areas.boxes = boxes; areas.push(...looseEmoji(img, small, outer, page, x));
    return compose(img, areas, x, small, page, "bubbles");
  }
  /* Letters touching the edge of their box mean the box is too small. It grows until it reaches a clear line, or stays as it was. */
  function widen(img, small, a, outer) {
    const k = small.k, tall = median(a.marks.filter((m) => m.h >= 6 && m.w >= 3 && m.area / (m.w * m.h) < 0.75 && m.w < m.h * 4).map((m) => m.h)); if (!tall) return a;
    const cut = a.strong * 0.38; let now = a;
    for (const side of ["y0", "y1", "x0", "x1"]) {
      const across = side[0] === "x", low = side[1] === "0", b = now.box, edge = across ? now.w : now.h;
      const hit = now.marks.filter((m) => (low ? m[side] <= 1 : m[side] >= edge - 2) && m.area / (m.w * m.h) < 0.8 && m.w < tall * 5 && m.h < tall * 2 && (across ? m.h > tall * 0.3 : m.w > tall * 0.12));
      if (hit.length < (across ? 1 : 2)) continue;
      const n = { ...b, left: new Map(b.left), right: new Map(b.right), mended: true }, most = Math.ceil(tall * (across ? 14 : 1.4) / k) + 2; let done = false, clear = 0;
      for (let step = 1; step <= most && !done; step++) {
        const p = low ? b[side] - step : b[side] + step; if (p < 1 || p >= (across ? small.width : small.height) - 1) break;
        const line = across ? { x0: p, x1: p, y0: b.y0, y1: b.y1 } : { x0: b.x0 + 3, x1: b.x1 - 3, y0: p, y1: p };
        if (outer.some((o) => o !== a.box && meets(o, line))) break;
        n[side] = p;
        if (across) for (let y = b.y0; y <= b.y1; y++) (low ? n.left : n.right).set(y, p); else { n.left.set(p, b.left.get(b[side]) ?? b.x0); n.right.set(p, b.right.get(b[side]) ?? b.x1); }
        // The new line is clear when nothing on it stands out from the fill.
        let ink = 0; for (let q = across ? line.y0 + 2 : line.x0; q <= (across ? line.y1 - 2 : line.x1); q++) { const at = (across ? q * small.width + p : p * small.width + q) * 3, f = across ? rowFill(small, b, q) : b.color; if (apart([small.data[at], small.data[at + 1], small.data[at + 2]], f) > (across ? 28 : 45)) ink++; }
        clear = ink ? 0 : clear + 1; done = clear >= (across ? Math.max(3, tall * 0.45 / k) : 1);
      }
      if (!done) continue;
      n.w = n.x1 - n.x0 + 3; n.h = n.y1 - n.y0 + 3;
      const next = ink(img, small, n, now.holes || []); if (!next) continue;
      next.kind = now.kind; next.holes = now.holes; next.marks = marks(img, next); now = next;
    }
    if (now !== a) outer.splice(outer.indexOf(a.box), 1, now.box);
    return now;
  }
  /* One to three emoji on their own are sent large and without a bubble. They stand in a row on the page, all the same size. */
  function looseEmoji(img, small, outer, page, x) {
    const k = small.k, a = ink(img, small, { x0: 0, y0: 0, x1: small.width - 1, y1: small.height - 1 }, outer, page.color); if (!a) return [];
    const top = Math.min(...outer.filter((o) => o.h > 14 && o.w > small.width * 0.12 && o.w < small.width * 0.9 && o.y0 > small.height * 0.06).map((o) => o.y0)) * k, end = Math.max(...outer.map((o) => o.y1)) * k;
    const big = marks(img, a).filter((m) => m.h > x * 2.6 && m.h < x * 9 && m.w > m.h * 0.75 && m.w < m.h * 4.6 && m.vivid > m.area * 0.45 && m.area / (m.w * m.h) > 0.5 && m.y0 > top - x * 14 && m.y1 < end), rows = [];
    for (const m of big.sort((p, q) => p.x0 - q.x0)) { const r = rows.find((q) => Math.abs(q.y0 - m.y0) < m.h * 0.25 && Math.abs(q.y1 - m.y1) < m.h * 0.25 && m.x0 - q.x1 < m.h * 0.6); if (r) { r.x1 = m.x1; r.y0 = Math.min(r.y0, m.y0); r.y1 = Math.max(r.y1, m.y1); r.parts.push(m); } else rows.push({ x0: m.x0, x1: m.x1, y0: m.y0, y1: m.y1, parts: [m] }); }
    return rows.map((r) => {
      const h = r.y1 - r.y0 + 1, emoji = r.parts.flatMap((m) => { const n = Math.max(1, Math.round(m.w / (h * 1.08))); return Array.from({ length: n }, (_, i) => ({ x0: m.x0 - r.x0 + m.w * i / n, x1: m.x0 - r.x0 + m.w * (i + 1) / n - 1, y0: 0, y1: h - 1, whole: n === 1 })); });
      const box = { x0: Math.round(r.x0 / k), x1: Math.round(r.x1 / k), y0: Math.round(r.y0 / k), y1: Math.round(r.y1 / k), w: (r.x1 - r.x0) / k, h: h / k, color: page.color, left: new Map(), right: new Map() };
      return { kind: "loose", X0: r.x0, Y0: r.y0, w: r.x1 - r.x0 + 1, h, d: new Uint8Array((r.x1 - r.x0 + 1) * h), strong: 200, box, marks: [], emoji, lines: [{ y0: 0, y1: h - 1, only: true }] };
    });
  }
  function whole(img, small, page) {
    const fill = page ? page.color : [255, 255, 255];
    const a = ink(img, small, { x0: 0, y0: 0, x1: small.width - 1, y1: small.height - 1 }, [], fill);
    if (!a) return null;
    a.kind = "page"; a.marks = marks(img, a);
    return compose(img, [a], median(a.marks.filter((m) => m.h >= 4 && m.w >= 2 && m.h < 120 && m.area / (m.w * m.h) < 0.9).map((m) => m.h)), small, page, "page");
  }
  function compose(img, areas, x, small, page, mode) {
    if (!x) return null;
    const scale = Math.max(0.5, Math.min(4, 21 / x)), pad = 24, parts = [];
    let width = 0, height = pad;
    const place = (a) => { a.x = x; a.scale = scale * (a.zoom || 1); a.at = height; parts.push(a); height += Math.ceil(a.h * a.scale) + pad; width = Math.max(width, Math.ceil(a.w * a.scale) + pad * 2); };
    for (const a of areas) {
      if (a.kind === "loose") { place(a); continue; }
      takeEmoji(img, a, x); if (a.kind === "bubble") dropWave(a, x); linesOf(a, x);
      // An emoji cut off by the bubble's edge, or in a small pill hanging under it, is a reaction. It is usually from the other person.
      if (a.kind === "bubble" && a.box.left) {
        const thin = (l) => { const y = Math.round(((l.y0 + l.y1) / 2 + a.Y0) / small.k), from = a.box.left.get(y), to = a.box.right.get(y); return l.y0 > a.h * 0.4 && from !== undefined && to - from < (a.box.x1 - a.box.x0) * 0.6; };
        a.emoji = a.emoji.filter((e) => e.y1 < a.h - 2 && e.y0 > 1 && !thin(e)); a.lines = a.lines.filter((l) => !thin(l) && (!l.only || a.emoji.some((e) => e.y0 === l.y0)));
      }
      const stamp = splitStamp(a, x);
      if (a.lines.length || stamp) place(a);
      if (stamp) place(stamp);
    }
    if (!parts.length) return null;
    const out = new Uint8ClampedArray(width * height).fill(255), cubic = (p, q, r, t, f) => q + 0.5 * f * (r - p + f * (2 * p - 5 * q + 4 * r - t + f * (3 * (q - r) + t - p)));
    for (const a of parts) {
      const step = 1 / a.scale, at = (X, Y) => X < 0 || Y < 0 || X >= a.w || Y >= a.h ? 0 : a.d[Y * a.w + X], W = Math.floor(a.w * a.scale), H = Math.floor(a.h * a.scale);
      for (let y = 0; y < H; y++) for (let q = 0; q < W; q++) {
        const sx = (q + 0.5) * step - 0.5, sy = (y + 0.5) * step - 0.5, ix = Math.floor(sx), iy = Math.floor(sy), fx = sx - ix, fy = sy - iy;
        let v;
        if (a.scale > 1.3) { const row = (j) => cubic(at(ix - 1, iy + j), at(ix, iy + j), at(ix + 1, iy + j), at(ix + 2, iy + j), fx); v = cubic(row(-1), row(0), row(1), row(2), fy); }
        else v = (at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx) * (1 - fy) + (at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx) * fy;
        out[(a.at + y) * width + q + pad] = 255 - Math.max(0, Math.min(255, (v - a.strong * 0.1) / (a.strong * 0.8) * 255));
      }
    }
    return { data: out, width, height, parts, boxes: areas.boxes || [], scale, pad, small, page, mode, x };
  }

  /* ---------- 4. Put the recognised words back together as a chat ---------- */
  const DATE = "(?:today|yesterday|(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:mon|tue|wed|thu|fri|sat|sun)|\\d{1,2}[/.\\-]\\d{1,2}(?:[/.\\-]\\d{2,4})?|(?:\\d{1,2} )?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?(?: \\d{1,2})?(?:,? \\d{4})?)";
  const TIME = "\\d{1,2}[:.]\\d{2}\\s*(?:[ap]\\.?m\\.?)?";
  const SYSTEM = new RegExp("^(?:" + [DATE + "(?:,? (?:at )?" + TIME + ")?", TIME, "\\d+ unread messages?", "unread messages?", "new messages?", "(?:message|type a message|write a message|send a (?:message|chat)|start a message|text message|imessage|aa|search|reply|chat|message\\.\\.\\.)[.\\u2026]*", "seen(?: .{0,24})?", "delivered", "read(?: " + TIME + "| " + DATE + ")?", "sent", "edited", "forwarded(?: many times)?", "typing[.\\u2026]*", "(?:missed )?(?:voice|video) call.*", ".*end-to-end encrypted.*", ".*disappearing messages.*", ".* took a screenshot\\.?", "tap (?:and hold )?to .*", "learn more"].join("|") + ")$", "i");
  const REPLIED = /\brepl(?:ied|ying)\b|\bresponded to\b/i, fixBars = (t) => t.replace(/(^|[.!?,] )1 (?=(?:know|do|don'?t|might|may|am|was|will|would|won'?t|can|can'?t|could|couldn'?t|have|haven'?t|had|just|love|think|thought|miss|need|want|feel|hate|said|told|did|didn'?t|wish|hope|swear|really|never|still|saw|got|mean|even|guess|understand|promise)\b)/gi, "$1I ").replace(/(^|[\s"\u201c(])[|](?=$|[\s.,!?]|['\u2019](?:m|ll|ve|d)\b)/g, "$1I").replace(/^\[(?=[a-z]+ [^\]]*$)/, "I ");
  const isName = (t) => /^~?\s?[\p{L}@][\p{L}\p{N} ._'\u2019\-]{1,28}$/u.test(t) && t.split(/\s+/).length <= 4 && !SYSTEM.test(t);

  // A one- or two-letter guess touching an emoji is a piece of its picture.
  const tidy = (ws) => ws.filter((w, i) => w.emoji || w.sure >= 65 || w.text.replace(/[^\p{L}\p{N}]/gu, "").length > 2 || !(ws[i - 1]?.emoji || ws[i + 1]?.emoji));
  function words(shot, result) {
    for (const a of shot.parts) for (const l of a.lines) l.words = [];
    for (const w of result) {
      const cy = (w.y0 + w.y1) / 2, a = shot.parts.find((p) => cy >= p.at - 6 && cy <= p.at + p.h * p.scale + 6); if (!a || !w.text.trim()) continue;
      const y = (cy - a.at) / a.scale, x0 = (w.x0 - shot.pad) / a.scale, x1 = (w.x1 - shot.pad) / a.scale;
      const line = a.lines.reduce((best, l) => { const gap = Math.max(0, l.y0 - y, y - l.y1); return !best || gap < best.gap ? { l, gap } : best; }, null);
      if (line && line.gap < shot.x) line.l.words.push({ text: w.text.trim(), x0, x1, h: (w.y1 - w.y0) / a.scale, sure: w.confidence });
    }
    for (const a of shot.parts) {
      for (const e of a.emoji) {
        const c = (e.y0 + e.y1) / 2, word = { text: e.char || "[emoji]", emoji: true, x0: e.x0, x1: e.x1, h: 0, sure: 100 }, l = a.lines.find((n) => c > n.y0 - shot.x * 0.6 && c < n.y1 + shot.x * 0.6);
        if (l) l.words.push(word); else a.lines.push({ y0: e.y0, y1: e.y1, words: [word] });
      }
      a.lines.sort((p, q) => p.y0 - q.y0);
      for (const l of a.lines) l.words = tidy(l.words.sort((p, q) => p.x0 - q.x0));
    }
  }
  /* A time in small print is not part of the message; a time in normal-size text ("by 10:30") is. */
  function settleStamp(shot, a) {
    const stamp = shot.parts.find((p) => p.of === a && p.kind === "stamp"); if (!stamp) return;
    const ws = stamp.lines[0].words, t = ws.map((w) => w.text).join(""), letters = t.replace(/[ap]\.?m\.?|edited/gi, "").replace(/[^\p{L}]/gu, "").length, digits = t.replace(/\D/g, "").length;
    const alone = !a.lines.length && !a.emoji.length;
    if (digits >= 2 || (letters < 3 && !(alone && letters)) || ws.reduce((n, w) => n + w.sure, 0) / ws.length < 55) return;
    let line = a.lines.filter((l) => l.y0 <= stamp.dy + stamp.h && l.y1 >= stamp.dy)[0]; if (!line) a.lines.push(line = { y0: stamp.dy, y1: stamp.dy + stamp.h, words: [] });
    line.words.push(...ws.map((w) => ({ ...w, x0: w.x0 + stamp.dx, x1: w.x1 + stamp.dx }))); line.words.sort((p, q) => p.x0 - q.x0);
  }
  const textOf = (ws) => fixBars(ws.map((w) => w.text).join(" ")).replace(/ ([,.!?;:])(?= |$)/g, "$1").replace(/[\u2018\u2019\u0060\u00b4]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ").trim();
  function hue(img, a, l) {
    const t = [0, 0, 0]; let n = 0;
    for (let y = Math.floor(l.y0); y <= l.y1; y++) for (let x = 0; x < a.w; x++) if (a.d[y * a.w + x] > a.strong * 0.7) { const p = ((y + a.Y0) * img.width + x + a.X0) * 4; for (let c = 0; c < 3; c++) t[c] += img.data[p + c]; n++; }
    return n ? Math.max(...t) / n - Math.min(...t) / n : 0;
  }

  /* The end of a bubble holds its time and ticks. A time is dropped when it is in smaller print or stands apart from the sentence. */
  function trimEnd(ws, x, last) {
    ws = [...ws]; const heights = ws.filter((w) => !w.emoji && /[bdfhklt\p{Lu}]/u.test(w.text)).map((w) => w.h);
    while (ws.length > 1) {
      const w = ws[ws.length - 1], before = last > 1 ? ws[ws.length - 2] : null; if (w.emoji) break;
      const mark = /^[^\p{L}\p{N}?!.,:;)("'\u2026-]{1,2}$/u.test(w.text), time = /^\d{1,2}[:.]\d{2}$/.test(w.text) && heights.length > 0 && (w.h < median(heights) * 0.85 || (before && w.x0 - before.x1 > x * 1.6));
      const dot = before && /^[.,:;'\u2018\u2019`_-]$/.test(w.text) && (w.sure < 85 || w.x0 - before.x1 > x * 0.45);
      if (!mark && !time && !dot) break; ws.pop(); last--;
    }
    return ws;
  }
  function endsInTime(l, x, wide) {
    let i = l.words.length - 1;
    // A misread time still stands apart, in unsure digits: "(5." for 9:15.
    const time = (w, before) => /^\d{1,2}[:.]\d{2}$/.test(w.text) || (!w.emoji && before && w.sure < 70 && /\d/.test(w.text) && !/\p{L}{2}/u.test(w.text) && w.text.length < 6 && w.x0 - before.x1 > x * 1.6);
    while (i >= 0 && !time(l.words[i], l.words[i - 1])) i--;
    const w = l.words[i]; if (!w || l.words.length - i > 3 || w.x1 < wide - x * 7) return false;
    const letters = l.words.slice(0, i).filter((q) => !q.emoji && /[bdfhklt\p{Lu}]/u.test(q.text)).map((q) => q.h), before = l.words[i - 1];
    if (before && !(letters.length && w.h < median(letters) * 0.88) && w.x0 - before.x1 <= x * 1.6) return false;
    l.words.length = i; return true; // what follows the time is ticks
  }
  // Icons and patterns come back as a few unsure letters.
  const junk = (ws, t) => { const heard = ws.filter((w) => !w.emoji), n = t.replace(/\[emoji\]/g, "").replace(/[^\p{L}\p{N}]/gu, "").length; return heard.length > 0 && (n === 0 ? !/[?!.\u2026]/.test(t) : n <= 12 && heard.reduce((sum, w) => sum + w.sure * Math.max(1, w.text.length), 0) / heard.reduce((sum, w) => sum + Math.max(1, w.text.length), 0) < (n < 3 ? (ws.length > heard.length + 1 ? 101 : 75) : n < 5 ? 58 : 50)); };
  const near = (a, b) => { let p = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); p = q; } return p[b.length]; };
  // The empty "Message" box, with its icons, in the languages a phone is likely to be set to.
  const inputBox = (t) => t.replace(/\[emoji\]/g, "").length < 24 && t.toLowerCase().split(/\s+/).some((w) => ["message", "messaggio", "mensaje", "mensagem", "nachricht", "imessage"].some((m) => near(w.replace(/[^\p{L}]/gu, ""), m) <= 2));

  function read(img, shot, result) {
    words(shot, result);
    const doubtful = [], keep = (ws) => { for (const w of ws) if (!w.emoji && w.sure < 55 && /\p{L}{2}/u.test(w.text)) doubtful.push(w.text); };
    const done = (messages) => ({ messages, text: messages.map((m) => (m.who ? m.who + ": " : "") + m.text).join("\n"), doubtful: [...new Set(doubtful)], emoji: messages.reduce((n, m) => n + (m.text.match(/\[emoji\]/g) || []).length, 0) });
    if (shot.mode === "page") return done(readPage(img, shot, keep));
    const w = shot.small.width, page = shot.page, framed = page.x1 - page.x0 > w * 0.6 && page.x1 - page.x0 < w * 0.92 && shot.parts.filter((p) => p.kind === "bubble" && p.box.x0 >= page.x0 && p.box.x1 <= page.x1).length >= shot.parts.filter((p) => p.kind === "bubble").length * 0.6, pane = framed || (w > shot.small.height * 1.1 && page.x1 - page.x0 > w * 0.4), left = pane ? page.x0 : 0, right = pane ? page.x1 : w, span = right - left;
    const messages = [];
    // When both people are on screen, their own bubbles show where each side's edge is (avatars push one side in).
    const clear = shot.parts.filter((p) => p.kind === "bubble" && p.lines.length && p.box.x1 - p.box.x0 < span * 0.9).map((p) => ({ b: p.box, lean: (p.box.x0 - left) / span - (right - p.box.x1) / span })), yours = clear.filter((c) => c.lean > 0.12 && (right - c.b.x1) / span < 0.12), theirs = clear.filter((c) => c.lean < -0.12 && (c.b.x0 - left) / span < 0.2);
    const edges = yours.length && theirs.length ? { right: median(yours.map((c) => c.b.x1)), left: median(theirs.map((c) => c.b.x0)) } : null;
    // A chat never has four boxes side by side: those are keyboard keys or a toolbar. Below two rows of keys there is no chat.
    const bubbles = shot.parts.filter((p) => p.kind === "bubble"), short = (p) => p.box.x1 - p.box.x0 < span * 0.45 && p.lines.reduce((n, l) => n + l.words.length, 0) < 3;
    const beside = (p) => { const c = (p.box.y0 + p.box.y1) / 2, row = [p]; for (const q of bubbles) if (q !== p && short(q) && Math.abs((q.box.y0 + q.box.y1) / 2 - c) < p.box.h * 0.3 && q.box.h < p.box.h * 1.6 && q.box.h > p.box.h * 0.6 && row.every((o) => q.box.x0 > o.box.x1 || q.box.x1 < o.box.x0)) row.push(q); return row.length; };
    const rows = new Map(bubbles.filter(short).map((p) => [p, beside(p)])), keys = bubbles.filter((p) => rows.get(p) > 6), under = keys.length > 12 ? Math.min(...keys.map((p) => p.box.y0)) - 3 : Infinity;
    // Icons along the bottom, whatever their size.
    const foot = (a) => a.box.y0 > shot.small.height * 0.85 && bubbles.filter((p) => Math.abs(p.box.y0 + p.box.y1 - a.box.y0 - a.box.y1) < 20).length > 3;
    let name = null; const lowest = Math.max(...shot.parts.filter((p) => p.kind === "bubble").map((p) => p.box.y1));
    for (const a of shot.parts.filter((p) => (p.kind === "bubble" && !p.box.quote) || p.kind === "loose").sort((p, q) => p.Y0 - q.Y0)) {
      if (a.kind === "loose") {
        // Without a name for at least one of them it could be an avatar or a picture.
        const b = a.box, L = (b.x0 - left) / span, Q = (right - b.x1) / span; if ((a.emoji.length < 2 && (!a.emoji[0].char || a.h < shot.x * 3.6)) || Math.abs(L - Q) < 0.2) continue;
        messages.push({ who: Q < L ? "You" : name || "Them", text: a.emoji.map((e) => e.char || "[emoji]").join("") }); continue;
      }
      if (rows.get(a) > 3 || a.box.y0 > under || foot(a)) continue;
      settleStamp(shot, a);
      // The bar marks a quoted message that noise has blurred into this bubble. The reply is what comes below it.
      if (a.bar && a.lines.some((l) => l.words.length && l.y0 > a.bar.y1)) a.lines = a.lines.filter((l) => (l.y0 + l.y1) / 2 > a.bar.y1 || (l.y0 + l.y1) / 2 < a.bar.y0 - shot.x);
      const lines = a.lines.filter((l) => l.words.length), all = textOf(lines.flatMap((l) => l.words)), b = a.box;
      if (b.y1 < shot.small.height * 0.08 && /^(?:edit|back|messages|done|cancel|chats?)$/i.test(all)) continue; // buttons in the top bar
      if (!all || SYSTEM.test(all) || SYSTEM.test(all.replace(/\[emoji\]|[^\p{L}\p{N}\p{P}\s]/gu, "").trim())) continue;
      const said = lines.flatMap((l) => l.words).filter((q) => !q.emoji && /[\p{L}\p{N}]/u.test(q.text)), icons = (all.match(/\[emoji\]/g) || []).length;
      if (icons > 3 && (b.y0 < shot.small.height * 0.12 || b.y1 > lowest - 3) && (!said.length || (all.length - icons * 7 < 30 && median(said.map((q) => q.sure)) < 75))) continue; // a row of icons
      if (!/[\p{L}\p{N}?!]/u.test(all) && !lines.some((l) => l.words.some((q) => q.emoji))) continue;
      const gapL = (b.x0 - left) / span, gapR = (right - b.x1) / span;
      if (b.y0 < 6 && b.w > span * 0.5 && !shot.parts.some((p) => p.kind === "bubble" && p !== a && apart(p.box.color, b.color) < 12)) continue; // the app's top bar
      if (gapL < -0.02 || gapR < -0.02 || b.x1 - b.x0 > span * 0.96) continue; // a sidebar row or a bar across the screen
      // A bubble that lost its end to noise can look centred; its colour still says whose it is.
      const mine = yours.some((c) => c.b !== b && apart(c.b.color, b.color) < 10) && !theirs.some((c) => apart(c.b.color, b.color) < 14), his = !mine && theirs.some((c) => c.b !== b && apart(c.b.color, b.color) < 10) && !yours.some((c) => apart(c.b.color, b.color) < 14);
      if (b.x1 - b.x0 > span * 0.9 && !mine && !his) continue; // a bar across the screen
      if (!mine && gapL > 0.2 && gapR > 0.12 && Math.abs(gapL - gapR) < 0.12) continue; // centred: a date or a notice
      if (!mine && Math.abs(gapL - gapR) < 0.03 && gapR > 0.07 && !shot.parts.some((p) => p.kind === "bubble" && p !== a && apart(p.box.color, b.color) < 12 && Math.abs(p.box.x0 - b.x0) < span * 0.02)) continue;
      if (junk(lines.flatMap((l) => l.words), all)) continue;
      if (b.y1 > lowest - 2 && all.replace(/[^\p{L}\p{N}]/gu, "").length < 4 && !shot.parts.some((p) => p.kind === "bubble" && p !== a && apart(p.box.color, b.color) < 12)) continue; // icons in an empty input box
      // An empty input box: faint words, or a send button beside it.
      if (b.y1 > lowest - span * 0.02 && b.y1 > shot.small.height * 0.8 && b.w > span * 0.4 && lines.length === 1) {
        const strengths = shot.parts.filter((p) => p.kind === "bubble" && p !== a && p.lines.length).map((p) => p.strong);
        if (a.strong < median(strengths) * 0.55 || shot.boxes.some((o) => o !== b && o.w < o.h * 1.7 && o.w > o.h * 0.6 && o.h > b.h * 0.4 && o.x1 > b.x1 - 3 && o.x0 > b.x1 - o.w && (o.y0 + o.y1) / 2 > b.y0 && (o.y0 + o.y1) / 2 < b.y1)) continue;
      }
      // The box at the bottom, coloured like the page and unlike any bubble, holds a draft that was never sent.
      if (b.y1 > lowest - 3 && b.y1 > shot.small.height * 0.8 && b.w > span * 0.4 && apart(b.color, page.color) < 7 && !shot.parts.some((p) => p.kind === "bubble" && p !== a && b.y0 - p.box.y0 > 30 && apart(p.box.color, b.color) < 7)) continue;
      if (inputBox(all) && (b.y1 > lowest - span * 0.02 || b.y1 > shot.small.height * 0.85)) continue;
      const you = mine || (his ? false : edges ? edges.right - b.x1 < b.x0 - edges.left : gapR < gapL), label = shot.parts.find((p) => p.of === a && p.kind === "label"), over = label ? textOf((label.lines.filter((l) => l.words.length).pop() || { words: [] }).words) : "";
      if (REPLIED.test(over)) continue; // the faded copy of an older message
      if (you) name = null;
      else {
        const first = lines[0], own = lines.length > 1 && textOf(first.words).replace(/^[+(]?[\d\s()-]{8,}/, "").replace(/\s*[+(]?[\d\s()-]{8,}$/, "").trim();
        if (own && isName(own) && hue(img, a, first) > 60 && hue(img, a, lines[1]) < hue(img, a, first) * 0.5) { name = own.replace(/^~\s?/, ""); lines.shift(); }
        else if (isName(over) && label.lines.length && label.lines[label.lines.length - 1].words.every((q) => q.sure > 60) && Math.min(...label.lines[label.lines.length - 1].words.map((q) => q.x0), 1e9) < shot.x * 6) name = over;
      }
      // Bubbles stacked so close that they became one: each still ends in its own small time.
      const ends = lines.map((l, i) => l.words.length > 1 || i ? endsInTime(l, shot.x, a.w) : false), groups = [[]]; lines.forEach((l, i) => { groups[groups.length - 1].push(l); if (ends[i] && i < lines.length - 1) groups.push([]); });
      for (const part of groups) {
      const lines = part.filter((l) => l.words.length); if (!lines.length) continue;
      const ws = trimEnd(lines.flatMap((l) => l.words), shot.x, lines.length ? lines[lines.length - 1].words.length : 0), text = textOf(ws); if (!/[\p{L}\p{N}?!]/u.test(text) && !ws.some((q) => q.emoji)) continue;
      keep(ws); messages.push({ who: you ? "You" : name || "Them", text });
      }
    }
    // One name, only on the opening messages, and the other side unnamed after that: it is the contact's name in the header, not a group member's.
    const names = new Set(messages.map((m) => m.who).filter((n) => n !== "You" && n !== "Them")), reply = messages.findIndex((m) => m.who === "You");
    if (names.size === 1 && reply > 0 && messages.slice(reply).some((m) => m.who === "Them") && !messages.slice(reply).some((m) => names.has(m.who))) for (const m of messages) if (names.has(m.who)) m.who = "Them";
    return done(messages);
  }

  /* Snapchat, Discord, Slack and comment threads have no bubbles: a name line, then the text under it. */
  function readPage(img, shot, keep) {
    const a = shot.parts[0], out = [];
    let who = null, wide = 0, prev = null;
    const lines = a.lines.filter((l) => l.words.length).map((l) => ({ l, text: textOf(l.words) }));
    for (const { l } of lines) wide = Math.max(wide, l.words[l.words.length - 1].x1);
    const head = (t, l) => {
      let m = t.match(new RegExp("^\\W*(.{2,30}?)\\s+(?:(?:" + DATE + ")\\s+(?:at\\s+)?)?" + TIME + "$", "i")) || t.match(/^\W*([\w.]{2,30})\s+(?:\d{1,3}\s?(?:s|m|min|h|hr|d|w|wk|y)|just now)\b.{0,12}$/i);
      if (m && isName(m[1])) return m[1];
      m = t.match(/^\W{0,2}([\p{Lu}][\p{Lu}\p{N} .'-]{1,24})$/u);
      return m && hue(img, a, l) > 60 ? (/^me$/i.test(m[1]) ? "You" : m[1].toLowerCase().replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase())) : null;
    };
    const heads = lines.map(({ l, text }) => head(text, l)), named = heads.filter(Boolean).length >= 2;
    lines.forEach(({ l, text }, i) => {
      if (named && heads[i]) { who = heads[i]; prev = null; return; }
      if (SYSTEM.test(text) || (named && !who) || /^(?:reply|like|see translation|view \d+ .*repl.*|hide replies|\d+ likes?)(?: .{0,12})?$/i.test(text) || !/[\p{L}\p{N}]|\[emoji\]|\p{Extended_Pictographic}/u.test(text)) return;
      if (i === lines.length - 1 && !l.words.some((w) => !w.emoji || w.text !== "[emoji]")) return; // icons beside the input box
      const ws = l.words, t = textOf(ws); if (junk(ws, t)) return; keep(ws);
      // A line continues on the next one only when the next word would not have fitted.
      if (named && prev && prev.end + ws[0].x1 - ws[0].x0 + a.x * 0.6 > wide && l.y0 - prev.y1 < a.x * 2.2) prev.m.text += " " + t; else out.push({ who: named ? who : null, text: t });
      prev = { end: l.words[l.words.length - 1].x1, y1: l.y1, m: out[out.length - 1] };
    });
    return out;
  }

  /* ---------- 5. Name the emoji by comparing pictures ---------- */
  /* Reference art: Noto, Twemoji and Fluent from emoji-sprites.webp, plus the device's own emoji font, which is an exact match on
     iPhones. Apps draw emoji differently, so a close call stays "[emoji]" instead of becoming a wrong feeling. */
  const SPRITE = { file: "emoji-sprites.webp", cell: 24, across: 48, sets: 3, order: "❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💔 💕 💞 💓 💗 💖 💘 💯 😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 🙃 😉 😌 😍 🥰 😘 😋 😜 🤪 🤗 🤭 🤔 🤐 😐 😑 😶 😏 😒 🙄 😬 😔 😪 😴 😷 🤢 🤮 🥵 🥶 🥴 😎 😕 😟 🙁 ☹️ 😮 😳 🥺 😨 😰 😥 😢 😭 😱 😞 😓 😩 😫 😤 😡 😠 🤬 😈 💀 💩 🥳 🫶 👍 👎 👏 🙌 🙏 👋 👌 ✌️ 🤞 💪 👀 🎉 🔥 ✨ 🌹 🎂 💃 🤦 🤷 🥹 🫠 🤩 😚 😝 😛 🤤 🥱 🫣 🫡 🤧 🥲 😖 😣 😧 😦 😲 🤯 🤡 🖕 ☺️ ❣️ 👉 👇 💋 😻 🙈 💐 🌚 🤝 ✅ ❌ 👍 👍 👍 👎 👎 👎 👏 👏 👏 🙌 🙌 🙌 🙏 🙏 🙏 👋 👋 👋 👌 👌 👌 ✌️ ✌️ ✌️ 🤞 🤞 🤞 💪 💪 💪 🫶 🫶 🫶 🤦 🤦 🤦 🤷 🤷 🤷".split(" ") };
  const GRID = 20, HALF = GRID / 2;
  // Cuts a sheet into single pictures. The device's own font is drawn on the same kind of sheet, once per emoji.
  function spriteArt(img, { cell, across, order, sets } = SPRITE) {
    const down = Math.ceil(order.length / across), out = [];
    for (let v = 0; v < sets; v++) order.forEach((char, i) => {
      const data = new Uint8ClampedArray(cell * cell * 4), X = i % across * cell, Y = (v * down + Math.floor(i / across)) * cell;
      for (let y = 0; y < cell; y++) data.set(img.data.subarray(((Y + y) * img.width + X) * 4, ((Y + y) * img.width + X + cell) * 4), y * cell * 4);
      out.push({ char, data, width: cell, height: cell });
    });
    return out;
  }
  const OWN = { cell: 64, across: 16, sets: 1, order: [...new Set(SPRITE.order)] };
  function describe(img, box, back) {
    // Everything is compared at 20x20: soft colour, plus soft edges in eight directions.
    const { x0, y0, x1, y1 } = box, w = x1 - x0, h = y1 - y0, n = GRID * GRID, rgb = [0, 1, 2].map(() => new Float32Array(n)), lum = new Float32Array(n);
    for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) {
      const t = [0, 0, 0]; let m = 0;
      const ya = y0 + y * h / GRID, yb = y0 + (y + 1) * h / GRID, xa = x0 + x * w / GRID, xb = x0 + (x + 1) * w / GRID;
      for (let j = Math.floor(ya); j < Math.max(Math.ceil(yb), Math.floor(ya) + 1); j++) for (let i = Math.floor(xa); i < Math.max(Math.ceil(xb), Math.floor(xa) + 1); i++) {
        if (i < 0 || j < 0 || i >= img.width || j >= img.height) continue;
        const f = Math.max(0.05, Math.min(j + 1, yb) - Math.max(j, ya)) * Math.max(0.05, Math.min(i + 1, xb) - Math.max(i, xa)), p = (j * img.width + i) * 4, al = back ? img.data[p + 3] / 255 : 1;
        for (let c = 0; c < 3; c++) t[c] += f * (img.data[p + c] * al + (back ? back[c] * (1 - al) : 0)); m += f;
      }
      for (let c = 0; c < 3; c++) rgb[c][y * GRID + x] = t[c] / (m || 1) / 255;
      lum[y * GRID + x] = (0.299 * t[0] + 0.587 * t[1] + 0.114 * t[2]) / (m || 1) / 255;
    }
    const at = (a, y, x) => a[(y + GRID) % GRID * GRID + (x + GRID) % GRID];
    const soft = (a, times) => { for (let k = 0; k < times; k++) { const b = new Float32Array(n), c = new Float32Array(n); for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) b[y * GRID + x] = (at(a, y - 1, x) + 2 * at(a, y, x) + at(a, y + 1, x)) / 4; for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) c[y * GRID + x] = (at(b, y, x - 1) + 2 * at(b, y, x) + at(b, y, x + 1)) / 4; a = c; } return a; };
    const half = (a) => { const b = new Float32Array(HALF * HALF); for (let y = 0; y < HALF; y++) for (let x = 0; x < HALF; x++) b[y * HALF + x] = a[y * 2 * GRID + x * 2]; return b; };
    const edges = [], gx = new Float32Array(n), gy = new Float32Array(n), side = (y, x) => lum[y * GRID + x];
    for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) { const p = y * GRID + x; gx[p] = (side(y, Math.min(GRID - 1, x + 1)) - side(y, Math.max(0, x - 1))) / (x && x < GRID - 1 ? 2 : 1); gy[p] = (side(Math.min(GRID - 1, y + 1), x) - side(Math.max(0, y - 1), x)) / (y && y < GRID - 1 ? 2 : 1); }
    let norm = 0;
    for (let o = 0; o < 8; o++) { const cx = Math.cos(o * Math.PI / 4), cy = Math.sin(o * Math.PI / 4), a = new Float32Array(n); for (let p = 0; p < n; p++) { const m = Math.hypot(gx[p], gy[p]), v = m ? (gx[p] * cx + gy[p] * cy) / m : 0; a[p] = v > 0 ? m * v * v : 0; } const e = half(soft(a, 2)); for (const v of e) norm += v * v; edges.push(e); }
    norm = Math.sqrt(norm) || 1; for (const e of edges) for (let p = 0; p < e.length; p++) e[p] /= norm;
    return { colour: rgb.map((c) => half(soft(c, 1))), edges, ratio: Math.log(w / h) };
  }
  function trim(img, back) {
    let x0 = img.width, y0 = img.height, x1 = 0, y1 = 0;
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) { const p = (y * img.width + x) * 4, al = img.data[p + 3] / 255; if (al > 0.15 && apart([0, 1, 2].map((c) => img.data[p + c] * al + back[c] * (1 - al)), back) > 45) { if (x < x0) x0 = x; if (x + 1 > x1) x1 = x + 1; if (y < y0) y0 = y; if (y + 1 > y1) y1 = y + 1; } }
    return x1 - x0 > 4 && y1 - y0 > 4 ? { x0, y0, x1, y1 } : null;
  }
  function differ(a, b) {
    let c = 0, e = 0; const n = HALF * HALF;
    for (let k = 0; k < 3; k++) for (let p = 0; p < n; p++) c += Math.abs(a.colour[k][p] - b.colour[k][p]);
    for (let o = 0; o < 8; o++) for (let p = 0; p < n; p++) e += a.edges[o][p] * b.edges[o][p];
    return c / (3 * n) + 0.4 * (1 - e) + 0.15 * Math.abs(a.ratio - b.ratio);
  }
  function emojiNamer(sprites, own) {
    const packs = new Map();
    return (img, box, back, sure = false) => {
      const key = back.map((v) => Math.round(v / 12)).join();
      if (!packs.has(key)) packs.set(key, [sprites, own].map((art) => art.map((t) => { const b = trim(t, back); return b && { char: t.char, d: describe(t, b, back) }; }).filter(Boolean)));
      const [open, mine] = packs.get(key), q = describe(img, box, null);
      const exact = mine.map((t) => ({ char: t.char, v: differ(q, t.d) })).sort((a, b) => a.v - b.v);
      if (exact.length > 1 && exact[0].v < 0.13) { const next = exact.find((t) => t.char !== exact[0].char); if (!next || next.v > exact[0].v * 1.08) return exact[0].char; }
      const by = new Map(); for (const t of open) { const v = differ(q, t.d); by.has(t.char) ? by.get(t.char).push(v) : by.set(t.char, [v]); }
      // Skin tones share a name, so only the three nearest pictures of each count.
      const list = [...by].map(([char, v]) => { v.sort((a, b) => a - b); const near = v.slice(0, 3); return { char, v: near[0] / 2 + near.reduce((x, y) => x + y, 0) / near.length / 2 }; }).sort((a, b) => a.v - b.v);
      return list.length > 1 && list[0].v < (sure ? 0.3 : 0.42) && list[1].v > list[0].v * (sure ? 1.2 : 1.11) ? list[0].char : null;
    };
  }
  function nameEmoji(img, shot, namer) {
    for (const a of shot.parts) for (const e of a.emoji) {
      const box = { x0: Math.floor(e.x0) + a.X0, y0: Math.floor(e.y0) + a.Y0, x1: Math.ceil(e.x1) + a.X0 + (e.whole ? 1 : 0), y1: Math.ceil(e.y1) + a.Y0 + (e.whole ? 1 : 0) };
      e.char = namer(img, box, a.kind === "bubble" ? a.box.color : shot.page ? shot.page.color : [255, 255, 255], a.kind === "loose" && a.emoji.length < 2);
    }
  }

  /* recognise(page) returns [{ text, confidence, x0, y0, x1, y1 }]. No bubble with words in it means the app has none. */
  /* A screenshot pasted on a plain or blurred backdrop: a straight edge runs down each side, and what lies outside it goes. */
  function crop(img) {
    const { data: d, width: w, height: h } = img, rows = Array.from({ length: 160 }, (_, i) => Math.floor(h * (0.14 + 0.72 * i / 160))), reach = Math.floor(w * 0.16);
    const step = (x) => { let n = 0; for (const y of rows) { const p = (y * w + x - 1) * 4, q = (y * w + x + 2) * 4; if (Math.max(Math.abs(d[p] - d[q]), Math.abs(d[p + 1] - d[q + 1]), Math.abs(d[p + 2] - d[q + 2])) > 24) n++; } return n / rows.length; };
    let a = 0, b = w; for (let x = 3; x < reach; x++) if (step(x) > 0.8) a = x + 2; for (let x = w - 4; x > w - reach; x--) if (step(x) > 0.8) b = x - 1;
    if (!a && b === w) return img;
    const data = new Uint8ClampedArray((b - a) * h * 4); for (let y = 0; y < h; y++) data.set(d.subarray((y * w + a) * 4, (y * w + b) * 4), y * (b - a) * 4);
    return { data, width: b - a, height: h };
  }
  async function readScreenshot(img, recognise, art = null) {
    img = crop(img);
    let last = { messages: [], text: "", doubtful: [], emoji: 0, garbled: false };
    for (const plain of [false, true]) {
      const shot = layout(img, plain); if (!shot) continue;
      if (art && shot.parts.some((a) => a.emoji.length)) { const namer = await art(); if (namer) nameEmoji(img, shot, namer); }
      const heard = await recognise(shot), garbled = guesswork(heard), now = { ...read(img, shot, heard), garbled }, size = (r) => r.text.replace(/[^\p{L}]/gu, "").length;
      // One or two letters are more likely an icon than a chat, so the whole screen gets a second look.
      if (shot.mode === "page") return size(now) > size(last) * 3 || !last.messages.length ? now : last;
      last = now; if (last.messages.length > 1 || size(last) > 12) return last;
    }
    return last;
  }

  /* When the recogniser is unsure of most words, the picture is too poor or the writing is not in Latin letters. */
  function guesswork(words) {
    const real = words.filter((w) => /\p{L}{2}/u.test(w.text || "")); return real.length > 4 && real.filter((w) => w.confidence >= 70).length < real.length / 2;
  }

  /* As a web worker, so a phone stays responsive. The page sends pixels and answers two questions: what does this cleaned
     picture say ("page"), and what do emoji look like ("art"). Nothing here touches the network. */
  if (typeof document === "undefined" && typeof importScripts === "function") {
    const waiting = new Map(); let asked = 0, art = null;
    const ask = (type, body, move = []) => new Promise((resolve, reject) => { waiting.set(++asked, { resolve, reject }); postMessage({ type, id: asked, ...body }, move); });
    const namer = () => art || (art = ask("art", { sprite: SPRITE.file, own: OWN }).then((a) => a && emojiNamer(spriteArt(a.sprite), a.own ? spriteArt(a.own, OWN) : [])));
    self.onmessage = async ({ data: m }) => {
      if (m.type === "answer") { const w = waiting.get(m.id); waiting.delete(m.id); return m.error ? w.reject(new Error(m.error)) : w.resolve(m.value); }
      try {
        const { text, doubtful, emoji, garbled } = await readScreenshot(m.img, (shot) => ask("page", { data: shot.data, width: shot.width, height: shot.height }), namer);
        postMessage({ type: "done", text, doubtful, emoji, garbled });
      } catch (e) { postMessage({ type: "failed", error: String((e && e.message) || e) }); }
    };
  }

  return { readScreenshot, emojiNamer, spriteArt, SPRITE, OWN, layout };
});
