/* The emoji lookup on /emoji-meanings. Uses the same table as the reader; nothing is sent anywhere. */
(function () {
  "use strict";
  const box = document.getElementById("look"), list = document.getElementById("lookList");
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text) el.textContent = text; return el; };
  function look() {
    const seen = new Map(); for (const e of CuewiseEmoji.find(box.value)) if (!seen.has(e.key)) seen.set(e.key, e);
    const rows = [...seen.values()].slice(0, 12).map((e) => {
      const d = make("div"), t = make("dt"), g = make("span", "glyph", e.char); g.setAttribute("aria-hidden", "true");
      t.append(g, make("span", "", e.name[0].toUpperCase() + e.name.slice(1)));
      d.append(t, make("dd", "", e.use || "Usually just the thing itself.")); return d;
    });
    list.replaceChildren(...(rows.length || !box.value.trim() ? rows : [make("p", "hint", "No emoji in that. Paste one from your keyboard or a chat.")]));
  }
  box.addEventListener("input", look); look();
})();
