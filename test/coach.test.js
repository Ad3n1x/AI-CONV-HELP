const test = require("node:test");
const assert = require("node:assert/strict");
require("../emotion-model.js");
const engine = require("../emotion-engine.js");
const { coach, escalate } = require("../coach.js");
const GOALS = ["continue", "clarify", "support", "boundary", "apologize", "direct", "end"], TONES = ["natural", "warm", "playful", "confident", "brief", "formal"];
const run = (t, o) => coach(engine.analyze(t), o);

test("every goal, tone and situation gives three distinct, complete replies", () => {
  const texts = ["Them: I'm so angry", "Them: I'm sad", "Them: my dad died", "Them: I'm worried", "Them: that's not good", "Them: I'm so sorry about yesterday", "Them: thank you!", "Them: I'm so happy", "Them: maybe", "Them: fine.", "Them: where are you?", "Them: the car is red", "You: hi", "Them: leave me alone", "Them: I want to die", "Them: I will hurt you", "You: I want to die"];
  for (const t of texts) for (const goal of GOALS) for (const tone of TONES) {
    const c = run(t, { goal, tone, context: "x" });
    assert.equal(new Set(c.replies.map((r) => r.text)).size, 3, [t, goal, tone].join());
    assert.ok(c.replies.every((r) => r.title && r.text && !/undefined|\{quote\}/.test(r.text)), [t, goal, tone].join());
    assert.ok(c.summaryTitle && c.summaryText && !/undefined|NaN/.test(c.summaryText), t);
  }
});

test("a stated limit is honoured whatever the user wants", () => {
  for (const goal of GOALS) for (const { text } of run("Them: please leave me alone", { goal, tone: "playful" }).replies) assert.doesNotMatch(text, /\?|tell me|talk/i);
});

test("danger outranks every goal", () => {
  assert.match(run("Them: I want to kill myself", { goal: "end" }).replies[0].text, /ending your life\?/);
  assert.match(run("You: I want to kill myself").summaryTitle, /Your own words/);
});

test("playful wording is not used on top of someone's upset", () => {
  for (const t of ["Them: I'm so hurt", "Them: I'm furious", "Them: my mum died"]) for (const r of run(t, { tone: "playful" }).replies) assert.doesNotMatch(r.text, /\p{Extended_Pictographic}/u);
});

test("nothing is claimed when the wording shows nothing", () => {
  const c = run("Them: The meeting moved to 3pm");
  assert.match(c.summaryTitle, /No clear emotion/); assert.match(c.summaryText, /will not guess/);
});

test("an ambiguous last line is described as ambiguous, with the earlier feeling kept in view", () => {
  const c = run("Them: I'm really disappointed\nYou: I know, I'm sorry\nThem: Whatever");
  assert.match(c.summaryTitle, /more than one feeling/); assert.match(c.summaryText, /disappointed/);
});

test("a provider can raise an alert the rules missed but cannot cancel one they found", () => {
  const hint = engine.analyze("You: how are you\nThem: I gave my watch to my brother, he should keep it now");
  assert.equal(hint.selfHarm, null);
  assert.equal(coach(escalate(hint, [{ type: "self_harm", message: 1, quote: "he should keep it now" }])).situation, "safety");
  assert.equal(coach(escalate(engine.analyze("Them: leave me alone"), [])).situation, "boundary");
  assert.equal(coach(escalate(engine.analyze("You: leave it\nThem: ok"), [{ type: "boundary", message: 0, quote: "leave it" }])).situation === "boundary", false, "the user's own limit is not one they must obey");
});

test("hyperbole-prone wording is asked about, not declared", () => {
  assert.match(run("Them: kms").summaryTitle, /Ask, don't guess/); assert.match(run("Them: kms").replies[0].text, /safe/);
});
