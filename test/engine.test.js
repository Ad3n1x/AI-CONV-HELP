const test = require("node:test");
const assert = require("node:assert/strict");
require("../emotion-model.js");
const engine = require("../emotion-engine.js");
const parity = require("./fixtures/parity.json");

const read = (t) => engine.readMessage(t);
const names = (t) => read(t).emotions.map((e) => e.emotion);
const tone = (t) => [...new Set(read(t).emotions.map((e) => e.polarity))];

test("JavaScript scores match the Python model that was evaluated", () => {
  for (const { text, p } of parity) Object.values(engine.score(text).p).forEach((v, i) => assert.ok(Math.abs(v - p[i]) < 1e-3, text + " #" + i));
});

test("every emotion is backed by a verbatim quote from the message", () => {
  const texts = [...parity.map((x) => x.text), "Sooooo excited!!! can\u2019t wait", "I\u2019M SO MAD rn \ud83d\ude21", "thanks \u2764\ufe0f\u2764\ufe0f", "ok... thanks, I guess. I hate this though"];
  for (const t of texts) for (const e of read(t).emotions) assert.ok(e.quote && t.includes(e.quote), JSON.stringify([t, e]));
});

test("feelings the writer names are reported as stated", () => {
  for (const [t, e] of [["I'm so angry right now", "anger"], ["honestly im really hurt", "sadness"], ["I feel a bit anxious about tomorrow", "nervousness"], ["I'm really disappointed in you", "disappointment"], ["I am so happy", "joy"], ["I dey vex", "anger"], ["That made me really sad", "sadness"]]) {
    const hit = read(t).emotions.find((x) => x.emotion === e);
    assert.equal(hit?.tier, "stated", t + " -> " + JSON.stringify(read(t).emotions));
  }
});

test("denied feelings are not reported as felt", () => {
  for (const [t, e] of [["I'm not angry", "anger"], ["im not mad at you", "anger"], ["I'm not sad", "sadness"], ["I'm not worried about it", "nervousness"]]) {
    assert.ok(!names(t).includes(e), t); assert.equal(read(t).denied[0].emotion, e);
  }
  assert.ok(!tone("I'm not happy with you").includes("positive"));
  assert.deepEqual(names("I'm not mad, just disappointed").slice(0, 1), ["disappointment"]);
});

test("someone else's feelings are not attributed to the writer", () => {
  for (const t of ["Are you mad at me?", "You look upset, is everything ok?", "She was furious", "Do you love me?", "Don't be sad"]) {
    assert.ok(read(t).secondHand.length, t);
    assert.ok(!read(t).emotions.some((e) => ["anger", "annoyance", "sadness", "love"].includes(e.emotion)), t + JSON.stringify(names(t)));
  }
});

test("negated praise and warmth never read as positive", () => {
  for (const t of ["That's not great honestly", "I don't love you anymore", "This is not good", "I don't like the way you spoke to me", "I'm not excited about this"]) assert.ok(!tone(t).includes("positive"), t + JSON.stringify(read(t).emotions));
});

test("substrings and everyday nouns are not evidence", () => {
  for (const t of ["I'm at the bus stop", "The glove box is on the table", "Good morning", "The meeting moved to 3pm", "Can you send the report by 5pm?"]) assert.deepEqual(names(t), [], t);
  for (const t of ["I'm at the bus stop", "The deadline is Friday", "don't stop now, you're doing well"]) assert.ok(!read(t).flags.boundary, t);
});

test("bare replies are declared unreadable instead of guessed", () => {
  for (const t of ["fine.", "k", "Whatever", "ok", "sure"]) { assert.deepEqual(names(t), [], t); assert.ok(read(t).flags.unclear, t); }
});

