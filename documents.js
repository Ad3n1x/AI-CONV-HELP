/* Cuewise: turns a file into chat text, in the browser. Nothing here can send anything.
   Reads TXT, MD, CSV, HTML, JSON, RTF, DOCX, ODT, XLSX and ZIP itself. PDF pages come from PDF.js, which app.js loads. */
((root, factory) => { if (typeof module === "object" && module.exports) module.exports = factory(); else root.CuewiseDocs = factory(); })(typeof self === "object" ? self : this, () => {
  "use strict";
  const MB = 1024 * 1024, TAIL = 1.5 * MB, UNZIPPED = 80 * MB;
  const fail = (message) => Object.assign(new Error(message), { friendly: true });
  const PICTURE = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
  const ext = (name) => (/\.([a-z0-9]{1,8})$/i.exec(name) || ["", ""])[1].toLowerCase();
  const base = (name) => name.split("/").pop();
  const inOrder = (a, b) => a.localeCompare(b, undefined, { numeric: true });

  /* ---------- Text ---------- */
  // A long export can be many megabytes, and only its end will be used.
  /* Windows letters. Some versions of Node leave the curly quotes and dashes (0x80 to 0x9f) undecoded, so they are put in here. */
  const CURLY = "\u20ac\x81\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\x8d\u017d\x8f\x90\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\x9d\u017e\u0178";
  const western = (bytes) => new TextDecoder("windows-1252").decode(bytes).replace(/[\x80-\x9f]/g, (c) => CURLY[c.charCodeAt(0) - 128]);
  function decode(bytes, tail = false) {
    const cut = tail && bytes.length > TAIL, at = (n) => bytes[n];
    const wide = at(0) === 0xff && at(1) === 0xfe ? "utf-16le" : at(0) === 0xfe && at(1) === 0xff ? "utf-16be" : null;
    let zeros = 0; const look = Math.min(bytes.length, 400); for (let i = 1; i < look; i += 2) if (!bytes[i]) zeros++;
    const kind = wide || (look > 8 && zeros > look * 0.35 ? "utf-16le" : null);
    if (cut) { let from = bytes.length - TAIL; if (kind) from -= from % 2; else while (from < bytes.length && bytes[from - 1] !== 10) from++; bytes = bytes.subarray(from); }
    let text;
    if (kind) { text = new TextDecoder(kind).decode(bytes); if (cut) text = text.slice(text.indexOf("\n") + 1); }
    else try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { text = western(bytes); }
    return text.replace(/^\ufeff/, "").replace(/\r\n?|[\u2028\u2029\u0085]/g, "\n");
  }
  const garbage = (text) => { const some = text.slice(0, 20000); return (some.match(/[\u0000-\u0008\u000e-\u001f\ufffd]/g) || []).length > Math.max(2, some.length * 0.01); };
  const INVISIBLE = /[\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;
  const flat = (text) => text.replace(INVISIBLE, "").replace(/\s+/g, " ").trim();
  const plain = (text) => text.replace(INVISIBLE, "").replace(/[\u0000-\u0008\u000b\u000e-\u001f\ue000-\uf8ff]/g, "").replace(/\f/g, "\n").split("\n").map((l) => l.replace(/[\t\u00a0\u202f ]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();

  /* ---------- Messages: "Name: words", one per line ---------- */
  // emotion-engine.js accepts names of up to four words, made of letters, digits and a few signs.
  const NOT_NAMES = /^(?:note|ps|p\.s|edit|update|re|fwd|subject|date|time|warning|tip|example|question|answer|https?|link|reminder|plan|address|location|price|total)$/i;
  function namer() {
    const known = new Map(), taken = new Set();
    return (raw) => {
      const key = flat(String(raw)); if (known.has(key)) return known.get(key);
      let name = key.normalize("NFC").replace(/(?!\ufe0f)\p{M}/gu, "").replace(/[^\p{L}\p{N} ._'()+\-\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\u200d\ufe0f]/gu, " ").replace(/^[^\p{L}\p{N}+\p{Extended_Pictographic}]+/u, "").replace(/\s+/g, " ").trim();
      name = [...name.split(" ").slice(0, 4).join(" ")].slice(0, 24).join("").trim();
      if (!/[\p{L}+]/u.test(name.slice(0, 12)) || NOT_NAMES.test(name)) name = ("Person " + name).trim().slice(0, 24);
      else if (/^\d/.test(name)) name = "Person " + name;
      let own = name, n = 2; while (taken.has(own.toLowerCase())) own = name + " " + n++;
      taken.add(own.toLowerCase()); known.set(key, own); return own;
    };
  }
  function chat(messages) {
    const name = namer(), out = [];
    for (const m of messages) { const text = flat(m.text || ""); if (text) out.push(name(m.who || "Them") + ": " + text); }
    return { text: out.join("\n"), chat: true };
  }

  /* A WhatsApp export: date, time, name, words. The date order, brackets and dash depend on the phone. */
  const STAMP = /^[\u200e\u200f\u202a-\u202e\ufeff]*\[?\d{1,4}[/.\-]\s?\d{1,2}[/.\-]\s?\d{1,4}\.?,?\s+(?:[^\s\d:]{1,8}\s?)?\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?:\s?[^\s\d\]:\-\u2013]{1,8}(?:\s?m\.?)?)?(?:\]\s*|\s+[-\u2013]\s+)/;
  const COPIED = /^[\u200e\u200f]*\[\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?:\s?[^\s\d,]{1,8})?,\s+\d{1,4}[/.\-]\d{1,2}[/.\-]\d{1,4}\]\s*/; // copied from WhatsApp Web
  const stampOf = (line) => STAMP.exec(line) || COPIED.exec(line);
  const FILE = "[^\\s<>:/]+(?: [^\\s<>:/]+)*\\.[a-z0-9]{2,5}", TAG = new RegExp("<[^<>:\\n]{2,30}:\\s*" + FILE + ">", "gi"), LOOSE = new RegExp("^" + FILE + " \\([^()\\n]{4,40}\\)\\s*", "i");
  const EVENT = /^(?:<[^<>]{3,60}>|null|(?:image|video|audio|sticker|gif|document|photo|contact card|voice message|video note|live location) omitted|(?:this message was deleted|you deleted this message|this message was deleted by admin .*)\.?|waiting for this message.*|(?:missed )?(?:group )?(?:voice|video) call.*|messages and calls are end-to-end encrypted.*|(?:live )?location(?: shared)?: https?:\S+|poll:|your security code with .*)$/i;
  function exported(text) {
    const lines = text.split("\n"), stamped = lines.filter((l) => stampOf(l)).length;
    if (stamped < 2 && !(stamped && lines.filter((l) => l.trim()).length < 3)) return null;
    if (!lines.slice(0, 40).some((l) => stampOf(l)) && stamped < lines.length * 0.2) return null;
    const messages = []; let last = null;
    for (const line of lines) {
      const head = stampOf(line);
      if (!head) { if (last) last.text += "\n" + line; continue; }
      const rest = line.slice(head[0].length), m = /^([^:\n]{1,70}?):(?:\s([\s\S]*))?$/.exec(rest);
      // No name in front, or a sentence before the colon: WhatsApp's own notice.
      if (!m || /["\u201c\u201d]|\b(?:created|added|removed|changed|joined|left)\b/i.test(m[1]) && !/^~/.test(flat(m[1]))) { last = null; continue; }
      last = { who: flat(m[1]).replace(/^~\s*/, ""), text: m[2] || "" }; messages.push(last);
    }
    for (const m of messages) {
      const body = m.text.replace(/\s*\u200e?<[^<>\n]*edited>\s*$/i, ""), own = body.replace(TAG, "").replace(LOOSE, "");
      // On iPhone an invisible mark opens every line WhatsApp wrote itself.
      m.text = (/^\u200e/.test(body) && own === body) || EVENT.test(flat(own)) ? "" : own;
    }
    return messages.some((m) => flat(m.text)) ? chat(messages) : null;
  }
  const words = (text) => exported(text) || { text: plain(text), chat: false };

  /* ---------- Tables: CSV and spreadsheets ---------- */
  function csv(text) {
    const first = text.split("\n").slice(0, 5).join("\n"), count = (c) => first.split(c).length, mark = [",", ";", "\t"].sort((a, b) => count(b) - count(a))[0];
    const rows = []; let row = [], cell = "", quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += c; i++; } else quoted = false; }
      else if (c === '"' && !cell.trim()) { quoted = true; cell = ""; }
      else if (c === mark || c === "\n") { row.push(cell); cell = ""; if (c === "\n") { rows.push(row); row = []; } }
      else cell += c;
    }
    row.push(cell); rows.push(row); return rows;
  }
  const WHO = [/^(?:sender|author|from|user|speaker|participant|contact)[ _-]?name$/i, /^(?:sender|author|speaker|from|username|user|name|who|participant|contact)$/i], SAID = [/^(?:message|text|body|content|msg|message[ _-]?(?:text|body|content)|chat)$/i], WAY = /^(?:type|direction|message[ _-]?type)$/i;
  function table(rows, glue = " ") {
    rows = rows.map((r) => r.map((c) => flat(c || ""))).filter((r) => r.some(Boolean)); if (!rows.length) return { text: "", chat: false };
    const col = (tests, head) => { for (const t of tests) { const i = head.findIndex((c) => t.test(c)); if (i >= 0) return i; } return -1; };
    for (const [n, head] of rows.slice(0, 5).entries()) {
      const who = col(WHO, head), said = col(SAID, head); if (said < 0 || who < 0 || who === said) continue;
      const way = head.findIndex((c) => WAY.test(c));
      return chat(rows.slice(n + 1).map((r) => ({ who: r[who] || (way >= 0 && /^(?:outgoing|sent)$/i.test(r[way] || "") ? "You" : "Them"), text: r[said] })));
    }
    // No headings: leave out columns of dates and numbers. Two that remain, the first with a few short repeated values, are name and words.
    const width = Math.max(...rows.map((r) => r.length)), cells = (i) => rows.map((r) => r[i] || "").filter(Boolean), number = (c) => /^[\d\s/.:,\-+TZ]*(?:[ap]\.?m\.?)?$/i.test(c);
    const keep = Array.from({ length: width }, (_, i) => i).filter((i) => cells(i).length && cells(i).filter(number).length < cells(i).length * 0.8);
    if (keep.length === 2 && rows.length > 1) { const names = cells(keep[0]), few = new Set(names).size; if (names.length > rows.length * 0.8 && names.every((c) => c.length < 40) && (few <= Math.max(2, names.length / 2))) return chat(rows.map((r) => ({ who: r[keep[0]], text: r[keep[1]] }))); }
    return { text: plain(rows.map((r) => r.filter(Boolean).join(glue)).join("\n")), chat: false };
  }

  /* ---------- XML and HTML ---------- */
  const ENTITY = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "\u2019", lsquo: "\u2018", rdquo: "\u201d", ldquo: "\u201c", hellip: "\u2026", mdash: "\u2014", ndash: "\u2013", copy: "\u00a9", reg: "\u00ae", trade: "\u2122", eacute: "\u00e9", egrave: "\u00e8", pound: "\u00a3", euro: "\u20ac", laquo: "\u00ab", raquo: "\u00bb", middot: "\u00b7", bull: "\u2022", shy: "" };
  const entities = (t) => t.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|([a-z]+\d?));/gi, (all, hex, dec, name) => { if (name) return ENTITY[name] ?? ENTITY[name.toLowerCase()] ?? all; const n = parseInt(hex || dec, hex ? 16 : 10); return n > 0 && n < 0x110000 && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : ""; });
  function walk(source, { open, close, text }) {
    const parts = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[([\s\S]*?)(?:\]\]>|$)|<[?!][^>]*>|<(\/?)([a-zA-Z][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+|<)/g;
    for (let m; (m = parts.exec(source));) {
      if (m[1] !== undefined) text(m[1]);
      else if (m[3]) { const own = /\/\s*$/.test(m[4]); if (m[2]) close(m[3]); else { open(m[3], m[4], own); if (own) close(m[3]); } }
      else if (m[5]) text(entities(m[5]));
    }
  }
  const attr = (attrs, name) => { const m = new RegExp("(?:^|\\s)" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')", "i").exec(attrs); return m ? entities(m[1] ?? m[2]) : ""; };

  /* Paragraphs and tables of a Word (.docx) or OpenDocument (.odt) file. */
  function pages(source, tags) {
    const out = []; let line = "", skip = 0, inside = 0, rows = null, cells = null, deep = 0, chatty = false;
    const end = () => { if (cells) { if (line.trim()) cells[cells.length - 1] += (cells[cells.length - 1] ? "\n" : "") + line; } else out.push(line); line = ""; };
    walk(source, {
      open(tag, attrs, own) {
        if (tags.skip.includes(tag)) { skip++; return; } if (skip) return;
        if (tag === tags.words) inside++;
        else if (tag === tags.table) { if (!deep++) rows = []; } else if (tag === tags.row && deep === 1) cells = []; else if (tag === tags.cell && deep === 1 && cells) cells.push("");
        else if (tags.tab.includes(tag)) line += " "; else if (tags.br.includes(tag)) { if (!own || tag !== "w:br" || !/type="page"/.test(attrs)) line += "\n"; }
        else if (tag === "text:s") line += " ".repeat(Math.min(20, +attr(attrs, "text:c") || 1));
      },
      close(tag) {
        if (tags.skip.includes(tag)) { skip--; return; } if (skip) return;
        if (tag === tags.words) inside--;
        else if (tags.para.includes(tag)) end();
        else if (tag === tags.row && deep === 1) { if (cells) rows.push(cells); cells = null; }
        else if (tag === tags.table && !--deep) { const t = table(rows, "\n"); chatty = chatty || t.chat; out.push(t.text); rows = null; }
      },
      text(t) { if (!skip && (!tags.words || inside)) line += t.replace(/[\r\n]+/g, " "); }
    });
    if (line.trim()) end();
    const text = out.join("\n"); return chatty ? { text: plain(text), chat: true } : words(text);
  }
  // Only w:t holds text that is still in the document: deleted text and field codes have tags of their own.
  const docx = (source) => pages(source, { words: "w:t", para: ["w:p"], table: "w:tbl", row: "w:tr", cell: "w:tc", tab: ["w:tab"], br: ["w:br", "w:cr"], skip: ["mc:Fallback", "w:del", "w:moveFrom", "w:pPr"] });
  const odt = (source) => pages(source.replace(/^[\s\S]*?<office:body[^>]*>/, ""), { para: ["text:p", "text:h"], table: "table:table", row: "table:table-row", cell: "table:table-cell", tab: ["text:tab"], br: ["text:line-break"], skip: ["office:annotation", "text:tracked-changes", "text:note", "svg:title", "svg:desc"] });

  function html(source) {
    source = source.replace(/<(script|style|head|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, " ");
    const telegram = /class="[^"]*\bfrom_name\b/.test(source), meta = !telegram && /class="[^"]*\b(?:_a6-p|_2let)\b/.test(source);
    if (telegram || meta) {
      const VOID = /^(?:br|img|hr|input|meta|link|wbr|source|col|area)$/i, stack = [], messages = []; let now = null, last = "";
      walk(source, {
        open(tag, attrs, own) {
          const is = (c) => new RegExp("(?:^|\\s)(?:" + c + ")(?:\\s|$)").test(attr(attrs, "class")), up = stack.length ? stack[stack.length - 1].role : "";
          if (/^br$/i.test(tag) && now && up === "text") now.text += "\n"; if (own || VOID.test(tag)) { if (own && !VOID.test(tag)) stack.push({ tag, role: up }); return; }
          let role = up;
          if (up === "skip") role = up;
          else if (telegram ? is("message") : is("_a6-g|pam")) { now = { who: "", text: "" }; messages.push(now); role = telegram && is("service") ? "skip" : ""; }
          else if (telegram ? is("forwarded") || is("reply_to") || is("media_wrap") || is("reactions") : /^ul$/i.test(tag) || is("_a6-o|_2lem")) role = "skip";
          else if (telegram ? is("from_name") : is("_a6-h|_2pim") || /^h2$/i.test(tag)) role = "who";
          else if (telegram ? is("text") : is("_a6-p|_2let")) role = "text";
          if (now && role === "text" && /^(?:div|p)$/i.test(tag)) now.text += "\n";
          stack.push({ tag, role });
        },
        close(tag) { for (let i = stack.length - 1; i >= 0; i--) if (stack[i].tag.toLowerCase() === tag.toLowerCase()) { stack.length = i; break; } },
        text(t) { const role = stack.length ? stack[stack.length - 1].role : ""; if (now && (role === "who" || role === "text")) now[role] += t; }
      });
      if (meta) messages.reverse(); // newest first in the file
      for (const m of messages) { if (telegram) { if (flat(m.who)) last = m.who; else m.who = last; } if (meta && FURNITURE.test(flat(m.text))) m.text = ""; }
      const found = chat(messages); if (found.text) return found;
    }
    let out = ""; const BLOCK = /^(?:p|div|br|li|tr|h[1-6]|section|article|header|footer|blockquote|pre|ul|ol|table|dt|dd|hr)$/i;
    walk(source, { open: (t) => { if (BLOCK.test(t)) out += "\n"; else if (/^t[dh]$/i.test(t)) out += " "; }, close: (t) => { if (BLOCK.test(t) && !/^br$/i.test(t)) out += "\n"; }, text: (t) => { out += t.replace(/\s+/g, " "); } });
    return words(out.replace(/[ \t]*\n[ \t\n]*/g, "\n"));
  }

  /* ---------- JSON exports: Instagram and Messenger, Telegram, Discord, and plain lists of messages ---------- */
  const FURNITURE = /^(?:Reacted .{1,12} to (?:your|a) message ?|Liked a (?:message|photo|video)|(?:You|[^:]{1,40}) sent (?:an attachment|a (?:photo|video|voice message|link|live location))\.?|.{1,40} unsent a message|(?:Audio|Video) call ended|You (?:missed|started) .{0,20}call.*)$/i;
  // Meta writes each byte of a letter as a letter of its own.
  function mend(t) { if (!/[\u00c2-\u00f4][\u0080-\u00bf]/.test(t) || /[^\u0000-\u00ff]/.test(t)) return t; try { return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(t, (c) => c.charCodeAt(0))); } catch { return t; } }
  const textIn = (v) => typeof v === "string" ? v : Array.isArray(v) ? v.map((p) => typeof p === "string" ? p : p && typeof p.text === "string" ? p.text : "").join("") : "";
  const nameIn = (v) => typeof v === "string" ? v : v && typeof v === "object" ? nameIn(v.nickname || v.name || v.global_name || v.display_name || v.username || v.first_name || "") : "";
  function thread(list) {
    if (!Array.isArray(list)) return null;
    const messages = [], stamps = [];
    for (const m of list) {
      if (!m || typeof m !== "object" || m.type === "service" || m.is_unsent) continue;
      const text = mend(["content", "text", "message", "body"].map((k) => textIn(m[k])).find(Boolean) || ""), who = mend(["sender_name", "senderName", "from", "sender", "author", "speaker", "name", "user", "username", "role"].map((k) => nameIn(m[k])).find(Boolean) || "");
      if (!who && !text) continue;
      messages.push({ who, text: m.forwarded_from || ("sender_name" in m && FURNITURE.test(flat(text))) ? "" : text, at: m.timestamp_ms }); stamps.push(typeof m.timestamp_ms === "number");
    }
    if (!messages.some((m) => m.text) || !messages.some((m) => m.who)) return null;
    if (stamps.every(Boolean)) messages.reverse().sort((a, b) => a.at - b.at); // newest first in the file
    return messages;
  }
  function json(text) {
    let data; try { data = JSON.parse(text); } catch { throw fail("This JSON file is damaged or incomplete."); }
    const many = [data && data.chats && data.chats.list, data && data.conversations, Array.isArray(data) && data.every((c) => c && Array.isArray(c.messages)) ? data : null].find((l) => Array.isArray(l) && l.length);
    if (many) return { threads: many.map((c, i) => ({ name: mend(nameIn(c.name || c.title || c.with || "")) || "Chat " + (i + 1), messages: thread(c.messages) })).filter((c) => c.messages) };
    const messages = thread(Array.isArray(data) ? data : data && data.messages); if (!messages) throw fail("No messages found in this JSON file. It works with exports from Instagram, Messenger, Telegram and Discord.");
    return { threads: [{ name: mend(nameIn(data.title || data.name || "")), messages }] };
  }

  /* ---------- RTF ---------- */
  function rtf(source) {
    const hidden = new Set(["fonttbl", "colortbl", "stylesheet", "info", "pict", "object", "header", "footer", "headerl", "headerr", "headerf", "footerl", "footerr", "footerf", "listtable", "listoverridetable", "rsidtbl", "generator", "themedata", "datastore", "xmlnstbl", "fldinst", "footnote", "annotation", "latentstyles", "filetbl", "revtbl"]);
    const signs = { par: "\n", line: "\n", sect: "\n", page: "\n", row: "\n", cell: " ", tab: " ", emdash: "\u2014", endash: "\u2013", lquote: "\u2018", rquote: "\u2019", ldblquote: "\u201c", rdblquote: "\u201d", bullet: "\u2022", emspace: " ", enspace: " " };
    let out = "", state = { off: false, uc: 1 }, left = 0, page = "windows-1252", bytes = []; const stack = [], parts = /\\'([\da-f]{2})|\\([a-z]+)(-?\d+)? ?|\\([^a-z])|([{}])|([\r\n]+)|([^\\{}\r\n]+)/gi;
    const flush = () => { if (!bytes.length) return; let d; try { d = new TextDecoder(page); } catch { d = null; } const b = Uint8Array.from(bytes); out += !d || d.encoding === "windows-1252" ? western(b) : d.decode(b); bytes = []; };
    const add = (t) => { flush(); if (!state.off) out += t; };
    for (let m; (m = parts.exec(source));) {
      if (m[5] === "{") { flush(); stack.push({ ...state }); left = 0; } else if (m[5] === "}") { flush(); state = stack.pop() || { off: false, uc: 1 }; left = 0; }
      else if (m[1]) { if (left) left--; else if (!state.off) bytes.push(parseInt(m[1], 16)); }
      else if (m[2]) {
        const word = m[2], n = m[3] === undefined ? null : +m[3];
        if (hidden.has(word)) state.off = true; else if (word === "ansicpg") page = "windows-" + n; else if (word === "uc") state.uc = n || 0; else if (word === "bin" && n > 0) parts.lastIndex += n;
        else if (word === "u" && n !== null) { add(String.fromCharCode(n & 0xffff)); left = state.uc; } else if (signs[word] !== undefined && Object.hasOwn(signs, word)) add(signs[word]);
      }
      else if (m[4]) { if (m[4] === "*") state.off = true; else if (m[4] === "~") add(" "); else if (m[4] === "_") add("-"); else if ("\\{}".includes(m[4])) add(m[4]); else if (m[4] === "\n" || m[4] === "\r") add("\n"); }
      else if (m[7]) { let t = m[7]; if (left) { const cut = Math.min(left, t.length); t = t.slice(cut); left -= cut; } if (t) add(t); }
    }
    flush(); return words(out.replace(/\n{2,}/g, "\n"));
  }

  /* ---------- ZIP: the list at its end, then only the parts that are needed ---------- */
  const u16 = (b, i) => b[i] | b[i + 1] << 8, u32 = (b, i) => (u16(b, i) | u16(b, i + 2) << 16) >>> 0, u64 = (b, i) => u32(b, i) + u32(b, i + 4) * 4294967296;
  const BROKEN = "This file is damaged or incomplete. Save or download it again.";
  async function unzip(file) {
    const size = file.size, end = await file.bytes(Math.max(0, size - 65557), size); let at = end.length - 22;
    while (at >= 0 && u32(end, at) !== 0x06054b50) at--; if (at < 0) throw fail(BROKEN);
    let count = u16(end, at + 10), length = u32(end, at + 12), from = u32(end, at + 16);
    if (at >= 20 && u32(end, at - 20) === 0x07064b50) { const start = u64(end, at - 12), big = await file.bytes(start, start + 56); if (u32(big, 0) === 0x06064b50) { count = u64(big, 32); length = u64(big, 40); from = u64(big, 48); } }
    if (from + length > size || length > 40 * MB) throw fail(BROKEN);
    const list = await file.bytes(from, from + length), entries = []; let budget = UNZIPPED * 2;
    for (let i = 0, n = 0; n < count && i + 46 <= list.length && u32(list, i) === 0x02014b50; n++) {
      const flags = u16(list, i + 8), method = u16(list, i + 10), nameLength = u16(list, i + 28), extra = u16(list, i + 30), note = u16(list, i + 32), raw = list.subarray(i + 46, i + 46 + nameLength);
      let packed = u32(list, i + 20), full = u32(list, i + 24), where = u32(list, i + 42), name; try { name = new TextDecoder("utf-8", { fatal: true }).decode(raw); } catch { name = western(raw); }
      for (let j = i + 46 + nameLength, stop = j + extra; j + 4 <= stop; j += 4 + u16(list, j + 2)) if (u16(list, j) === 1) { let k = j + 4; if (full === 0xffffffff) { full = u64(list, k); k += 8; } if (packed === 0xffffffff) { packed = u64(list, k); k += 8; } if (where === 0xffffffff) where = u64(list, k); }
      i += 46 + nameLength + extra + note; name = name.replace(/\\/g, "/");
      if (!name.endsWith("/")) entries.push({ name, size: full, locked: !!(flags & 1), async bytes(limit = UNZIPPED) {
        if (flags & 1) throw fail("This file is locked with a password. Unlock it first, or paste the text.");
        const head = await file.bytes(where, where + 30); if (u32(head, 0) !== 0x04034b50) throw fail(BROKEN);
        const start = where + 30 + u16(head, 26) + u16(head, 28);
        if (method === 0) { if (packed > limit) throw fail("This file is too large to open here."); return file.bytes(start, start + packed); }
        if (method !== 8) throw fail("This zip uses a rare kind of compression. Zip the files again, or add them one by one.");
        if (typeof DecompressionStream === "undefined") throw fail("This browser is too old to open this file. Update it, or paste the text.");
        const flow = new Blob([await file.bytes(start, start + packed)]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader(), parts = []; let total = 0;
        // The stated size cannot be trusted: a tiny file can unpack to gigabytes.
        try { for (;;) { const { done, value } = await flow.read(); if (done) break; total += value.length; budget -= value.length; if (total > limit || budget < 0) { flow.cancel().catch(() => {}); throw fail("This file is too large to open here."); } parts.push(value); } }
        catch (e) { throw e.friendly ? e : fail(BROKEN); }
        const all = new Uint8Array(total); let to = 0; for (const p of parts) { all.set(p, to); to += p.length; } return all;
      } });
    }
    if (!entries.length) throw fail("This zip is empty."); return entries;
  }
  async function xlsx(entries) {
    const get = async (name) => { const e = entries.find((x) => x.name === name); return e ? decode(await e.bytes()) : ""; }, shared = [];
    let item = null, quiet = 0; walk(await get("xl/sharedStrings.xml"), { open: (t) => { if (t === "si") item = ""; else if (t === "rPh") quiet++; }, close: (t) => { if (t === "si") { shared.push(item); item = null; } else if (t === "rPh") quiet--; }, text: (t) => { if (item !== null && !quiet) item += t; } });
    for (const sheet of entries.filter((e) => /^xl\/worksheets\/[^/]+\.xml$/.test(e.name)).sort((a, b) => inOrder(a.name, b.name))) {
      const rows = []; let row = null, at = 0, kind = "", value = null;
      walk(decode(await sheet.bytes()), {
        open: (t, a) => { if (t === "row") row = []; else if (t === "c") { const ref = /^[A-Z]+/.exec(attr(a, "r")); at = ref ? [...ref[0]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : row ? row.length : 0; kind = attr(a, "t"); } else if (t === "v" || t === "t") value = ""; },
        close: (t) => { if (t === "row") { rows.push(Array.from(row, (c) => c || "")); row = null; } else if ((t === "v" || t === "t") && row && value !== null) { if (at < 200) row[at] = (t === "t" && row[at] || "") + (kind === "s" ? shared[+value] || "" : value); value = null; } },
        text: (t) => { if (value !== null) value += t; }
      });
      const found = table(rows); if (found.text) return found;
    }
    return { text: "", chat: false };
  }

  /* ---------- PDF: PDF.js gives pieces of text with their places ---------- */
  function lines(items) {
    const rows = [];
    for (const i of items) {
      if (!i.str || !i.str.trim()) { if (rows.length && i.str) rows[rows.length - 1].space = true; continue; }
      const x = i.transform[4], y = i.transform[5], h = Math.abs(i.transform[3]) || Math.abs(i.transform[0]) || i.height || 10, last = rows[rows.length - 1];
      if (last && Math.abs(last.y - y) < Math.max(h, last.h) * 0.5 && x > last.x1 - h) { last.text += (last.space || x - last.x1 > h * 0.18) && !/\s$/.test(last.text) ? " " + i.str : i.str; last.x1 = x + (i.width || 0); last.space = false; }
      else rows.push({ x0: x, y, h, x1: x + (i.width || 0), text: i.str });
    }
    return rows;
  }
  function pdfPages(all) {
    const page = all.map(lines), counted = new Map(), key = (r) => r.text.replace(/\d+/g, "#").trim() + "@" + Math.round(r.y / 4);
    const edge = (rows, r) => { const above = rows.filter((o) => o.y > r.y + 2).length, below = rows.filter((o) => o.y < r.y - 2).length; return above < 2 || below < 2; };
    // The same line at the top or bottom of most pages is a header, a footer or a page number.
    if (page.length > 2) for (const rows of page) for (const k of new Set(rows.filter((r) => edge(rows, r)).map(key))) counted.set(k, (counted.get(k) || 0) + 1);
    return words(page.map((rows) => rows.filter((r) => !((counted.get(key(r)) || 0) > page.length * 0.6 && edge(rows, r))).map((r) => r.text).join("\n")).join("\n"));
  }

  /* ---------- One file ---------- */
  const starts = (b, ...v) => v.every((n, i) => b[i] === n);
  const JUNK = /(?:^|\/)(?:__MACOSX|\.[^/]*|Thumbs\.db|desktop\.ini)(?:\/|$)/i, DOCS = /\.(?:txt|text|md|log|csv|tsv|html?|rtf|json|docx|odt|xlsx|pdf|zip)$/i;
  const name = (messages) => chat(messages);
  const label = (path) => { const folder = /(?:^|\/)([^/]+)\/(?:message_\d+\.(?:json|html)|messages\d*\.html|result\.json)$/i.exec(path); return folder ? folder[1].replace(/_\d{6,}$/, "").replace(/[_-]+/g, " ") : base(path).replace(/^_chat\.txt$/i, "WhatsApp chat"); };

  /* Gives { text, chat, images, left } or { choices }. `tools.pdf(bytes)` gives { pages: [items], scans: [picture] }. */
  async function read(file, tools = {}, depth = 0) {
    if (!file.size) throw fail("This file is empty.");
    const head = await file.bytes(0, Math.min(16, file.size)), kind = ext(file.name), all = (limit = UNZIPPED) => { if (file.size > limit) throw fail("This file is too large to open here."); return file.bytes(0, file.size); };
    if (starts(head, 0x89, 0x50, 0x4e, 0x47) || starts(head, 0xff, 0xd8, 0xff) || (starts(head, 0x52, 0x49, 0x46, 0x46) && head[8] === 0x57)) return { text: "", images: [{ name: file.name, bytes: () => all(12 * MB) }] };
    if (starts(head, 0x25, 0x50, 0x44, 0x46) || kind === "pdf") {
      if (!tools.pdf) throw fail("PDF files cannot be opened here.");
      const { pages: found, scans = [], left = 0 } = await tools.pdf(await all()); return { ...pdfPages(found), images: scans, pagesLeft: left };
    }
    if (starts(head, 0xd0, 0xcf, 0x11, 0xe0)) throw fail(kind === "xls" ? "Old Excel files (.xls) can't be opened. Save it as .xlsx or .csv." : kind === "docx" || kind === "xlsx" ? "This file is locked with a password. Unlock it first, or paste the text." : "Old Word files (.doc) can't be opened. Save it as .docx or PDF.");
    if (starts(head, 0x50, 0x4b)) return archive(file, await unzip(file), tools, depth);
    if (kind === "zip" || kind === "docx" || kind === "odt" || kind === "xlsx") throw fail(BROKEN);
    // JSON has to be whole. Of anything else the end is enough, unless markup would be cut.
    const bytes = await (kind === "json" || kind === "html" || kind === "htm" || kind === "rtf" || file.size <= TAIL ? all() : file.bytes(0, 2).then(async (mark) => { if (mark[0] >= 0xfe) return all(); const from = Math.max(0, file.size - TAIL - 4096); return file.bytes(from, file.size); }));
    if (starts(bytes, 0x7b, 0x5c, 0x72, 0x74, 0x66)) return rtf(western(bytes));
    const text = decode(bytes, !/^(?:json|html?|rtf)$/.test(kind)); if (garbage(text)) throw fail("This kind of file can't be opened. Use TXT, DOCX, PDF, ZIP or a screenshot.");
    if (kind === "json" || (/^\s*[[{]/.test(text) && /[\]}]\s*$/.test(text) && kind !== "txt" && kind !== "md")) return pick(json(text).threads.map((t) => ({ name: t.name || base(file.name), open: async () => name(t.messages) })));
    if (/^html?$/.test(kind) || /^\s*<(?:!doctype html|html)\b/i.test(text)) return html(text);
    if (kind === "csv" || kind === "tsv") return table(csv(text));
    return words(text);
  }
  const pick = async (choices) => { if (!choices.length) throw fail("No messages found in this file."); return choices.length === 1 ? choices[0].open() : { choices }; };

  async function archive(file, entries, tools, depth) {
    const has = (n) => entries.find((e) => e.name === n), inner = (e) => ({ name: e.name, size: Math.max(1, e.size), whole: null, async bytes(a, b) { this.whole = this.whole || await e.bytes(); return this.whole.subarray(a, b); } });
    const picture = (e) => ({ name: base(e.name), bytes: () => e.bytes(12 * MB) }), pictures = (test) => entries.filter((e) => test.test(e.name) && PICTURE[ext(e.name)]).sort((a, b) => inOrder(a.name, b.name)).map(picture);
    const withPictures = (found, images) => found.text.replace(/\s/g, "").length < 15 && images.length ? { text: "", images } : { ...found, left: images.length };
    if (has("word/document.xml")) return withPictures(docx(decode(await has("word/document.xml").bytes())), pictures(/^word\/media\//));
    if (has("xl/workbook.xml")) return xlsx(entries);
    if (has("ppt/presentation.xml")) throw fail("PowerPoint files can't be opened. Save it as a PDF.");
    if (has("content.xml") && has("mimetype")) return withPictures(odt(decode(await has("content.xml").bytes())), pictures(/^Pictures\//));
    if (has("Index/Document.iwa")) throw fail("Pages files can't be opened. Export it as Word or PDF.");
    const real = entries.filter((e) => !JUNK.test(e.name)).sort((a, b) => inOrder(a.name, b.name)), images = real.filter((e) => PICTURE[ext(e.name)]);
    let docs = real.filter((e) => DOCS.test(e.name) && !(depth && /\.zip$/i.test(e.name)));
    // Archives from Instagram, Messenger and Telegram hold many files that are not chats. A WhatsApp export can hold documents that were sent in it.
    const chats = docs.filter((e) => /(?:^|\/)(?:message_\d+\.(?:json|html)|messages\d*\.html|result\.json)$/i.test(e.name)), whatsapp = docs.filter((e) => /(?:^|\/)(?:_chat\.txt|[^/]*whatsapp[^/]*\.txt)$/i.test(e.name));
    docs = chats.length ? chats : whatsapp.length ? whatsapp : docs;
    if (!docs.length) { if (!images.length) throw fail("Nothing readable in this zip. It can hold TXT, DOCX, PDF, HTML, JSON or CSV files, or screenshots."); return { text: "", images: images.map(picture) }; }
    // Long chats are split over several files in one folder.
    const groups = new Map(); for (const e of docs) { const key = chats.length ? e.name.replace(/[^/]*$/, "") + ext(e.name) : e.name; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(e); }
    const joined = async (parts) => {
      if (parts.every((e) => ext(e.name) === "json") && parts.length > 1) { const every = []; for (const e of parts) every.push(...json(decode(await e.bytes())).threads.flatMap((t) => t.messages)); return name(every.every((m) => typeof m.at === "number") ? every.sort((a, b) => a.at - b.at) : every); }
      const texts = []; let chatty = false; if (parts.every((e) => /message_\d+\.html$/i.test(e.name))) parts = [...parts].reverse(); // the first part is the newest
      for (const e of parts) { const r = await read(inner(e), tools, depth + 1); if (r.choices || (r.images && !r.text && parts.length === 1)) return r; if (r.text) texts.push(r.text); chatty = chatty || r.chat; }
      return { text: texts.join("\n"), chat: chatty };
    };
    const found = await pick([...groups.values()].map((parts) => ({ name: label(parts[0].name), open: () => joined(parts) })));
    return found.choices ? found : { ...found, left: (found.left || 0) + images.length };
  }

  /* The end of a long chat, cut between lines. */
  function latest(text, limit) {
    const all = text.split("\n").filter((l) => l.trim()).length; if (text.length <= limit) return { text, kept: all, all };
    let from = text.indexOf("\n", text.length - limit - 1) + 1; if (!from) from = text.length - limit;
    const end = text.slice(from).trim(); return { text: end, kept: end.split("\n").filter((l) => l.trim()).length, all };
  }
  const ACCEPT = ".txt,.md,.log,.csv,.tsv,.html,.htm,.rtf,.json,.docx,.odt,.xlsx,.pdf,.zip,.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp,text/plain,application/pdf,application/zip";
  const of = (file) => ({ name: file.name || "file", size: file.size, bytes: async (a, b) => new Uint8Array(await file.slice(a, b).arrayBuffer()) });
  return { read, of, latest, ACCEPT, PICTURE, ext, parts: { exported, html, json, rtf, docx, odt, csv, table, lines, pdfPages, unzip, decode } };
});
