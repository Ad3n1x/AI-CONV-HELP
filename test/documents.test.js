const test = require("node:test"), assert = require("node:assert"), zlib = require("node:zlib"), fs = require("node:fs"), path = require("node:path");
const D = require("../documents.js"), E = require("../emotion-engine.js");
const bytes = (v) => new Uint8Array(typeof v === "string" ? Buffer.from(v) : v);
const file = (name, content) => { const b = bytes(content); return { name, size: b.length, bytes: async (a, z) => b.subarray(a, z) }; };
const read = (name, content, tools) => D.read(file(name, content), tools);
/* A zip like the ones phones and offices write. */
function zip(files, { flags = 0x800, lie } = {}) {
  const parts = [], list = []; let at = 0;
  for (const [name, content] of files) {
    const raw = Buffer.from(bytes(content)), data = zlib.deflateRawSync(raw), n = Buffer.from(name), head = Buffer.alloc(30), entry = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(flags, 6); head.writeUInt16LE(8, 8); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(n.length, 26);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(flags, 8); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(lie || raw.length, 24); entry.writeUInt16LE(n.length, 28); entry.writeUInt32LE(at, 42);
    parts.push(head, n, data); list.push(entry, n); at += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(list), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}
const CHAT = "Ada: I miss you 😭\nTunde: I'm just disappointed\nAda: fine.";
const IPHONE = "[14/03/2026, 21:00:00] Ada: \u200eMessages and calls are end-to-end encrypted.\n[14/03/2026, 21:07:33] ~\u202fAda: I miss you 😭\n\u200e[14/03/2026, 21:08:00] Ada: \u200eimage omitted\n[14/03/2026, 9:08:10\u202fPM] Tunde: ok\nNote: call me at 9\n[14/03/2026, 21:09:00] Tunde: I'm hurt \u200e<This message was edited>\n\u200e[14/03/2026, 21:09:30] Tunde: look \u200e<attached: 00000012-PHOTO-2026-03-14.jpg>\n[14/03/2026, 21:10:00] Tunde: \u200eThis message was deleted.";
const IPHONE_READ = "Ada: I miss you 😭\nTunde: ok Note: call me at 9\nTunde: I'm hurt\nTunde: look";
const word = (body) => `<?xml version="1.0"?><w:document><w:body>${body}</w:body></w:document>`, p = (...runs) => `<w:p><w:pPr><w:tabs><w:tab w:val="left"/></w:tabs></w:pPr>${runs.map((t) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`).join("")}</w:p>`;

test("text files are read whatever way the letters were saved", async () => {
  assert.equal((await read("a.txt", CHAT)).text, CHAT);
  assert.equal((await read("a.txt", "\ufeff" + CHAT.replace(/\n/g, "\r\n"))).text, CHAT);
  assert.equal((await read("a.txt", Buffer.from("\ufeff" + CHAT, "utf16le"))).text, CHAT);
  assert.equal((await read("a.txt", Buffer.from("\ufeff" + CHAT, "utf16le").swap16())).text, CHAT);
  assert.equal((await read("a.txt", Buffer.from("Ada: I\x92m fine \x96 caf\xe9", "latin1"))).text, "Ada: I\u2019m fine \u2013 caf\u00e9");
});

test("a WhatsApp export keeps the messages and drops what WhatsApp wrote", async () => {
  assert.equal((await read("_chat.txt", IPHONE)).text, IPHONE_READ);
  const android = "3/14/26, 9:40 AM - Messages and calls are end-to-end encrypted.\n3/14/26, 9:40 AM - Tunde created group \"Fam: us\"\n3/14/26, 9:41 AM - Sarah: Are we on?\n3/14/26, 1:02 PM - Luca: IMG-20260314-WA0003.jpg (file attached)\nnice one\n3/14/26, 1:03 PM - Luca: <Media omitted>\n14.03.26, 22:15 - +234 803 123 4567: I can't wait!";
  assert.equal((await read("chat.txt", android)).text, "Sarah: Are we on?\nLuca: nice one\n+234 803 123 4567: I can't wait!");
  assert.equal((await read("web.txt", "[21:07, 14/03/2026] Ada: hi\n[21:08, 14/03/2026] Tunde: hey")).text, "Ada: hi\nTunde: hey");
});

test("every name written out is one the reading accepts", async () => {
  const names = ["Dr. Ọláyínká A. Adébáyọ̀ (Work)", "Mum & Dad", "~ 💕 Bae 💕", "0803 123 4567", "Note", "Ada/Work", "A very long name that goes on and on for ever", "محمد", "Ada Work"], out = (await read("x.json", JSON.stringify(names.flatMap((n) => [{ from: n, text: "hello there" }, { from: n, text: "I'm sad" }])))).text;
  const { messages, names: heard } = E.parse(out); assert.equal(messages.length, names.length * 2); assert.equal(heard.length, names.length, heard.join(" | "));
});

test("Word files: split runs, breaks, tables, and no deleted text", async () => {
  const docx = (body, more = []) => zip([["[Content_Types].xml", "<x/>"], ["word/document.xml", word(body)], ...more]);
  const body = p("Ada: I ", "miss you 😭") + `<w:p><w:del><w:r><w:delText>gone</w:delText></w:r></w:del><w:r><w:t>Tunde: R&amp;B &lt;3</w:t><w:br/><w:t>second line</w:t></w:r><mc:AlternateContent><mc:Choice/><mc:Fallback><w:p><w:r><w:t>twice</w:t></w:r></w:p></mc:Fallback></mc:AlternateContent></w:p>`;
  assert.equal((await read("a.docx", docx(body))).text, "Ada: I miss you 😭\nTunde: R&B <3\nsecond line");
  const row = (...c) => `<w:tr>${c.map((t) => `<w:tc>${p(t)}</w:tc>`).join("")}</w:tr>`;
  assert.equal((await read("a.docx", docx(`<w:tbl>${row("Time", "Sender", "Message")}${row("10:00", "Ada", "I miss you")}${row("10:01", "Tunde", "ok")}</w:tbl>`))).text, "Ada: I miss you\nTunde: ok");
  const pictures = await read("a.docx", docx("<w:p/>", [["word/media/image1.png", "x"]])); assert.deepEqual(pictures.images.map((i) => i.name), ["image1.png"]);
});

test("OpenDocument, RTF, HTML, CSV and Excel files", async () => {
  assert.equal((await read("a.odt", zip([["mimetype", "application/vnd.oasis.opendocument.text"], ["content.xml", "<o><office:body><office:text><text:p>Ada:<text:s/>I <text:span>miss</text:span> you<office:annotation><text:p>note</text:p></office:annotation></text:p><text:p>Tunde: ok</text:p></office:text></office:body></o>"]]))).text, "Ada: I miss you\nTunde: ok");
  assert.equal((await read("a.rtf", "{\\rtf1\\ansi\\ansicpg1252{\\fonttbl\\f0 Arial;}{\\*\\x hidden}\\f0 Ada: I miss you \\uc0\\u55357 \\u56877 \\par Tunde: I\\'92m \\{ok\\} \\uc1\\u8230 ?\\par}")).text, "Ada: I miss you 😭\nTunde: I\u2019m {ok} \u2026");
  assert.equal((await read("a.html", "<html><head><title>x</title></head><body><p>Ada: hi &amp; bye</p><script>alert(1)</script><p>Tunde: <b>I love</b> you</p></body></html>")).text, "Ada: hi & bye\nTunde: I love you");
  assert.equal((await read("a.csv", 'AuthorID,Author,Date,Content\n1,ada,2026,"I said ""no"", ok?\nplease"\n2,tunde,2026,sorry')).text, "ada: I said \"no\", ok? please\ntunde: sorry");
  assert.equal((await read("a.csv", "Ada;hi\nTunde;hey\nAda;miss you\nTunde;same")).text, "Ada: hi\nTunde: hey\nAda: miss you\nTunde: same");
  const cell = (r, i) => `<c r="${r}" t="s"><v>${i}</v></c>`, sheet = `<worksheet><sheetData><row>${cell("A1", 0)}${cell("B1", 1)}${cell("D1", 2)}</row><row>${cell("A2", 3)}<c r="D2" t="inlineStr"><is><t>I'm fine</t></is></c></row><row>${cell("A3", 4)}${cell("B3", 5)}${cell("D3", 6)}</row></sheetData></worksheet>`, shared = ["Type", "Sender Name", "Text", "Outgoing", "Incoming", "Ada", "<r><t>are </t></r><r><t>you?</t></r>"];
  assert.equal((await read("a.xlsx", zip([["xl/workbook.xml", "<x/>"], ["xl/sharedStrings.xml", `<sst>${shared.map((s) => `<si>${s.startsWith("<") ? s : `<t>${s}</t>`}</si>`).join("")}</sst>`], ["xl/worksheets/sheet1.xml", sheet]]))).text, "You: I'm fine\nAda: are you?");
});

