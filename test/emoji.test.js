const test = require("node:test"), assert = require("node:assert/strict");
require("../emotion-model.js");
const EMO = require("../emoji.js"), engine = require("../emotion-engine.js"), coach = require("../coach.js");
const names = (t) => EMO.find(t).map((e) => e.name);
const read = (t) => engine.readMessage(t), feels = (t) => read(t).emotions.map((e) => e.emotion);

test("every form of an emoji is found as one emoji and named", () => {
  assert.deepEqual(names("🙏🏽"), ["folded hands"]);
  assert.deepEqual(names("🤦🏽‍♂️🤷‍♀️"), ["person facepalming", "person shrugging"]);
  assert.deepEqual(names("😮‍💨 😶‍🌫️ 😵‍💫"), ["face exhaling", "face in clouds", "face with spiral eyes"]);
  assert.deepEqual(names("❤️‍🩹❤️‍🔥❤️❤"), ["mending heart", "heart on fire", "red heart", "red heart"]);
  assert.deepEqual(names("🇳🇬🇬🇭"), ["flag: Nigeria", "flag: Ghana"]);
  assert.deepEqual(names("1️⃣ 🏴󠁧󠁢󠁥󠁮󠁧󠁿"), ["keycap 1", "flag: England"]);
  assert.equal(EMO.find("👨‍👩‍👧‍👦").length, 1);
  assert.equal(EMO.find("🏃🏿‍♀️‍➡️").length, 1);
});

test("numbers, signs and links are not emoji", () => {
  for (const t of ["12:30", "#1 * 2", "© Tobi ™", "https://x.co/D", "a:b", "ratio 3:0", "plan (b)"]) assert.deepEqual(names(t), [], t);
});

test("typed faces are read", () => {
  assert.deepEqual(names("ok :)"), ["slightly smiling face"]);
  assert.deepEqual(names(":( <3 </3 ;) T_T"), ["slightly frowning face", "red heart", "broken heart", "winking face", "crying face"]);
  assert.equal(read("see you :)").emotions[0].polarity, "positive");
});

test("every emoji meaning has a name and never claims more than a possible feeling", () => {
  for (const { char } of EMO.carriers()) {
    const e = EMO.about(char); assert.ok(e.name && e.name !== "emoji", char); assert.ok(e.use, char);
    for (const f of [e.alone, e.tone]) if (f) assert.ok(engine.LABEL[f], char + " " + f);
    for (const x of read(char).emotions) assert.equal(x.tier, "possible", char);
  }
});

test("a skin tone never changes the reading", () => {
  for (const e of ["🙏", "👍", "🤦", "👏", "🖕", "💪"]) for (const tone of ["🏻", "🏽", "🏿"]) assert.deepEqual(feels(e + tone), feels(e));
});

test("a sob or a skull is settled by the words, and left open without them", () => {
  assert.ok(read("😭😭").flags.unclear); assert.deepEqual(feels("😭😭"), []);
  assert.deepEqual(feels("that was so funny 😭"), ["amusement"]); assert.equal(read("that was so funny 😭").flags.unclear, undefined);
  assert.ok(feels("I miss you 😭").includes("sadness")); assert.equal(read("I miss you 😭").flags.unclear, undefined);
  assert.deepEqual(feels("😭😂"), ["amusement"]); assert.deepEqual(feels("😭💔"), ["sadness"]);
  assert.ok(feels("lol 💀").includes("amusement"));
});

test("a light emoji on harsh words is a maybe, not a compliment", () => {
  const r = read("I hate you 😂"); assert.ok(r.flags.unclear); assert.ok(r.emotions.every((e) => e.polarity !== "positive"));
});

test("a light emoji never hides a limit, a threat or danger", () => {
  assert.ok(read("stop texting me 😂").flags.boundary);
  assert.ok(read("I want to die 😂").flags.selfHarm);
  assert.ok(!feels("please stop 🙏").includes("gratitude"));
});

test("a warm emoji softens a bare ok; a bare ok stays open", () => {
  assert.equal(read("ok 😊").flags.unclear, undefined); assert.ok(read("ok 🙄").flags.unclear); assert.ok(read("fine 🙂").flags.unclear);
});

test("a contact name with emoji keeps its messages", () => {
  const r = engine.parse("[12/3/24, 9:01 PM] Ada 💕: hey\n[12/3/24, 9:02 PM] 👑King: hi");
  assert.deepEqual(r.messages.map((m) => [m.speaker, m.text]), [["Ada 💕", "hey"], ["👑King", "hi"]]);
});

test("a message of plain emoji is described, not interpreted", () => {
  const c = coach.coach(engine.analyze("You: where are you from?\nThem: 🇳🇬"), { goal: "continue", tone: "natural", context: "" });
  assert.match(c.summaryText, /flag: Nigeria/); assert.equal(c.replies.length, 3);
});
