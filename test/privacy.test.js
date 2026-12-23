const test = require("node:test");
const assert = require("node:assert/strict");
const { protect } = require("../privacy.js");
const engine = require("../emotion-engine.js");
const read = (text, self) => engine.analyze(text, { self }).messages;

test("names, numbers, emails, links and handles are hidden and restored exactly", () => {
  const messages = read("Tolu Ade: call Bisi on +234 803 123 4567 or b.k@mail.com\nBisi: Tolu, see https://x.io/a?b=1 and @tolu_a", "Bisi");
  const safe = protect(messages, "Tolu was late"), sent = JSON.stringify(safe.messages) + safe.context;
  assert.doesNotMatch(sent, /tolu|bisi|803|mail\.com|x\.io/i);
  assert.deepEqual(safe.messages.map((m) => m.speaker), ["Them", "You"]);
  assert.deepEqual(safe.restore(safe.messages.map((m) => m.text)), messages.map((m) => m.text));
  assert.equal(safe.restore(safe.context), "Tolu was late");
});
test("group chats keep people apart without naming them", () => {
  const safe = protect(read("Ada: hi\nObi: hello\nChi: hey", "Chi"));
  assert.deepEqual(safe.messages.map((m) => m.speaker), ["Person 1", "Person 2", "You"]);
  assert.equal(safe.restore("Person 2 greeted you"), "Obi greeted you");
});
test("names that are also feelings do not erase the feeling", () => {
  const safe = protect(read("Joy: so much joy today\nAda: well done Joy", "Ada"));
  assert.match(safe.messages[0].text, /so much joy today/); assert.doesNotMatch(safe.messages[1].text, /Joy/);
});
test("ordinary numbers, times and labels stay readable", () => {
  const text = "You: meet at 7:30 on 12/05, I paid 5000\nThem: tell them I said 100% yes";
  assert.deepEqual(protect(read(text)).messages.map((m) => m.text), ["meet at 7:30 on 12/05, I paid 5000", "tell them I said 100% yes"]);
});
test("restore leaves structure and unknown tokens alone", () => {
  const { restore } = protect(read("Ada: hi\nObi: yo", "Obi"));
  assert.deepEqual(restore({ a: ["[name 9]", 2, null, true], b: { c: "x" } }), { a: ["[name 9]", 2, null, true], b: { c: "x" } });
});
test("overlapping screenshots are joined without repeated lines", () => {
  assert.equal(engine.joinScreens("Them: a\nYou: b\nThem: c", "You: b\nThem: C.\nYou: d"), "Them: a\nYou: b\nThem: c\nYou: d");
  assert.equal(engine.joinScreens("Them: a", "You: b"), "Them: a\nYou: b");
});