test("Instagram, Telegram and Discord exports", async () => {
  const meta = (t) => Buffer.from(t).toString("latin1"), ig = (title, messages) => JSON.stringify({ title, messages });
  const thread = ig("Jos", [{ sender_name: "Tunde", timestamp_ms: 3, content: meta("Reacted 😂 to your message ") }, { sender_name: "Tunde", timestamp_ms: 2, content: meta("I’m sorry 😔") }, { sender_name: meta("José"), timestamp_ms: 1, content: "you hurt me" }]);
  assert.equal((await read("message_1.json", thread)).text, "José: you hurt me\nTunde: I’m sorry 😔");
  assert.equal((await read("message_1.html", '<div class="pam _a6-g"><div class="_2pim _a6-h">Tunde</div><div class="_3-95 _a6-p"><div>later</div><ul><li>😂 Ada</li></ul></div><div class="_a6-o">Mar 14</div></div><div class="pam _a6-g"><div class="_2pim _a6-h">Ada</div><div class="_3-95 _a6-p"><div>first</div></div></div>')).text, "Ada: first\nTunde: later");
  assert.equal((await read("result.json", JSON.stringify({ name: "Ada", messages: [{ type: "service", from: "x", text: "joined" }, { type: "message", from: "Ada", text: ["see ", { type: "link", text: "this" }] }, { type: "message", from: "Tunde", text: "ok" }] }))).text, "Ada: see this\nTunde: ok");
  const m = (extra, inner) => `<div class="message default clearfix${extra}"><div class="body"><div class="date details">21:07</div>${inner}</div></div>`;
  assert.equal((await read("messages.html", m("", '<div class="from_name">Ada</div><div class="text">I miss<br>you</div>') + m(" joined", '<div class="text">reply?</div>') + m("", '<div class="from_name">Tunde</div><div class="forwarded body"><div class="from_name">News</div><div class="text">not his words</div></div>'))).text, "Ada: I miss you\nAda: reply?");
  assert.equal((await read("d.json", JSON.stringify({ messages: [{ author: { name: "ada_1", nickname: "Ada" }, content: "hey" }, { author: { name: "tunde" }, content: "yo" }] }))).text, "Ada: hey\ntunde: yo");
});