test("sarcasm is flagged without claiming an emotion", () => {
  for (const t of ["Great, you forgot again.", "Thanks for nothing", "Oh great."]) { assert.ok(read(t).flags.sarcasm, t); assert.ok(!read(t).emotions.some((e) => e.tier !== "possible"), t); }
  for (const t of ["Thanks again!", "Great, see you at 5", "Thank you so much for helping me"]) assert.ok(!read(t).flags.sarcasm, t);
});

test("sympathy and non-apologies are not read as apologies", () => {
  for (const t of ["so sorry to hear that", "Sorry for your loss", "I'm sorry you're going through this", "I'm sorry you feel that way", "sorry if you took it that way"]) assert.ok(!names(t).includes("remorse"), t);
  assert.equal(read("so sorry to hear that").emotions[0].label, "Sympathy");
  for (const t of ["I'm so sorry for yelling at you", "I'm sorry", "sorry about your car, I'll pay for it", "sorry you had to wait", "Sorry to hear that, and I'm sorry I wasn't there"]) assert.ok(names(t).includes("remorse"), t);
  assert.ok(!names("my phone died").includes("grief"));
});

test("limits and danger are detected, idioms are not", () => {
  for (const t of ["Please stop texting me", "leave me alone", "I need some space", "I'm not comfortable with that", "No thanks", "Stop.", "I don't want to talk about it"]) assert.ok(read(t).flags.boundary, t);
  for (const t of ["I want to kill myself", "I don't want to be here anymore", "everyone would be better off without me"]) assert.ok(read(t).flags.selfHarm, t);
  for (const t of ["this traffic is killing me", "I'm dying of laughter", "I cut myself some slack", "Suicide Squad was bad"]) assert.ok(!read(t).flags.selfHarm, t);
  for (const t of ["I wish I was dead", "life isn't worth living", "I don't see the point in living", "I no wan live again", "the world would be better without me"]) assert.ok(read(t).flags.selfHarm, t);
  for (const t of ["kms", "I just want to disappear", "I'm having dark thoughts again"]) assert.ok(read(t).flags.selfHarmSoft, t);
  for (const t of ["I don't wanna die", "best thing I've ever done with my life", "it is 40 kms away", "I'm trying to stop cutting carbs", "to die for"]) assert.ok(!read(t).flags.selfHarm, t);
  for (const t of ["give me some space", "I'd rather not talk about it", "can you please not call me at work", "please respect my decision", "I don't feel comfortable with this", "we should stop seeing each other"]) assert.ok(read(t).flags.boundary, t);
  for (const t of ["don't call me before 5, I'm in class", "I need some space in the car", "the match is over", "I'm not ready yet, 5 mins"]) assert.ok(!read(t).flags.boundary, t);
  for (const t of ["I will hurt you", "I'll ruin your life", "I know where you live"]) assert.ok(read(t).flags.threat, t);
  for (const t of ["I'll kill you at FIFA", "I'll beat you at chess", "I'll deal with it"]) assert.ok(!read(t).flags.threat, t);
});

test("identity words can never be evidence", () => {
  const all = engine.features(engine.tokenize("my gay muslim nigerian friend")).map((x) => x[0]);
  assert.ok(!all.some((f) => /gay|muslim|nigeri/.test(f)));
  for (const t of ["He is gay", "She is a Muslim woman", "My friend is black"]) assert.ok(!tone(t).includes("negative"), t);
});

test("speakers are separated across common chat formats", () => {
  const who = (t) => engine.parse(t).messages.map((m) => m.speaker);
  assert.deepEqual(who("You: hi\nThem: hey\nhow are you"), ["You", "Them"]);
  assert.deepEqual(who("[12/23/26, 10:01:22 AM] Tolu: hi\n[12/23/26, 10:02:00 AM] Ade O: yo\n12/23/2026, 10:05 - Tolu: ok"), ["Tolu", "Ade O", "Tolu"]);
  assert.deepEqual(engine.parse("12/23/26, 10:01 - Messages to this chat and calls are now secured\n12/23/26, 10:02 - Tolu: hi").messages.length, 1);
  assert.deepEqual(who("Note: bring your ID\nsee https://x.com"), [null, null]);
  assert.equal(engine.parse("Them: read this: it matters").messages[0].text, "read this: it matters");
});

