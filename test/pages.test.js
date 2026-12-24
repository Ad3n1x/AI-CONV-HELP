const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const root = path.join(__dirname, ".."), { build, PAGES, SITE } = require("../scripts/build-pages.js");
const file = (f) => fs.readFileSync(path.join(root, f), "utf8"), HTML = { home: "index.html", emoji: "emoji-meanings.html", how: "how-it-works.html" };
const text = (h) => h.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const data = (h) => JSON.parse(h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])["@graph"];

test("generated pages are up to date", () => { for (const [f, now] of Object.entries(build())) assert.ok(file(f) === now, f + " is out of date: run node scripts/build-pages.js"); });

test("every page has one h1 and complete, distinct head tags", () => {
  const seen = new Set();
  for (const [k, f] of Object.entries(HTML)) {
    const h = file(f), p = PAGES[k];
    assert.equal((h.match(/<h1[\s>]/g) || []).length, 1, f);
    assert.equal((h.match(/<title>/g) || []).length, 1, f);
    assert.ok(p.title.length <= 62, p.title); assert.ok(p.description.length >= 90 && p.description.length <= 165, f + " " + p.description.length);
    assert.ok(h.includes(`<link rel="canonical" href="${p.url}">`)); assert.ok(h.includes(`property="og:image" content="${SITE}/share.png"`));
    assert.ok(!/noindex|nosnippet/.test(h)); assert.ok(!seen.has(p.title)); seen.add(p.title);
  }
});

test("structured data is valid, says nothing the page does not, and claims no ratings", () => {
  for (const f of Object.values(HTML)) { const g = data(file(f)); assert.ok(g.every((x) => x["@type"])); assert.ok(!/aggregateRating|"review"/i.test(JSON.stringify(g))); }
  const home = file("index.html"), seen = text(home.slice(home.indexOf("<body"))), faq = data(home).find((x) => x["@type"] === "FAQPage");
  assert.equal(faq.mainEntity.length, (home.match(/class="qa"/g) || []).length); assert.ok(faq.mainEntity.length >= 6);
  for (const q of faq.mainEntity) { assert.ok(seen.includes(q.name), q.name); assert.ok(seen.includes(q.acceptedAnswer.text), q.name); }
});

test("sitemap, robots and internal links agree", () => {
  const map = file("sitemap.xml"), urls = [...map.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(urls.sort(), Object.values(PAGES).map((p) => p.url).sort());
  assert.match(file("robots.txt"), /Sitemap: https:\/\/ai-conv-help\.vercel\.app\/sitemap\.xml/); assert.doesNotMatch(file("robots.txt"), /Disallow: \/\s*$/m);
  assert.equal(JSON.parse(file("vercel.json")).cleanUrls, true);
  for (const f of Object.values(HTML)) for (const [, , url] of file(f).matchAll(/(href|src)="(\/?[^":#]*)"/g)) {
    const p = url.replace(/^\//, "") || "index.html"; assert.ok(p === "./" || fs.existsSync(path.join(root, p)) || fs.existsSync(path.join(root, p + ".html")), f + " links to " + url);
  }
  for (const i of JSON.parse(file("site.webmanifest")).icons) assert.ok(fs.existsSync(path.join(root, i.src)), i.src);
});
