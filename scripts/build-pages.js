#!/usr/bin/env node
/* Writes emoji-meanings.html, how-it-works.html, sitemap.xml and llms.txt, and copies the visible answers on the home page into its
 * structured data. Run it after changing emoji.js, the results below or the home page:   node scripts/build-pages.js
 * test/pages.test.js fails when a page is out of date.
 */
const fs = require("fs"), path = require("path"), root = path.join(__dirname, "..");
const EMO = require("../emoji.js"), tones = require("../research/emoji-tones.json"), scores = require("../research/screenshot-scores.json");
const SITE = "https://ai-conv-help.vercel.app", UPDATED = "2026-12-23", SOURCE = "https://github.com/Ad3n1x/AI-CONV-HELP";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const bare = (html) => html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
const n = (x) => x.toLocaleString("en-US"), cap = (s) => s[0].toUpperCase() + s.slice(1);

const MAKER = { "@type": "Person", "@id": SITE + "/#maker", name: "AD3N1X", url: "https://github.com/Ad3n1x" };
const PAGES = {
  home: { url: SITE + "/", title: "Cuewise: what did they mean? Free chat emotion reader", description: "Paste a chat or add a screenshot or file. Cuewise marks the words and emoji that carry emotion, says how sure it is, and helps you reply. Free, no account." },
  emoji: { url: SITE + "/emoji-meanings", title: "Emoji meanings in texts, checked against real comments", description: `What 😭, 🙃, 🙄, 💀 and 👍 mean in a chat, with how people rated ${n(tones.withEmojiOrTypedFace)} real comments that used emoji. Look up any emoji.` },
  how: { url: SITE + "/how-it-works", title: "How Cuewise reads emotion in text, and how accurate it is", description: "What Cuewise looks for in a chat, what stated, strong and possible mean, test results including the misses, and where your text goes." }
};

const head = ({ url, title, description }, graph, type = "article") => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${meta({ url, title, description }, type)}
  <link rel="preload" href="/fonts/atkinson-hyperlegible-next-latin.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="/fonts/bricolage-grotesque-latin.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/styles.css">
${ld(graph)}
</head>`;
const meta = ({ url, title, description }, type) => `  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <link rel="canonical" href="${url}">
  <meta name="robots" content="max-image-preview:large">
  <meta name="theme-color" content="#eef1ee" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#0f1613" media="(prefers-color-scheme: dark)">
  <meta name="color-scheme" content="light dark">
  <meta property="og:site_name" content="Cuewise">
  <meta property="og:type" content="${type}">
  <meta property="og:url" content="${url}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:image" content="${SITE}/share.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="A chat marked up by Cuewise: “I'm just disappointed” is highlighted as disappointment, stated.">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="/favicon.ico" sizes="48x48">
  <link rel="icon" href="/icon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  <link rel="manifest" href="/site.webmanifest">`;
const ld = (graph) => `  <script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c")}</script>`;
const LOGO = `<svg viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="11" fill="var(--accent)"/><path d="M9 10h22v15H18l-6 5v-5H9z" fill="var(--on-accent)"/><path d="M13 18.5h12" stroke="var(--neg)" stroke-width="5"/></svg>`;
const top = `<body>
  <a class="skip" href="#main">Skip to content</a>
  <header class="top">
    <a class="brand" href="/">
      ${LOGO}
      <span>Cuewise <small>by AD3N1X</small></span>
    </a>
    <a class="btn quiet" href="/">Read a chat</a>
  </header>
`;
const LINKS = `<nav aria-label="More about Cuewise"><a href="/">Read a chat</a><a href="/how-it-works">How it works</a><a href="/emoji-meanings">Emoji meanings</a><a href="${SOURCE}">Source code</a></nav>`;
const foot = `
  <footer class="foot">
    ${LINKS}
    <p>Cuewise reads words, not minds. It can be wrong, so trust your own judgement. If someone may be at risk, <a href="https://findahelpline.com" rel="noopener noreferrer" target="_blank">find a helpline</a>.</p>
  </footer>`;
