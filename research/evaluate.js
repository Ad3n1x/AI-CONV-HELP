#!/usr/bin/env node
/* End-to-end check of the shipped engine (rules + model) against human labels.
 *
 *   node research/evaluate.js <goemotions/data> [emorynlp/emotion-detection]
 *   node research/evaluate.js <goemotions/data> --rules      # precision of each hand-written rule
 *
 * The second dataset (scripted TV dialogue, Apache-2.0) is never trained or tuned on.
 */
const fs = require("fs"), path = require("path");
require("../emotion-model.js");
const engine = require("../emotion-engine.js");
const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);

function run(rows, allowed) {
  // rows: [text, Set of gold emotions (engine names)], allowed: engine emotion -> gold names that count as right
  const tiers = { stated: [0, 0], strong: [0, 0], possible: [0, 0] }, basis = {};
  const pol = { positive: [0, 0, 0], negative: [0, 0, 0] };
  let silent = 0;
  for (const [text, gold, goldPolarity] of rows) {
    const { emotions } = engine.readMessage(text);
    if (!emotions.length) silent++;
    for (const e of emotions) {
      const names = allowed(e); if (!names) continue;
      const ok = names.some((n) => gold.has(n)) ? 1 : 0;
      tiers[e.tier][0] += ok; tiers[e.tier][1]++;
      const b = (basis[e.basis] = basis[e.basis] || [0, 0]); b[0] += ok; b[1]++;
    }
    for (const p of ["positive", "negative"]) {
      const said = emotions.some((e) => e.polarity === p), is = goldPolarity.has(p);
      if (is) pol[p][2]++; if (said) pol[p][1]++; if (said && is) pol[p][0]++;
    }
  }
  const show = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v[1]).map(([k, [a, b]]) => [k, { precision: pct(a, b), shown: b }]));
  return { messages: rows.length, "no clear emotion": pct(silent, rows.length), byTier: show(tiers), byBasis: show(basis),
    tone: Object.fromEntries(Object.entries(pol).map(([k, [hit, said, is]]) => [k, { precision: pct(hit, said), recall: pct(hit, is) }])) };
}

function goEmotions(dir, split) {
  const names = fs.readFileSync(path.join(dir, "emotions.txt"), "utf8").trim().split("\n");
  const rows = fs.readFileSync(path.join(dir, split + ".tsv"), "utf8").trim().split("\n").map((l) => {
    const [text, ids] = l.split("\t"), gold = ids.split(",").map((i) => names[+i]);
    return [text, new Set(gold), new Set(gold.filter((g) => g !== "neutral").map(engine.polarity))];
  });
  // Pairs the app folds together because their labels name the same feeling at different strength.
  const same = { anger: ["anger", "annoyance"], annoyance: ["annoyance", "anger"], sadness: ["sadness", "grief"], grief: ["grief", "sadness"], fear: ["fear", "nervousness"], nervousness: ["nervousness", "fear"], exhaustion: null };
  const group = { positive: names.filter((n) => engine.polarity(n) === "positive"), negative: names.filter((n) => engine.polarity(n) === "negative") };
  return run(rows, (e) => group[e.emotion] || (e.emotion in same ? same[e.emotion] : [e.emotion]));
}

function friends(dir) {
  const rows = [];
  const map = { Joyful: "positive", Peaceful: "positive", Powerful: "positive", Mad: "negative", Sad: "negative", Scared: "negative", Neutral: "neutral" };
  for (const ep of JSON.parse(fs.readFileSync(path.join(dir, "json/emotion-detection-tst.json"))).episodes)
    for (const sc of ep.scenes) for (const u of sc.utterances) rows.push([u.transcript, new Set([u.emotion]), new Set([map[u.emotion]])]);
  const to = { anger: ["Mad"], annoyance: ["Mad"], sadness: ["Sad"], grief: ["Sad"], disappointment: ["Sad", "Mad"], remorse: ["Sad"], fear: ["Scared"], nervousness: ["Scared"], joy: ["Joyful"], excitement: ["Joyful"], amusement: ["Joyful"], positive: ["Joyful", "Peaceful", "Powerful"], negative: ["Mad", "Sad", "Scared"], love: ["Joyful", "Peaceful"], gratitude: ["Peaceful", "Joyful"], admiration: ["Joyful", "Powerful", "Peaceful"], caring: ["Peaceful"] };
  return run(rows, (e) => to[e.emotion]);
}

/* Every hand-written phrase on its own, over the training split (rules are not trained). */
function audit(dir) {
  const names = fs.readFileSync(path.join(dir, "emotions.txt"), "utf8").trim().split("\n");
  const rows = fs.readFileSync(path.join(dir, "train.tsv"), "utf8").trim().split("\n").map((l) => { const [t, ids] = l.split("\t"); return [t.replace(/\u2019/g, "'"), ids.split(",").map((i) => names[+i])]; });
  const pairs = { anger: ["anger", "annoyance"], annoyance: ["annoyance", "anger"], grief: ["grief", "sadness"], sadness: ["sadness", "grief"], nervousness: ["nervousness", "fear"], fear: ["fear", "nervousness"] };
  for (const [kind, list] of [["phrase", engine.rules.PHRASES]]) for (const [emotion, tier, re, note] of list) {
    const hits = rows.filter(([t]) => re.test(t));
    const right = hits.filter(([, g]) => emotion === "positive" || emotion === "negative" ? g.some((x) => x !== "neutral" && engine.polarity(x) === emotion) : g.some((x) => (pairs[emotion] || [emotion]).includes(x)));
    const tone = hits.filter(([, g]) => g.some((x) => x !== "neutral" && engine.polarity(x) === engine.polarity(emotion)));
    console.log([kind, emotion, tier, note || "", "n=" + hits.length, "right=" + pct(right.length, hits.length) + "%", "tone=" + pct(tone.length, hits.length) + "%", String(re).slice(0, 60)].join("  "));
  }
  /* How raters labelled comments holding each emoji or typed face: the basis for the tones in emoji.js. */
  const EMO = require("../emoji.js"), by = new Map();
  for (const [t, g] of rows) for (const k of new Set(EMO.find(t).map((e) => (e.char.charCodeAt(0) < 128 ? "typed " : "") + e.key))) {
    const s = by.get(k) || by.set(k, { n: 0, positive: 0, negative: 0 }).get(k); s.n++;
    for (const p of ["positive", "negative"]) if (g.some((x) => x !== "neutral" && engine.polarity(x) === p)) s[p]++;
  }
  for (const [k, s] of [...by].sort((a, b) => b[1].n - a[1].n)) if (s.n >= 6) console.log(["emoji", k, "n=" + s.n, "positive=" + pct(s.positive, s.n) + "%", "negative=" + pct(s.negative, s.n) + "%"].join("  "));
}

const [, , go, emory, split] = process.argv;
if (!go) { console.error("usage: node research/evaluate.js <goemotions/data> [emorynlp/emotion-detection]"); process.exit(1); }
if (emory === "--rules") { audit(go); process.exit(0); }
console.log("GoEmotions " + (split || "test"), JSON.stringify(goEmotions(go, split || "test"), null, 1));
if (emory) console.log("Friends (EmoryNLP) test", JSON.stringify(friends(emory), null, 1));
module.exports = { goEmotions, friends };