test("zips: a chat export, screenshots, a choice of chats, and split chats put in order", async () => {
  const export_ = await read("x.zip", zip([["__MACOSX/._chat.txt", "junk"], ["_chat.txt", IPHONE], ["0001-PHOTO.jpg", "x"], ["contract.txt", "sent in the chat"]]));
  assert.equal(export_.text, IPHONE_READ); assert.equal(export_.left, 1);
  assert.deepEqual((await read("s.zip", zip([["b/10.png", "x"], ["b/2.png", "x"]]))).images.map((i) => i.name), ["2.png", "10.png"]);
  const one = (who, at, content) => JSON.stringify({ messages: [{ sender_name: who, timestamp_ms: at, content }] });
  const { choices } = await read("ig.zip", zip([["inbox/ada_123456789/message_1.json", one("Ada", 9, "later")], ["inbox/ada_123456789/message_2.json", one("Tunde", 1, "earlier")], ["inbox/bola_987654321/message_1.json", one("Bola", 1, "hi")], ["followers.json", "{}"]]));
  assert.deepEqual(choices.map((c) => c.name), ["ada", "bola"]); assert.equal((await choices[0].open()).text, "Tunde: earlier\nAda: later");
  assert.equal((await read("n.zip", zip([["in.zip", zip([["a.txt", CHAT]])]]))).text, CHAT);
});

