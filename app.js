/* Cuewise: the page. Reading happens in emotion-engine.js and coach.js; privacy.js hides details before an AI service sees anything. */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = text; return el; };
  const MAX = 20000, LONG = 40;
  const SAMPLE = "You: Hey, are we still on for tomorrow?\nThem: I don't know. You cancelled on me last time too.\nYou: That was one time\nThem: I'm not angry, I'm just disappointed. I was really looking forward to it.";
  const chat = $("chatText"), consent = $("aiConsent");
  // `run` changes with every reading, so a slow AI answer can never land on a newer chat.
  const state = { read: null, ai: null, sent: false, services: [], run: 0, busy: false, edited: false, showAll: false, aiGoal: "" };

  function notify(message) {
    $("toast").textContent = message; $("toast").classList.add("show");
    clearTimeout(notify.timer); notify.timer = setTimeout(() => $("toast").classList.remove("show"), 3500);
  }
  function status(message, bad) { $("shotStatus").textContent = message; $("shotStatus").classList.toggle("bad", !!bad); }

  /* ---------- Motion: every animation is decoration, so nothing waits for one and reduced motion turns them off ---------- */
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)"), mouse = window.matchMedia("(hover: hover) and (pointer: fine)");
  function replay(el, className) { el.classList.remove(className); void el.offsetWidth; el.classList.add(className); }
  function placeJump() { $("jumpBtn").classList.toggle("show", document.body.dataset.view === "result" && $("replies").getBoundingClientRect().top > window.innerHeight * 0.8); }
  // Lets the browser show the pressed button before heavy work starts.
  const painted = () => new Promise((resolve) => { const t = setTimeout(resolve, 60); requestAnimationFrame(() => setTimeout(() => { clearTimeout(t); resolve(); })); });

  /* ---------- Compose ---------- */
  const goal = () => document.querySelector("input[name=goal]:checked").value;
  const options = () => ({ goal: goal(), tone: $("tone").value, context: $("context").value.trim() });
  function showContext() {
    const words = (id) => $(id).selectedOptions[0].textContent;
    $("moreNow").textContent = words("relationship") + ", " + words("tone").toLowerCase() + " tone";
  }
  for (const id of ["relationship", "tone"]) $(id).addEventListener("change", showContext);

  /* When a chat uses two names, ask which one is the user rather than assume. */
  const self = () => $("selfField").hidden ? "" : (document.querySelector("input[name=self]:checked") || {}).value || "";
  function refreshSpeakers() {
    const { names, selfKnown } = CuewiseEngine.parse(chat.value), before = self();
    const ask = !selfKnown && names.length >= 2 && names.length <= 30;
    $("selfField").hidden = !ask; $("selfField").classList.remove("ask");
    $("selfChoices").replaceChildren(...(ask ? [...names.map((n) => [n, n]), ["__none", "I'm not in this chat"]] : []).map(([value, text]) => {
      const label = make("label"), input = make("input");
      input.type = "radio"; input.name = "self"; input.value = value; input.checked = value === before;
      label.append(input, make("span", "", text)); return label;
    }));
  }
  let speakerTimer;
  chat.addEventListener("input", () => { clearTimeout(speakerTimer); speakerTimer = setTimeout(refreshSpeakers, 250); });
  // Fetch and unpack the model at the first sign of use, so the first reading does not stall the page.
  const warm = () => loadModel().then((ok) => { if (ok) (window.requestIdleCallback || setTimeout)(() => CuewiseEngine.readMessage("warming up, looking forward to it")); });
  for (const type of ["pointerdown", "focusin"]) $("form").addEventListener(type, warm, { once: true });
  $("sampleBtn").addEventListener("click", () => { chat.value = SAMPLE; status(""); showPicker(null); refreshSpeakers(); document.querySelector("input[name=goal][value=apologize]").checked = true; $("readBtn").focus(); notify("Example added. Press Read this chat."); });

  /* ---------- AI consent: name the services and say what they may do with the text ---------- */
  function showConsent() {
    const list = state.services, on = consent.checked, names = list.map((s) => s.label), note = $("aiNote");
    if (!list.length) { consent.checked = false; consent.disabled = true; note.textContent = "Not available here right now. The on-device reading works without it."; }
    else {
      consent.disabled = false;
      const trains = list.filter((s) => s.trains).map((s) => s.label);
      note.textContent = "Off by default. If you turn it on, the chat is sent to " + names[0] + (names[1] ? ", or to " + names.slice(1).join(" or ") + " if that is busy" : "") +
        ". Speaker names, phone numbers, emails and links are hidden first; other names and places are not." +
        (trains.length ? " On " + trains.join(" and ") + "'s free plan the text may be used to improve its products and read by reviewers, so leave out anything private. For ages 18 and over." : "");
    }
    $("whereNote").textContent = on && list.length ? "A copy goes to " + names.join(" or ") + "." : "Stays on your device.";
  }
  consent.addEventListener("change", showConsent);
  consent.checked = false;
  fetch("api/status").then((r) => r.ok ? r.json() : null).then((s) => { state.services = s && Array.isArray(s.providers) ? s.providers : []; }).catch(() => {}).finally(showConsent);

  /* ---------- Files: documents.js opens documents, screenshot.js reads pictures ---------- */
  const isPicture = (f) => /^image\/(png|jpeg|webp)$/.test(f.type);
  $("shotInput").accept = CuewiseDocs.ACCEPT;
  $("shotBtn").addEventListener("click", () => $("shotInput").click());
  $("shotInput").addEventListener("change", (e) => { readFiles([...e.target.files]); e.target.value = ""; });
  // Word and Excel put a picture of the copied text beside the text itself. The text is what was meant.
  chat.addEventListener("paste", (e) => {
    const d = e.clipboardData, files = [...(d && d.files || [])];
    if (files.length && !(d.getData("text/plain").trim() && files.every((f) => f.type.startsWith("image/")))) { e.preventDefault(); readFiles(files); return; }
    // Pasted chat text (WhatsApp, Android, Instagram copies, etc.) gets the same cleaning as an uploaded file:
    // timestamps and export headers go, and "Name: words" lines are left for the sender/receiver detection.
    const raw = d ? d.getData("text/plain") : "", got = raw && CuewiseDocs.parts.exported(raw);
    if (got && got.chat && got.text) {
      e.preventDefault();
      chat.setRangeText(got.text, chat.selectionStart, chat.selectionEnd, "end");
      chat.dispatchEvent(new Event("input"));
    }
  });
  const form = $("form");
  form.addEventListener("dragover", (e) => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); form.classList.add("drop"); } });
  form.addEventListener("dragleave", (e) => { if (!form.contains(e.relatedTarget)) form.classList.remove("drop"); });
  form.addEventListener("drop", (e) => { form.classList.remove("drop"); if (e.dataTransfer.files.length) { e.preventDefault(); readFiles([...e.dataTransfer.files]); } });

  /* screenshot.js (a worker) finds the bubbles and emoji, Tesseract (another worker) reads the letters. Both run in this browser. */
  const canvasOf = (w, h) => { const c = make("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d", { willReadFrequently: true })]; };
  async function pixels(file, limit) {
    const url = URL.createObjectURL(file);
    const img = await new Promise((resolve) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => resolve(null); i.src = url; });
    URL.revokeObjectURL(url);
    if (!img || !img.naturalWidth) return null;
    const k = Math.min(1, Math.sqrt(limit / (img.naturalWidth * img.naturalHeight))), w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k)), [, ctx] = canvasOf(w, h);
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const { data } = ctx.getImageData(0, 0, w, h); return { data, width: w, height: h };
  }
  let ocr = null, screens = null, onProgress = null;
  const NO_READER = "The screenshot reader could not load. Check your connection, or paste the text instead.";
  function loadOCR() {
    ocr = ocr || (async () => {
      if (!window.Tesseract) await new Promise((resolve, reject) => {
        const script = make("script"); script.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
        script.onload = resolve; script.onerror = () => { script.remove(); reject(new Error(NO_READER)); };
        document.head.append(script);
      });
      const worker = await window.Tesseract.createWorker("eng", 1, { logger: (m) => { if (m.status === "recognizing text" && onProgress) onProgress(m.progress || 0); }, errorHandler: () => {} }).catch((e) => { console.error(e); throw new Error(NO_READER); });
      await worker.setParameters({ tessedit_pageseg_mode: "6" });
      return worker;
    })().catch((e) => { ocr = null; throw e; });
    return ocr;
  }
  async function recognise({ data, width, height }) {
    const [canvas, ctx] = canvasOf(width, height), page = ctx.createImageData(width, height);
    for (let i = 0; i < data.length; i++) { page.data[i * 4] = page.data[i * 4 + 1] = page.data[i * 4 + 2] = data[i]; page.data[i * 4 + 3] = 255; }
    ctx.putImageData(page, 0, 0);
    const result = await (await loadOCR()).recognize(canvas);
    return (result.data.words || []).map((w) => ({ text: w.text, confidence: w.confidence, ...w.bbox }));
  }
  async function extractText(picture, label) {
    const img = picture.img || await pixels(picture, 16e6);
    if (!img) throw new Error("This image could not be opened. Try a PNG or JPG screenshot.");
    onProgress = (p) => status(label + " " + Math.round(p * 100) + "%");
    screens = screens || new Worker("screenshot.js");
    return new Promise((resolve, reject) => {
      const stop = (e) => { screens.terminate(); screens = null; reject(e); };
      screens.onerror = (e) => { e.preventDefault(); stop(new Error(NO_READER)); };
      screens.onmessage = async ({ data: m }) => {
        if (m.type === "done") return resolve(m);
        if (m.type === "failed") return stop(new Error(m.error === NO_READER ? NO_READER : "This screenshot could not be read. Paste the text instead."));
        const reply = { type: "answer", id: m.id };
        try { reply.value = await recognise(m); }
        catch (e) { reply.error = e.message || "failed"; }
        if (screens) screens.postMessage(reply);
      };
      screens.postMessage({ type: "read", img }, [img.data.buffer]);
    }).finally(() => { onProgress = null; });
  }
  /* PDF.js opens PDFs, in this browser too. Pages are taken from the end, because the latest messages matter most. */
  const PDF = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/", SCANS = 12, PICTURES = 20;
  let pdfjs = null;
  function loadPDF() {
    pdfjs = pdfjs || import(PDF + "legacy/build/pdf.min.mjs").then((lib) => { lib.GlobalWorkerOptions.workerSrc = PDF + "legacy/build/pdf.worker.min.mjs"; return lib; }).catch((e) => { console.error(e); pdfjs = null; throw new Error("The PDF reader could not load. Check your connection, or paste the text instead."); });
    return pdfjs;
  }
  async function readPDF(data) {
    status("Loading the PDF reader. The first time takes a moment.");
    const lib = await loadPDF(), task = lib.getDocument({ data, wasmUrl: PDF + "wasm/", isEvalSupported: false, enableXfa: false });
    try {
      const doc = await task.promise.catch((e) => { throw new Error(e && e.name === "PasswordException" ? "This PDF is locked with a password. Unlock it first, or paste the text." : "This PDF is damaged or incomplete."); });
      const pages = [], scans = []; let size = 0, left = 0;
      for (let n = doc.numPages; n > 0; n--) {
        status("Reading page " + n + " of " + doc.numPages + "…");
        const page = await doc.getPage(n), { items } = await page.getTextContent(), letters = items.reduce((t, i) => t + (i.str || "").trim().length, 0);
        if (letters >= 20) { pages.unshift(items); size += letters; }
        else if (scans.length >= SCANS) left++;
        else { // no text on it: a scan, or screenshots put into a PDF
          const flat = page.getViewport({ scale: 1 }), view = page.getViewport({ scale: Math.min(4, 1100 / flat.width, Math.sqrt(8e6 / (flat.width * flat.height))) }), [canvas, ctx] = canvasOf(Math.ceil(view.width), Math.ceil(view.height));
          ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height); await page.render({ canvas, canvasContext: ctx, viewport: view }).promise;
          const { data: dots, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height); if (dots.some((v, i) => i % 4 !== 3 && v < 160)) scans.unshift({ name: "page " + n, img: { data: dots, width, height } });
        }
        page.cleanup(); if (size > MAX * 1.3) { left += n - 1; break; }
      }
      return { pages, scans, left };
    } finally { task.destroy(); }
  }

  /* A zip or an archive can hold several chats. Which one is meant is the user's call. */
  let picker = null;
  function showPicker(next) {
    picker = next; $("pickField").hidden = !next; if (!next) return;
    const option = (value, text) => { const o = make("option", "", text); o.value = value; return o; };
    $("pick").replaceChildren(...next.choices.map((c, i) => option(i, c.name)), ...(next.choices.length <= 20 ? [option("all", "All " + next.choices.length + ", one after the other")] : []));
  }
  $("pickBtn").addEventListener("click", () => {
    if (!picker || state.busy) return; const { choices, before } = picker, value = $("pick").value;
    readAll((value === "all" ? choices : [choices[+value]]).map((c) => ({ name: c.name, open: c.open })), before);
  });

  function readFiles(files) {
    if (!files.length || state.busy) return; showPicker(null);
    files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })); // phones name screenshots by time
    return readAll(files.map((f) => ({ name: f.name || "file", shot: isPicture(f), open: async () => isPicture(f) ? { images: [f] } : CuewiseDocs.read(CuewiseDocs.of(f), { pdf: readPDF }) })), chat.value === SAMPLE ? "" : chat.value.trim());
  }
  async function readAll(tasks, before) {
    state.busy = true; for (const id of ["shotBtn", "readBtn", "pickBtn"]) $(id).disabled = true;
    const problems = [], unsure = new Set(), choices = [], opened = []; let text = before, shots = 0, blanks = 0, lost = 0, left = 0, cut = false, seen = 0, due = tasks.filter((t) => t.shot).length;
    const add = (more) => { const end = CuewiseDocs.latest(more, MAX); cut = cut || end.kept < end.all; text = text ? CuewiseEngine.joinScreens(text, end.text) : end.text; };
    try {
      for (const task of tasks) {
        try {
          if (!task.shot) { status("Opening " + task.name + "…"); await painted(); }
          const found = await task.open(); if (found.choices) { choices.push(...found.choices); continue; }
          if (found.text) add(found.text); left += found.left || 0; if (found.pagesLeft) cut = true;
          const all = found.images || [], images = all.slice(-PICTURES); left += all.length - images.length; if (!task.shot) due += images.length;
          let read = 0;
          for (const image of images) {
            const picture = !image.img && !(image instanceof Blob) ? new Blob([await image.bytes()], { type: CuewiseDocs.PICTURE[CuewiseDocs.ext(image.name)] || "" }) : image;
            if (!ocr) status("Loading the screenshot reader. The first time takes a moment.");
            await loadOCR(); seen++;
            const what = image.img ? "scanned page" : "screenshot", got = await extractText(picture, due > 1 ? "Reading " + what + " " + seen + " of " + due + "…" : "Reading the " + what + "…");
            if (got.garbled) lost++; // nonsense in the box would be worse than nothing
            else if (got.text) { add(got.text); read++; blanks += got.emoji; got.doubtful.forEach((w) => unsure.add(w)); }
          }
          if (task.shot) shots += read; else if (found.text || read) opened.push(task.name);
          else if (!images.length) problems.push([task.name, "No text found in this file."]);
        } catch (error) { console.error(error); problems.push([task.name, error.message || "This file could not be read."]); if (error.message === NO_READER) break; }
        chat.value = CuewiseDocs.latest(text, MAX).text;
      }
      const end = CuewiseDocs.latest(text, MAX); cut = cut || end.kept < end.all; chat.value = end.text; refreshSpeakers();
      const total = shots + opened.length, trouble = problems.map(([name, message]) => (tasks.length > 1 ? name + ": " : "") + message).join(" ");
      if (choices.length) showPicker({ choices, before: chat.value });
      if (!total) {
        if (choices.length) { status("Found " + choices.length + " chats. Choose one to read." + (trouble ? " " + trouble : "")); $("pick").focus(); }
        else status(trouble || (lost ? "Most of this could not be read. The reader knows English letters only, and needs a sharp screenshot. Paste the text instead." : "No readable text found. Try a sharper screenshot, or paste the text."), true);
        return;
      }
      const sides = CuewiseEngine.parse(chat.value).names.length > 0, words = [...unsure], what = !opened.length ? shots + (shots === 1 ? " screenshot" : " screenshots") : total === 1 ? opened[0] : total + " files";
      status("Read " + what + " on your device." + (before ? " Added it to the text that was there." : "") + (cut ? " It is long, so only the latest part was kept." : "") + " Check the text" + (tasks.length > 1 ? " and its order" : "") + (sides ? "" : ", and start each line with You: or Them:") + "." +
        (words.length ? " Hard to read: " + words.slice(0, 6).map((w) => "\u201c" + w + "\u201d").join(", ") + (words.length > 6 ? " and " + (words.length - 6) + " more." : ".") : "") + (blanks ? " Replace [emoji] with the emoji you see, or leave it." : "") +
        (left ? " Left out " + left + (left === 1 ? " picture." : " pictures.") : "") + (lost ? " Left out " + lost + " that could not be read." : "") + (choices.length ? " Another file holds " + choices.length + " chats; choose one below to add it." : "") + (trouble ? " " + trouble : ""));
    } catch (error) { console.error(error); status(error.message || "This file could not be read. Paste the text instead.", true); }
    finally { state.busy = false; for (const id of ["shotBtn", "readBtn", "pickBtn"]) $(id).disabled = false; }
  }

  /* ---------- Reading ---------- */
  let modelLoading = null;
  function loadModel() {
    if (CuewiseEngine.hasModel()) return Promise.resolve(true);
    modelLoading = modelLoading || new Promise((resolve) => {
      const script = make("script"); script.src = "emotion-model.js";
      script.onload = () => resolve(CuewiseEngine.hasModel());
      script.onerror = () => { modelLoading = null; script.remove(); resolve(false); };
      document.head.append(script);
    });
    return modelLoading;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (state.busy) return;
    const text = chat.value.trim();
    if (!text) { status("Paste a chat or add a file first.", true); chat.focus(); return; }
    if (text.length > MAX) { status("That is " + text.length.toLocaleString() + " characters. Keep it under " + MAX.toLocaleString() + "; the latest messages matter most.", true); chat.focus(); return; }
    clearTimeout(speakerTimer); refreshSpeakers();
    if (!$("selfField").hidden && !self()) { $("selfField").classList.add("ask"); $("selfField").scrollIntoView({ block: "center" }); document.querySelector("input[name=self]").focus(); notify("Choose which one is you first."); return; }
    status(""); state.busy = true; $("readBtn").disabled = true; $("readBtn").textContent = "Reading…"; $("readBtn").classList.add("working");
    try {
      await Promise.all([loadModel(), painted()]);
      const found = await CuewiseEngine.analyzeInSlices(text, { self: self() });
      state.read = found;
      state.ai = null; state.sent = false; state.edited = state.showAll = false; state.run++;
      render(); show("result", true); replay($("result"), "enter"); $("compose").classList.add("seen");
      if (consent.checked) askAI();
    } catch (error) { console.error(error); status("Something went wrong while reading this chat. Please try again.", true); }
    finally { state.busy = false; $("readBtn").disabled = false; $("readBtn").textContent = "Read this chat"; $("readBtn").classList.remove("working"); }
  });

  async function requestAI() {
    const safe = CuewisePrivacy.protect(state.read.messages, options().context);
    const response = await fetch("api/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: safe.messages, context: safe.context, relationship: $("relationship").value, goal: goal(), tone: $("tone").value }) });
    let payload = {}; try { payload = await response.json(); } catch { /* handled below */ }
    if (!response.ok) throw new Error(payload.setup || !payload.error ? "The AI service is not working right now." : payload.error);
    if (payload.mode !== "ai" || !Array.isArray(payload.replies) || !Array.isArray(payload.emotions)) throw new Error("The AI service sent an unexpected answer.");
    return safe.restore(payload);
  }
  async function askAI() {
    state.sent = true;
    const run = ++state.run, wanted = goal() + $("tone").value;
    notice(""); $("rewriteBtn").hidden = true;
    $("reader").className = "reader busy"; $("reader").textContent = "Read on your device. AI is taking a closer look";
    $("result").classList.remove("enter"); $("result").classList.add("waiting");
    clearTimeout(state.slow); state.slow = setTimeout(() => { if (run === state.run) $("reader").textContent = "AI is taking longer than usual. The reading below is ready to use"; }, 9000);
    try {
      const ai = await requestAI();
      if (run !== state.run) return;
      state.ai = ai; state.aiGoal = wanted;
      const keep = state.edited; // never overwrite a reply someone is writing
      render(keep); replay($("result"), "updated");
      if (keep) notice("The AI reading is in. Your edited replies were left alone.", "Use the AI replies", () => { state.edited = false; renderReplies(); notice(""); });
    } catch (error) {
      if (run !== state.run) return;
      render(true); $("result").classList.remove("waiting");
      notice((error instanceof TypeError ? "The AI service could not be reached." : error.message) + (state.ai ? " The earlier AI reading is still shown." : " This is the on-device reading."), "Try again", askAI);
    }
  }

  /* Merge the provider's evidence-checked findings into the on-device reading. */
  function combined() {
    const ai = state.ai, read = ai ? CuewiseCoach.escalate(state.read, ai.alerts) : state.read, local = CuewiseCoach.coach(read, options());
    if (!ai) return { ...local, read };
    const messages = read.messages.map((m) => ({ ...m, emotions: m.i < (ai.from || 0) ? m.emotions : ai.emotions.filter((e) => e.message === m.i).map((e) => ({ ...e, agreed: m.emotions.some((x) => x.emotion === e.emotion) })) }));
    const locked = CuewiseCoach.LOCKED.includes(local.situation), fresh = state.aiGoal === goal() + $("tone").value;
    return { ...local, read: { ...read, messages }, ai,
      // Limits, threats and safety are never left to a provider's judgement.
      ...(locked ? {} : { summaryTitle: ai.summaryTitle, summaryText: ai.summaryText, interpretations: ai.interpretations, next: ai.next && ai.next.do ? ai.next : local.next }), ...(!locked && fresh ? { replies: ai.replies, aiReplies: true } : {}),
      unknowns: ai.unknowns.length ? ai.unknowns : local.unknowns };
  }

  /* ---------- Rendering: everything from a chat or a provider goes in as text, never as HTML ---------- */
  const TIER = { stated: "stated", strong: "strong", possible: "possible" }, RANK = { stated: 0, strong: 1, possible: 2 };
  const COLOUR = { positive: "pos", negative: "neg", ambiguous: "amb" };
  function marked(text, marks) {
    const out = make("div", "bubble"), spans = [];
    for (const m of marks) {
      const at = m.quote ? text.toLowerCase().indexOf(m.quote.toLowerCase()) : -1;
      if (at >= 0 && !spans.some((s) => at < s.b && at + m.quote.length > s.a)) spans.push({ a: at, b: at + m.quote.length, className: m.className });
    }
    let last = 0;
    for (const s of spans.sort((x, y) => x.a - y.a)) { out.append(text.slice(last, s.a), make("mark", s.className, text.slice(s.a, s.b))); last = s.b; }
    out.append(text.slice(last)); return out;
  }
  const explain = (e) => "\u201c" + e.quote + "\u201d " + (e.basis === "AI" ? "is what the AI points to." + (e.why ? " Its reason: " + e.why.replace(/[.\s]*$/, ".") : "") + (e.agreed ? " The on-device reader found the same feeling." : "")
    : e.past ? "names this feeling, but about an earlier time." : e.tier === "stated" ? "names the feeling directly." : e.basis === "emoji" ? "is an emoji people often use this way." : e.basis === "set phrase" ? (e.tier === "strong" ? "is a phrase people mostly use for this." : "is a phrase people sometimes use for this.")
    : e.tier === "strong" ? "is worded like messages people usually label this way." : "is worded a little like this. Treat it as a question, not an answer.");
  function row(m, alerts) {
    const li = make("li", m.mine ? "mine" : ""), notes = [], f = m.flags, alert = alerts.filter((a) => a.message === m.i);
    if (m.who) li.append(make("p", "who", m.who));
    const feelings = [...m.emotions].sort((a, b) => RANK[a.tier] - RANK[b.tier]);
    li.append(marked(m.text, [...alert.map((a) => ({ quote: a.quote, className: "amb strong" })), ...feelings.map((e) => ({ quote: e.quote, className: COLOUR[e.polarity] + " " + e.tier }))]));
    if (feelings.length) {
      const tags = make("div", "tags");
      for (const e of feelings) { const d = make("details", "tag"), s = make("summary"); s.append(make("b", "", e.label), " " + (e.past ? "in the past" : TIER[e.tier])); d.append(s, make("p", "", explain(e))); tags.append(d); }
      li.append(tags);
    }
    for (const a of alert) notes.push({ boundary: "They set a limit here.", threat: "This wording can be a threat.", safety: "This may be about safety. Take it seriously." }[a.kind]);
    if (f.sarcasm) notes.push("Could be sarcastic. Text alone can't settle it.");
    if (f.unclear) notes.push(f.unclear.why);
    if (f.noncommittal) notes.push("Leaves the answer open.");
    if (m.denied.length) notes.push("Says they are not " + m.denied.map((d) => d.word.toLowerCase()).join(" or ") + ".");
    if (m.secondHand.length) notes.push("Mentions someone else's feelings, not their own.");
    if (notes.length) li.append(make("p", "note", [...new Set(notes)].join(" ")));
    return li;
  }
  function withHelpline(el, text) {
    el.replaceChildren(...text.split(/(findahelpline\.com)/).map((part) => { if (part !== "findahelpline.com") return part; const a = make("a", "", part); a.href = "https://findahelpline.com"; a.target = "_blank"; a.rel = "noopener noreferrer"; return a; }));
  }
  function notice(text, action, run) {
    $("notice").hidden = !text; $("noticeText").textContent = text; $("noticeBtn").hidden = !action; $("noticeBtn").textContent = action || ""; $("noticeBtn").onclick = run || null;
  }
  function render(keepReplies) {
    const data = combined(), { read, ai } = data;
    notice(""); clearTimeout(state.slow);
    $("result").classList.remove("waiting", "updated");
    $("adviceDo").textContent = data.next.do; $("adviceAvoid").textContent = data.next.avoid; $("adviceAvoid").parentElement.hidden = !data.next.avoid;
    $("reading").classList.toggle("alert", ["safety", "threat"].includes(data.situation));
    $("readTitle").textContent = data.summaryTitle; withHelpline($("readText"), data.summaryText);
    $("reader").className = "reader";
    $("reader").textContent = !ai ? state.sent ? "Read on your device. The chat was also sent to the AI service, but no reading came back." : "Read on your device. Nothing was sent." : "Read by " + (ai.providerLabel || ai.provider) + ", then checked against the chat." + (ai.dropped ? " " + ai.dropped + (ai.dropped === 1 ? " claim" : " claims") + " removed for lack of evidence." : "") + (ai.from ? " The chat was long, so it read the latest " + (read.messages.length - ai.from) + " messages." : "");
    $("alternatives").replaceChildren(...data.interpretations.flatMap(([title, detail]) => { const d = make("div"); d.append(make("dt", "", title), make("dd", "", detail)); return d; }));
    $("unknowns").replaceChildren(...data.unknowns.map((u) => make("li", "", u)));

    const alerts = [["boundary", read.boundary], ["threat", read.threat], ["safety", read.selfHarm]].filter(([, a]) => a).map(([kind, a]) => ({ kind, ...a }));
    const all = read.messages, shown = state.showAll || all.length <= LONG ? all : all.slice(-LONG);
    // Bubbles arrive in reading order; only the last ten are staggered, so a long chat is not a long wait.
    $("messages").replaceChildren(...shown.map((m, i) => { const li = row(m, alerts); li.style.setProperty("--i", Math.max(0, Math.min(i, i - shown.length + 10))); return li; }));
    // Most used first; the ones that carry feeling before plain objects.
    const icons = new Map(); for (const m of all) for (const e of m.icons || []) { const x = icons.get(e.key) || { ...e, n: 0 }; x.n++; icons.set(e.key, x); }
    const list = [...icons.values()].sort((a, b) => !!b.use - !!a.use || b.n - a.n).slice(0, 12);
    $("emojiBox").hidden = !list.length;
    $("emojiList").replaceChildren(...list.map((e) => { const d = make("div"), t = make("dt"), g = make("span", "glyph", e.char); g.setAttribute("aria-hidden", "true"); t.append(g, make("span", "", e.name[0].toUpperCase() + e.name.slice(1))); d.append(t, make("dd", "", e.use || "Usually just the thing itself.")); return d; }));
    $("earlierBtn").hidden = shown.length === all.length; $("earlierBtn").textContent = "Show " + (all.length - shown.length) + " earlier messages";
    if (!keepReplies) renderReplies(data);
  }
  $("earlierBtn").addEventListener("click", () => { state.showAll = true; render(true); });

  /* ---------- Replies ---------- */
  const BLANK = /\[[^\]\n]+\]/;
  const sizes = window.CSS && CSS.supports("field-sizing", "content");
  const grow = (t) => { if (sizes) return; t.style.height = "auto"; t.style.height = t.scrollHeight + "px"; };
  function renderReplies(data = combined()) {
    const locked = CuewiseCoach.LOCKED.includes(data.situation);
    $("replyControls").hidden = locked;
    $("rewriteBtn").hidden = locked || !state.ai || !!data.aiReplies;
    $("replyNote").textContent = data.situation === "boundary" ? "They asked for a limit, so every reply respects it, whatever your goal was."
      : locked ? "Safety comes first here, so these don't follow your chosen goal or tone."
      : data.replies.some((r) => BLANK.test(r.text)) ? "Edit any of these. Fill in the [brackets] with what really happened." : "Edit any of these until it sounds like you.";
    $("replyList").replaceChildren(...data.replies.map((reply, i) => {
      const li = make("li", "reply"), hint = reply.fits ? make("span", "fits", reply.fits) : null, label = make("label", "", reply.title), text = make("textarea"), actions = make("div"), copy = make("button", "btn quiet", "Copy");
      text.id = "reply" + i; label.htmlFor = text.id; text.value = reply.text; text.rows = 1; copy.type = "button"; copy.setAttribute("aria-label", "Copy reply: " + reply.title);
      text.addEventListener("input", () => { state.edited = true; grow(text); });
      copy.addEventListener("click", () => copyReply(text, copy));
      if (navigator.share) { const share = make("button", "btn plain", "Share"); share.type = "button"; share.setAttribute("aria-label", "Share reply: " + reply.title); share.addEventListener("click", () => { if (ready(text)) navigator.share({ text: text.value.trim() }).catch(() => {}); }); actions.append(share); }
      actions.append(copy); if (hint) { hint.id = "fits" + i; text.setAttribute("aria-describedby", hint.id); label.append(hint); } li.style.setProperty("--i", i); li.append(label, text, actions); return li;
    }));
    $("replyList").querySelectorAll("textarea").forEach(grow); replay($("replyList"), "dealt");
  }
  /* A reply with a blank left in it stops once, with the blank selected. */
  function ready(text) {
    if (!text.value.trim()) { text.focus(); notify("This reply is empty."); return false; }
    const blank = text.value.match(BLANK);
    if (blank && text.dataset.warned !== text.value) { text.dataset.warned = text.value; text.focus(); text.setSelectionRange(blank.index, blank.index + blank[0].length); notify("Fill in " + blank[0] + " first."); return false; }
    return true;
  }
  async function copyReply(text, button) {
    if (!ready(text)) return;
    try {
      await navigator.clipboard.writeText(text.value.trim());
      button.textContent = "Copied"; button.classList.add("copied"); notify("Copied. Paste it into your chat.");
      setTimeout(() => { button.textContent = "Copy"; button.classList.remove("copied"); }, 2000);
    } catch { text.focus(); text.select(); notify("Copying was blocked. The reply is selected, so copy it by hand."); }
  }
  let sizing; window.addEventListener("resize", () => { cancelAnimationFrame(sizing); sizing = requestAnimationFrame(() => $("replyList").querySelectorAll("textarea").forEach(grow)); });
  if (document.fonts) document.fonts.ready.then(() => $("replyList").querySelectorAll("textarea").forEach(grow));

  // The result page has its own goal and tone, kept in step with the first page.
  $("goal2").replaceChildren(...[...document.querySelectorAll("input[name=goal]")].map((r) => new Option(r.nextElementSibling.textContent, r.value)));
  $("tone2").replaceChildren(...[...$("tone").options].map((o) => new Option(o.textContent, o.value)));
  for (const id of ["goal2", "tone2"]) $(id).addEventListener("change", () => {
    if (id === "goal2") document.querySelector('input[name=goal][value="' + $("goal2").value + '"]').checked = true; else { $("tone").value = $("tone2").value; showContext(); }
    state.edited = false; renderReplies();
  });
  $("rewriteBtn").addEventListener("click", () => { state.edited = false; askAI(); });

  /* ---------- Two views, one page; the phone's back button returns to the chat ---------- */
  function show(view, push) {
    document.body.dataset.view = view; $("compose").hidden = view !== "compose"; $("result").hidden = view !== "result";
    if (push && !(history.state && history.state.view === "result")) history.pushState({ view: "result" }, "");
    $("toast").classList.remove("show"); window.scrollTo(0, 0); placeJump();
    if (view === "result") { $("goal2").value = goal(); $("tone2").value = $("tone").value; $("replyList").querySelectorAll("textarea").forEach(grow); $("readTitle").focus({ preventScroll: true }); }
    else { state.run++; $("result").classList.remove("enter"); (mouse.matches ? chat : $("composeTitle")).focus({ preventScroll: true }); } // focusing the box on a phone would open the keyboard
  }
  if (history.state && history.state.view) history.replaceState(null, "");
  history.scrollRestoration = "manual";
  window.addEventListener("popstate", (e) => {
    show(e.state && e.state.view === "result" && state.read ? "result" : "compose");
    if (e.hasUAVisualTransition) $("compose").classList.remove("back"); else replay($("compose"), "back"); // the browser's own swipe is animation enough
  });
  // Small screens: a shortcut to the replies until they are on screen.
  if (window.IntersectionObserver) new IntersectionObserver(placeJump, { rootMargin: "0px 0px -20% 0px" }).observe($("replies"));
  window.addEventListener("resize", placeJump);
  $("jumpBtn").addEventListener("click", () => { $("replies").scrollIntoView({ behavior: calm.matches ? "auto" : "smooth", block: "start" }); $("repliesTitle").focus({ preventScroll: true }); });
  $("editBtn").addEventListener("click", () => history.back());
  $("newBtn").addEventListener("click", () => {
    form.reset(); chat.value = ""; state.read = state.ai = null; status(""); showPicker(null); refreshSpeakers(); showContext(); showConsent(); history.back();
  });
  showContext(); refreshSpeakers();
})();
