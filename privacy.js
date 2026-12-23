/* Cuewise privacy: strips identifying details on the device before anything goes to an AI service, and puts them back in the answer.
 * It covers what can be recognised reliably: the chat's own speaker names, phone numbers, emails, links, handles and long numbers.
 * It does not catch other people's names or places, and the interface says so. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.CuewisePrivacy = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const LABELS = /^(?:you|me|i|myself|them|they|him|her|he|she|sender|recipient|boss|mum|mom|dad|bro|sis|friend|babe|ex|the|and|work|office|group|family)$/i;
  // First names that are also everyday words need more care inside messages.
  const GENERIC = /^(?:you|me|i|myself|them|they|him|her|he|she|sender|recipient|boss|mum|mom|dad|bro|sis|friend|babe|ex|will|may|hope|joy|grace|faith|mark|love|blessing|peace|rose|sunny|the|and|work|office|group|family)$/i;

  function protect(messages, extra = "") {
    const found = new Map(), counts = {};
    const token = (kind, original) => {
      const key = kind + ":" + original.toLowerCase();
      if (!found.has(key)) { counts[kind] = (counts[kind] || 0) + 1; found.set(key, { token: "[" + kind + " " + counts[kind] + "]", original }); }
      return found.get(key).token;
    };
    const others = [...new Set(messages.filter((m) => !m.mine && m.speaker).map((m) => m.speaker))];
    const label = (m) => m.mine ? "You" : !m.speaker ? "unknown" : others.length === 1 ? "Them" : "Person " + (others.indexOf(m.speaker) + 1);
    const words = [...new Set(messages.map((m) => m.speaker).filter(Boolean).flatMap((n) => [n, ...n.split(/\s+/)]))]
      .filter((w) => /\p{L}{3}/u.test(w)).sort((a, b) => b.length - a.length);
    const match = (list, flags) => list.length ? new RegExp("(?<![\\p{L}\\p{N}])(?:" + list.map(escape).join("|") + ")(?![\\p{L}\\p{N}])", flags) : null;
    // "Joy" is a name mid-sentence with a capital; "joy" is a feeling.
    const names = match(words.filter((w) => !GENERIC.test(w)), "giu"), doubtful = match(words.filter((w) => GENERIC.test(w) && !LABELS.test(w) && /^\p{Lu}/u.test(w)), "gu");
    const hide = (text) => {
      let out = String(text)
        .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, (x) => token("email", x))
        .replace(/\b(?:https?:\/\/|www\.)[^\s<>]+/gi, (x) => token("link", x))
        .replace(/(?<![\w[])@[A-Za-z0-9_.]{2,}/g, (x) => token("handle", x))
        .replace(/(?<![\w,.])\+?\d(?:[\s().-]?\d){6,}(?![\w,])/g, (x) => token("number", x));
      if (names) out = out.replace(names, (x) => token("name", x));
      if (doubtful) out = out.replace(doubtful, (x, at) => at === 0 ? x : token("name", x));
      return out;
    };
    const safe = messages.map((m) => ({ speaker: label(m), text: hide(m.text) })), context = hide(extra);
    const back = new Map([...found.values()].map((f) => [f.token.toLowerCase(), f.original]));
    const people = others.length > 1 ? new Map(others.map((n, i) => ["person " + (i + 1), n])) : new Map();
    const text = (s) => String(s).replace(/\[(?:email|link|handle|number|name) \d+\]/gi, (x) => back.get(x.toLowerCase()) || x)
      .replace(/\bPerson \d+\b/gi, (x) => people.get(x.toLowerCase()) || x);
    const restore = (v) => typeof v === "string" ? text(v) : Array.isArray(v) ? v.map(restore) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, restore(x)])) : v;
    return { messages: safe, context, restore, hidden: found.size };
  }
  return { protect };
});