test("files that cannot be read say why, in plain words", async () => {
  const says = (name, content, words) => assert.rejects(read(name, content), (e) => e.friendly === true && words.test(e.message));
  await says("a.txt", "", /empty/); await says("a.doc", Buffer.from("d0cf11e0a1b11ae1" + "00".repeat(600), "hex"), /Save it as \.docx/); await says("a.bin", Buffer.from(Array.from({ length: 900 }, (_, i) => i * 7 % 29)), /can't be opened/);
  await says("a.docx", zip([["word/document.xml", word(p("Ada: hi"))]]).subarray(0, 60), /damaged/); await says("a.zip", "not a zip", /damaged/); await says("a.json", '{"messages": [', /damaged/); await says("a.json", '{"a": 1}', /No messages/);
  await says("a.zip", zip([["a.txt", CHAT]], { flags: 1 }), /password/); await says("a.zip", zip([["a.exe", "MZ"]]), /Nothing readable/);
  await says("a.zip", zip([["a.txt", Buffer.alloc(90 * 1024 * 1024, 97)]], { lie: 10 }), /too large/);
});

test("PDF text is put back into lines, without page numbers", async () => {
  const at = (str, x, y, width = str.length * 5) => ({ str, transform: [10, 0, 0, 10, x, y], width }), page = (n, ...rows) => [at("Exported chat", 50, 800), ...rows, at("Page " + n, 280, 20)];
  const tools = { pdf: async () => ({ pages: [page(1, at("Ada:", 50, 700, 20), at("I miss", 73, 700, 30), at("you", 106, 700)), page(2, at("Tunde: ok", 50, 700)), page(3, at("Ada: fi", 50, 640, 35), at("ne.", 85, 640))] }) };
  assert.equal((await read("a.pdf", "%PDF-1.7", tools)).text, "Ada: I miss you\nTunde: ok\nAda: fine.");
});

test("a long chat keeps its latest whole messages", async () => {
  const long = Array.from({ length: 5000 }, (_, i) => `${i % 2 ? "Ada" : "Tunde"}: message ${i}`).join("\n"), { text, kept, all } = D.latest(long, 20000);
  assert.ok(text.length <= 20000 && text.length > 19900); assert.match(text, /^(?:Ada|Tunde): message \d+\n/); assert.ok(text.endsWith("Ada: message 4999")); assert.equal(all, 5000); assert.equal(kept, text.split("\n").length);
  assert.equal(D.latest("Ada: hi", 20000).text, "Ada: hi");
});

test("the document reader has no way to send a file anywhere", () => {
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, "../documents.js"), "utf8"), /fetch\(|XMLHttpRequest|sendBeacon|WebSocket|import\(|innerHTML/);
});

test("pasted chat text is cleaned the same way as an upload, so senders are found", () => {
  const pasted = "[21:07, 14/03/2026] Ada: hi\n[21:08, 14/03/2026] Tunde: hey there";
  const got = D.parts.exported(pasted);
  assert.equal(got.chat, true); assert.equal(got.text, "Ada: hi\nTunde: hey there");
  assert.deepEqual(E.parse(got.text).names, ["Ada", "Tunde"]);
  assert.equal(D.parts.exported("just a normal sentence I pasted"), null);
});

test("pasted chats with time-only, dash or time-first stamps still show both senders", () => {
  for (const s of ["[21:07] Ada: hi\n[21:08] Tunde: hey", "21:07 - Ada: hi\n21:08 - Tunde: hey", "[21:07, 14/03/2026] Ada: hi\n[21:08, 14/03/2026] Tunde: hey", "[9:08:10 PM] Ada: hi\n[9:09 PM] Tunde: hey"]) {
    assert.deepEqual(E.parse(s).names, ["Ada", "Tunde"], s);
  }
  assert.deepEqual(E.parse("I'll be there at 3:15 I promise").messages.map((m) => m.text), ["I'll be there at 3:15 I promise"]);
});

test("pasted chats with each name on its own line above the time", () => {
  const s = "Ada\n21:07\nI miss you\nand more\nTunde\n9:08 PM\nI am hurt\nAda\n21:09\nok";
  const { messages, names } = E.parse(s);
  assert.deepEqual(names, ["Ada", "Tunde"]);
  assert.deepEqual(messages.map((m) => [m.speaker, m.text]), [["Ada", "I miss you\nand more"], ["Tunde", "I am hurt"], ["Ada", "ok"]]);
  assert.deepEqual(E.parse("Please call\n10:30\nthanks").names, []);
});