const article = (page, about) => [
  { "@type": "Article", "@id": page.url + "#article", headline: page.title, description: page.description, url: page.url, mainEntityOfPage: page.url, image: SITE + "/share.png", datePublished: UPDATED, dateModified: UPDATED, inLanguage: "en", author: MAKER, publisher: MAKER, about, isPartOf: { "@id": SITE + "/#site" } },
  { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Cuewise", item: SITE + "/" }, { "@type": "ListItem", position: 2, name: page.title, item: page.url }] }
];

/* ---------- Emoji meanings ---------- */
function emojiPage() {
  const p = PAGES.emoji, row = (e) => tones.rows.find((r) => r.emoji === e);
  const all = EMO.carriers().map((e) => ({ ...e, ...EMO.about(e.char) }));
  const kind = (e) => e.why ? "two" : /^(?:sadness|anger|annoyance|disapproval|disgust|fear|nervousness|confusion|exhaustion|negative)$/.test(e.alone || e.tone) ? "low" : (e.alone || e.tone) && !["surprise", "curiosity", "embarrassment", "remorse"].includes(e.alone) ? "warm" : "other";
  // Emoji that share one meaning share one entry.
  const entries = (k) => { const by = new Map(); for (const e of all) if (kind(e) === k) { const id = e.use; by.has(id) ? by.get(id).push(e) : by.set(id, [e]); } return [...by.values()].map((g) => `<div><dt><span class="glyph" aria-hidden="true">${g.map((e) => e.char).join(" ")}</span>${esc(cap(g.map((e) => e.name).slice(0, 3).join(", ")))}${g.length > 3 ? " and " + (g.length - 3) + " more" : ""}</dt><dd>${esc(g[0].use)}</dd></div>`).join("\n        "); };
  const label = (r) => { const typed = r.emoji.startsWith("typed "), e = r.emoji.replace("typed ", ""); return typed ? { "🙂": ":)", "🙁": ":(", "😄": ":D or xD", "❤": "<3", "😉": ";)", "😕": ":/", "😛": ":P", "😮": ":O", "😐": ":|" }[e] || e : { "❤": "❤️", "♥": "♥️", "☺": "☺️" }[e] || e; };
  const name = (r) => r.emoji.startsWith("typed ") ? "typed face" : EMO.about(r.emoji).name;
  const rows = tones.rows.filter((r) => EMO.about(r.emoji.replace("typed ", ""))).map((r) => `<tr><th scope="row"><span class="glyph">${esc(label(r))}</span> <span>${esc(name(r))}</span></th><td>${r.comments}</td><td class="pos" style="--p:${r.positive / 100}">${r.positive}%</td><td class="neg" style="--p:${r.negative / 100}">${r.negative}%</td><td>${r.top.map(([e]) => e).join(", ")}</td></tr>`).join("\n          ");
  const [roll, cry, up, smile, flip, laugh] = ["🙄", "😭", "👍", "typed 🙂", "🙃", "😂"].map(row);
  return `${head(p, article(p, "Emoji meanings in text messages"))}
${top}
  <main id="main" class="page">
    <header class="intro">
      <h1>What emoji mean in a chat</h1>
      <p class="lede">Most emoji make a message warmer. A few go both ways: 😭 can be tears or laughter, 🙃 is usually irony, and 🙄 is rated friendly as often as annoyed. For those, the words beside the emoji settle it.</p>
    </header>

    <section class="lookup" aria-labelledby="lookTitle">
      <h2 id="lookTitle">Look up any emoji</h2>
      <div class="field"><label for="look">Emoji or message</label><input id="look" type="text" autocomplete="off" placeholder="😮‍💨" maxlength="400" aria-describedby="lookHint"><p id="lookHint" class="hint">Paste up to a whole message. It stays on your device.</p></div>
      <div class="emoji"><dl id="lookList" aria-live="polite"></dl></div>
    </section>

    <section class="prose">
      <h2>What the ratings show</h2>
      <p>GoEmotions is a public set of ${n(tones.comments)} English Reddit comments, each labelled by people for emotion. We counted the ${n(tones.withEmojiOrTypedFace)} that contain an emoji or a typed face.</p>
      <ul>
        <li><b>🙄 is a coin toss.</b> ${roll.positive}% of comments with it were rated positive and ${roll.negative}% negative.</li>
        <li><b>😭 leans sad, but not by much.</b> ${cry.negative}% negative, ${cry.positive}% positive.</li>
        <li><b>👍 is friendlier than its reputation.</b> ${up.positive}% positive, ${up.negative}% negative.</li>
        <li><b>A typed :) is warm.</b> ${smile.positive}% positive across ${smile.comments} comments.</li>
        <li><b>🙃 is the one to watch.</b> ${flip.negative}% negative and only ${flip.positive}% positive, though from just ${flip.comments} comments.</li>
        <li><b>😂 can sit on an insult.</b> ${laugh.negative}% of comments with it were rated negative.</li>
      </ul>
    </section>

    <section aria-labelledby="tableTitle">
      <h2 id="tableTitle">How people rated comments with each emoji</h2>
      <div class="scroll" role="region" aria-labelledby="tableTitle" tabindex="0">
        <table>
          <thead><tr><th scope="col">Emoji</th><th scope="col">Comments</th><th scope="col">Positive</th><th scope="col">Negative</th><th scope="col">Most common labels</th></tr></thead>
          <tbody>
          ${rows}
          </tbody>
        </table>
      </div>
      <p class="hint">A comment can count as both, or as neither. Emoji in fewer than 10 comments are left out, and anything under 30 is a rough guide only.</p>
    </section>

    <section class="meanings" aria-labelledby="twoTitle">
      <h2 id="twoTitle">Emoji that can go two ways</h2>
      <p class="hint">Read these with the words, and with how the person usually writes.</p>
      <dl>
        ${entries("two")}
      </dl>
      <h2>Mostly warm</h2>
      <dl>
        ${entries("warm")}
      </dl>
      <h2>Mostly sad, worried or annoyed</h2>
      <dl>
        ${entries("low")}
      </dl>
      <h2>Reactions, gestures and slang</h2>
      <dl>
        ${entries("other")}
      </dl>
    </section>

    <section class="prose">
      <h2>Where this comes from</h2>
      <p>The percentages are our own count from <a href="https://aclanthology.org/2020.acl-main.372/">GoEmotions</a> (Demszky and others, 2020, CC BY 4.0). The labels describe the whole comment, not the emoji alone, and Reddit is not a private chat. The written meanings are our summary of common use. Names are the official Unicode ones.</p>
      <p>Skin tone and gender are part of the picture, not the feeling, so Cuewise reads 🙏🏿 and 🙏 the same way.</p>
      <p><a class="btn primary" href="/">Read a whole chat</a></p>
    </section>
  </main>
${foot}
  <script src="/emoji.js"></script>
  <script src="/lookup.js"></script>
</body>
</html>
`;
}

/* ---------- How it works ---------- */
const pct = (a, b) => Math.round(100 * a / b) + "%";
function howPage() {
  const p = PAGES.how, s = scores;
  return `${head(p, article(p, "Emotion detection in text messages"))}
${top}
  <main id="main" class="page">
    <header class="intro">
      <h1>How Cuewise reads a chat, and how often it is right</h1>
      <p class="lede">Cuewise looks for wording that people usually label with a feeling, shows you the exact words, and says how sure it is. It cannot know what someone feels, and it stays silent when the words don't show it.</p>
    </header>

    <section class="prose">
      <h2>What it looks at</h2>
      <p><b>Named feelings.</b> “I'm disappointed” is taken at face value, and so is “I'm not angry”.</p>
      <p><b>Phrases.</b> “I miss you”, “leave me alone” and Pidgin such as “I dey vex” have a usual meaning.</p>
      <p><b>Emoji.</b> All ${n(EMO.size)} are recognised in pasted text. ${EMO.carriers().length} have a meaning attached, and the ones that go both ways are marked as unclear unless the words settle it. <a href="/emoji-meanings">See the list</a>.</p>
      <p><b>Everything else.</b> A small model trained on ${n(43410)} labelled comments compares the wording with messages people have already rated.</p>
      <p>Requests for space, threats and signs of self-harm are checked first, and they override everything else.</p>
    </section>

    <section class="prose">
      <h2>How often it is right</h2>
      <p>We tested it on 5,427 comments it was not trained on. We looked at those scores while designing it, so treat them as slightly generous.</p>
      <div class="scroll" role="region" aria-label="Accuracy by strength" tabindex="0">
        <table>
          <thead><tr><th scope="col">What it says</th><th scope="col">What it means</th><th scope="col">Matched the raters</th></tr></thead>
          <tbody>
            <tr><th scope="row">Stated</th><td>They name the feeling</td><td>78%</td></tr>
            <tr><th scope="row">Strong</th><td>The words clearly lean that way</td><td>82%</td></tr>
            <tr><th scope="row">Possible</th><td>One fair reading</td><td>52%</td></tr>
            <tr><th scope="row">No mark</th><td>No clear emotion</td><td>38% of comments</td></tr>
          </tbody>
        </table>
      </div>
      <p>On scripted TV dialogue, which it never saw, “strong” was right 51% of the time and it found no clear emotion in 55% of lines. Spoken-style lines with no context are much harder.</p>
    </section>

    <section class="prose">
      <h2>Screenshots and the emoji in them</h2>
      <p>The reader works out who said what from the bubbles, reads the letters, and then names the emoji by their picture.</p>
      <div class="scroll" role="region" aria-label="Screenshot results" tabindex="0">
        <table>
          <thead><tr><th scope="col">Test pictures</th><th scope="col">Messages read perfectly</th><th scope="col">Emoji named right</th><th scope="col">Named wrong</th></tr></thead>
          <tbody>
            ${s.sets.map((r) => `<tr><th scope="row">${esc(r.name)}</th><td>${r.perfect} of ${r.messages}</td><td>${r.right} of ${r.emoji}</td><td>${r.wrong}</td></tr>`).join("\n            ")}
          </tbody>
        </table>
      </div>
      <p>${esc(s.note)} An emoji it cannot settle stays as [emoji], so you can fill it in.</p>
      <p>It reads English letters only. Busy wallpapers, tiny pictures and heavy compression lose words.</p>
    </section>

    <section class="prose">
      <h2>Where your text goes</h2>
      <p>Nowhere, unless you ask. The reading, the screenshot reader and the file reader run in your browser. The optional AI reading is off by default; if you turn it on, the chat is sent to the AI service named beside the switch, with speaker names, phone numbers, emails and links hidden first. Cuewise saves nothing you paste.</p>
    </section>

    <section class="prose">
      <h2>What it will not tell you</h2>
      <p>Whether someone likes you, is lying, or will leave. Text does not hold that, and a tool that says otherwise is guessing. It can also miss hints of danger, so if a message worries you, ask the person directly.</p>
      <p>Cuewise is free and <a href="${SOURCE}">its code is public</a>, including the tests behind these numbers.</p>
      <p><a class="btn primary" href="/">Read a chat</a></p>
    </section>
  </main>
${foot}
</body>
</html>
`;
}

/* ---------- Home: head tags and structured data ---------- */
function home(html) {
  const p = PAGES.home, faq = [...html.matchAll(/<div class="qa">\s*<h3>([\s\S]*?)<\/h3>\s*<p>([\s\S]*?)<\/p>/g)].map(([, q, a]) => ({ "@type": "Question", name: bare(q), acceptedAnswer: { "@type": "Answer", text: bare(a) } }));
  const graph = [
    { "@type": "WebSite", "@id": SITE + "/#site", url: SITE + "/", name: "Cuewise", description: p.description, inLanguage: "en", publisher: MAKER },
    { "@type": "WebApplication", "@id": SITE + "/#app", name: "Cuewise", url: SITE + "/", description: p.description, applicationCategory: "CommunicationApplication", operatingSystem: "Any", browserRequirements: "Requires JavaScript", isAccessibleForFree: true, offers: { "@type": "Offer", price: 0, priceCurrency: "USD" }, image: SITE + "/share.png", inLanguage: "en", creator: MAKER, sameAs: [SOURCE], featureList: ["Marks the words and emoji that carry emotion", "Says how sure each reading is", "Reads chat screenshots in the browser", "Opens WhatsApp exports and Word, PDF, text and zip files", "Drafts three editable replies"] },
    { "@type": "FAQPage", "@id": SITE + "/#faq", isPartOf: { "@id": SITE + "/#site" }, mainEntity: faq }
  ];
  const a = "  <!-- head: written by scripts/build-pages.js -->", b = "  <!-- /head -->", i = html.indexOf(a), j = html.indexOf(b);
  if (i < 0 || j < 0) throw new Error("index.html has lost its head markers");
  return html.slice(0, i) + a + "\n" + meta(p, "website").replace(/(href|content)="\/(?!\/)/g, '$1="/') + "\n" + ld(graph) + "\n" + html.slice(j);
}

const sitemap = () => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${Object.values(PAGES).map((p) => `  <url><loc>${p.url}</loc><lastmod>${UPDATED}</lastmod></url>`).join("\n")}
</urlset>
`;
const llms = () => `# Cuewise

> ${PAGES.home.description}

Cuewise is a free web app by AD3N1X. It reads a pasted chat, a chat screenshot, a chat export (WhatsApp, Instagram, Messenger, Telegram, Discord) or a DOCX, PDF, TXT or ZIP file, quotes the exact words and emoji that carry emotion, labels each one stated, strong or possible, and offers three replies to edit. The reading runs in the browser. An AI reading is optional and off by default.

It does not claim to know what someone feels. In tests, "strong" readings matched human raters 82% of the time and "possible" readings 52%. It reads English, with some Nigerian Pidgin.

## Pages

- [Read a chat](${PAGES.home.url}): the app, with common questions answered
- [How it works](${PAGES.how.url}): method, test results, privacy and limits
- [Emoji meanings](${PAGES.emoji.url}): what emoji mean in chats, with ratings from ${n(tones.withEmojiOrTypedFace)} labelled comments
- [Source code](${SOURCE})
`;

function build() {
  return { "emoji-meanings.html": emojiPage(), "how-it-works.html": howPage(), "index.html": home(fs.readFileSync(path.join(root, "index.html"), "utf8")), "sitemap.xml": sitemap(), "llms.txt": llms() };
}
if (require.main === module) for (const [file, text] of Object.entries(build())) { fs.writeFileSync(path.join(root, file), text); console.log(file, text.length); }
module.exports = { build, PAGES, SITE };
