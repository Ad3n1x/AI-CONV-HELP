const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs"), path = require("node:path");
const S = require("../screenshot.js");

/* A drawn chat. Letters are small bars, and the stand-in recogniser names each word by its number of bars: 3 bars = "ccc". */
function screen(w, h, page) {
  const data = new Uint8ClampedArray(w * h * 4);
  const fill = (x0, y0, x1, y1, c) => { for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) data.set([...c, 255], (y * w + x) * 4); };
  fill(0, 0, w, h, page);
  return { img: { data, width: w, height: h }, bubble(x0, y0, x1, y1, color, ink, words, r = 16) {
    for (let y = y0; y < y1; y++) { const d = Math.max(0, r - (y - y0), r - (y1 - 1 - y)), cut = Math.round(r - Math.sqrt(Math.max(0, r * r - d * d))); fill(x0 + cut, y, x1 - cut, y + 1, color); }
    let x = x0 + 22; for (const n of words) { for (let i = 0; i < n; i++) { fill(x, y0 + 18, x + 3, y0 + 36, ink); fill(x, y0 + 18, x + 8, y0 + 21, ink); x += 12; } x += 14; }
  } };
}
async function recognise({ data, width, height }) {
  const dark = (x, y) => data[y * width + x] < 128, rows = []; let from = -1;
  for (let y = 0; y <= height; y++) { let any = false; if (y < height) for (let x = 0; x < width && !any; x++) any = dark(x, y); if (any && from < 0) from = y; if (!any && from >= 0) { rows.push([from, y - 1]); from = -1; } }
  const out = [];
  for (const [y0, y1] of rows) {
    const bars = []; let start = -1;
    for (let x = 0; x <= width; x++) { let any = false; if (x < width) for (let y = y0; y <= y1 && !any; y++) any = dark(x, y); if (any && start < 0) start = x; if (!any && start >= 0) { bars.push([start, x - 1]); start = -1; } }
    const words = []; for (const b of bars) { const last = words[words.length - 1]; if (last && b[0] - last.x1 < (y1 - y0) * 0.7) { last.x1 = b[1]; last.n++; } else words.push({ x0: b[0], x1: b[1], n: 1 }); }
    for (const q of words) out.push({ text: String.fromCharCode(96 + q.n).repeat(q.n), confidence: 95, x0: q.x0, x1: q.x1, y0, y1 });
  }
  return out;
}
const read = (s) => S.readScreenshot(s.img, recognise, async () => null);
const GREY = [233, 233, 235], BLUE = [10, 132, 255], WHITE = [255, 255, 255], BLACK = [17, 17, 17];

test("each message gets its side, in order, on light and dark screens", async () => {
  for (const [page, theirs, ink] of [[WHITE, GREY, BLACK], [[0, 0, 0], [38, 38, 41], WHITE]]) {
    const s = screen(720, 1000, page);
    s.bubble(24, 200, 330, 254, theirs, ink, [5, 4, 6]); s.bubble(420, 290, 696, 344, BLUE, WHITE, [4, 7]);
    s.bubble(24, 380, 260, 434, theirs, ink, [6, 5]); s.bubble(24, 446, 300, 500, theirs, ink, [7, 4]);
    assert.equal((await read(s)).text, "Them: eeeee dddd ffffff\nYou: dddd ggggggg\nThem: ffffff eeeee\nThem: ggggggg dddd");
  }
});

test("a contact's name above the first message does not make them two people", async () => {
  const s = screen(720, 700, WHITE);
  s.bubble(24, 200, 330, 254, GREY, BLACK, [5, 4, 6]); s.bubble(420, 290, 696, 344, BLUE, WHITE, [4, 7]); s.bubble(24, 380, 260, 434, GREY, BLACK, [6, 5]);
  s.bubble(8, 158, 60, 196, WHITE, [90, 90, 90], [3], 1); // small print right above the first bubble
  const named = async (p) => (await recognise(p)).map((w) => (w.text === "ccc" ? { ...w, text: "Ada" } : w));
  const r = await S.readScreenshot(s.img, named, async () => null);
  assert.deepEqual(r.messages.map((m) => m.who), ["Them", "You", "Them"]);
});