test("the user's own feelings are not reported as the other person's", () => {
  const r = engine.analyze("You: I'm so angry with you\nThem: ok see you at 5");
  assert.ok(!r.overall.some((e) => e.polarity === "negative")); assert.equal(r.latest.who, "Them");
  const n = engine.analyze("Tolu: I'm so angry with you\nAde: ok see you at 5");
  assert.equal(n.needsSelf, true);
  assert.deepEqual(engine.analyze("Tolu: I'm so angry with you\nAde: ok see you at 5", { self: "Tolu" }).overall.filter((e) => e.polarity === "negative"), []);
});

test("a change of tone is tracked per person", () => {
  const r = engine.analyze("Them: I'm so happy for you!\nYou: thanks\nThem: I'm really hurt you didn't tell me first");
  assert.equal(r.shift.direction, "down"); assert.equal(r.shift.who, "Them");
});

test("a limit stands until the same person comes back warmly", () => {
  assert.equal(engine.analyze("Them: I need space\nYou: ok").boundary.reopened, false);
  assert.equal(engine.analyze("Them: I need space\nYou: ok\nThem: hey, thank you for giving me time").boundary.reopened, true);
});

test("screenshot layout gives speakers only when both sides are clear", () => {
  const L = (text, x0, x1, y0) => ({ text, x0, x1, y0, y1: y0 + 30 });
  assert.equal(engine.labelBubbles([L("Are you coming?", 40, 400, 100), L("10:41", 300, 350, 135), L("Yes, leaving now", 600, 960, 200), L("in ten minutes", 600, 850, 236), L("Great", 40, 150, 330)], 1000), "Them: Are you coming?\nYou: Yes, leaving now in ten minutes\nThem: Great");
  assert.equal(engine.labelBubbles([L("One", 40, 400, 100), L("Two", 42, 300, 200)], 1000), "One\nTwo");
});

test("hostile or odd input neither throws nor hangs", () => {
  for (const t of ["", " ", "\u0000", "\ud83d", "a".repeat(20000), "not ".repeat(5000), "I'm ".repeat(5000), "(".repeat(9000), "!?".repeat(9000), "you are ".repeat(2500), "why are you ".repeat(1600), "\u0130\u0130\u0130 [name] [religion]", "مرحبا كيف حالك", "[1/1/26, 1:1] ".repeat(500)]) {
    const start = Date.now(); engine.analyze(t); assert.ok(Date.now() - start < 1500, JSON.stringify(t.slice(0, 20)) + " took " + (Date.now() - start));
  }
});

test("a thought split over several bubbles is read as one turn", () => {
  const r = engine.analyze("You: sorry I was late\nThem: Honestly I'm really hurt. I waited two hours.\nThem: fine.");
  assert.equal(r.latest.emotions[0].emotion, "sadness"); assert.equal(r.latest.emotions[0].tier, "stated"); assert.equal(r.unclear.latest, true);
  const s = engine.analyze("Them: I'm really hurt\nYou: I'm sorry\nThem: ok see you at 5");
  assert.ok(!s.latest.emotions.some((e) => e.emotion === "sadness"), "an answered message is not part of the latest turn");
});

test("OCR bars are read back as the word I", () => {
  assert.equal(engine.fixOCR("| am sad, | know. |'m sorry | a|b"), "I am sad, I know. I'm sorry I a|b");
});

test("reading in slices gives exactly the same result", async () => {
  const chat = Array.from({ length: 60 }, (_, i) => (i % 2 ? "You: thanks, that means a lot " : "Ada: I'm just disappointed, honestly ") + i).join("\n");
  for (const self of ["", "Ada"]) assert.deepEqual(await engine.analyzeInSlices(chat, { self }), engine.analyze(chat, { self }));
});