test("an open keyboard is not read as messages", async () => {
  const s = screen(720, 1300, WHITE);
  s.bubble(24, 200, 330, 254, GREY, BLACK, [5, 4, 6]); s.bubble(420, 290, 696, 344, BLUE, WHITE, [4, 7]); s.bubble(24, 380, 260, 434, GREY, BLACK, [6, 5]);
  for (let y = 0; y < 1300 - 800; y++) for (let x = 0; x < 720; x++) s.img.data.set([209, 212, 217, 255], ((y + 800) * 720 + x) * 4);
  for (let row = 0; row < 4; row++) for (let i = 0; i < 9; i++) s.bubble(14 + i * 78, 830 + row * 96, 14 + i * 78 + 64, 830 + row * 96 + 72, WHITE, BLACK, [2], 8);
  assert.equal((await read(s)).text, "Them: eeeee dddd ffffff\nYou: dddd ggggggg\nThem: ffffff eeeee");
});

test("blank, tiny and noisy pictures neither throw nor invent messages", async () => {
  for (const [w, h] of [[1, 1], [3, 900], [40, 40], [720, 1000]]) assert.deepEqual((await read(screen(w, h, WHITE))).messages, []);
  const s = screen(300, 400, WHITE); let seed = 7; for (let i = 0; i < s.img.data.length; i++) if (i % 4 < 3) s.img.data[i] = (seed = (seed * 16807) % 2147483647) & 255;
  await S.readScreenshot(s.img, async () => [], async () => null);
});

test("writing the recogniser cannot read is flagged instead of passed on", async () => {
  const s = screen(720, 600, WHITE); s.bubble(24, 200, 330, 254, GREY, BLACK, [5, 4, 6]); s.bubble(420, 290, 696, 344, BLUE, WHITE, [4, 7]);
  assert.equal((await read(s)).garbled, false);
  assert.equal((await S.readScreenshot(s.img, async (p) => (await recognise(p)).map((w) => ({ ...w, confidence: 30 })), async () => null)).garbled, true);
});

test("a recogniser that fails is reported, not swallowed", async () => {
  const s = screen(720, 600, WHITE); s.bubble(24, 200, 330, 254, GREY, BLACK, [5, 4, 6]); s.bubble(420, 290, 696, 344, BLUE, WHITE, [4, 7]);
  await assert.rejects(S.readScreenshot(s.img, async () => { throw new Error("no reader"); }, async () => null), /no reader/);
});

test("the screenshot reader has no way to send a picture anywhere", () => {
  const code = fs.readFileSync(path.join(__dirname, "../screenshot.js"), "utf8");
  assert.doesNotMatch(code, /\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|importScripts\s*\(|process\.env/);
  const app = fs.readFileSync(path.join(__dirname, "../app.js"), "utf8"), part = app.slice(app.indexOf("async function pixels"), app.indexOf("/* ---------- Reading ---------- */"));
  assert.ok(part.length > 2000); assert.doesNotMatch(part, /\bfetch\s*\(|XMLHttpRequest|sendBeacon/);
});

test("the emoji pictures match the list that names them", () => {
  const file = fs.readFileSync(path.join(__dirname, "../emoji-sprites.webp")); assert.equal(file.toString("latin1", 8, 12), "WEBP");
  // The picture holds three emoji sets, one after the other, in rows of `across` cells.
  const { cell, across, sets, order } = S.SPRITE, chunk = file.toString("latin1", 12, 16); let w, h;
  if (chunk === "VP8X") { w = 1 + file.readUIntLE(24, 3); h = 1 + file.readUIntLE(27, 3); }
  else { assert.equal(chunk, "VP8L"); const bits = file.readUInt32LE(21); w = 1 + (bits & 0x3fff); h = 1 + ((bits >>> 14) & 0x3fff); }
  assert.equal(w, cell * across); assert.equal(h, cell * Math.ceil(order.length / across) * sets);
});
