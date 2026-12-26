/* Cuewise emotion engine: reads the emotion expressed in WORDING, message by message.
 *
 * Every result carries a verbatim quote from the message and a tier:
 *   stated   - the writer names the feeling ("I'm upset")
 *   strong   - the trained model's calibrated hit-rate is at least 65% here
 *   possible - at least 40%; worth considering, not worth assuming
 * Below that the engine says "no clear emotion" rather than guessing.
 * Runs in the browser and in Node; nothing leaves the device.
 */
(function (root, factory) {
  const api = factory(root, typeof module === "object" && module.exports ? require("./emoji.js") : root.CuewiseEmoji);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.CuewiseEngine = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root, EMO) {
  "use strict";

  /* ---------- Tokens and features: keep identical to research/features.py ---------- */
  const TOKEN = /[a-z0-9]+(?:'[a-z]+)?|[!?]+|\.\.+|[\u2600-\u27bf\u{1f300}-\u{1faff}]/gu;
  const NEGATORS = new Set("not no never without cannot cant dont didnt doesnt isnt wasnt arent werent wont wouldnt couldnt shouldnt aint havent hasnt hadnt hardly nothing none".split(" "));
  const SCOPE_END = new Set(["but", "though", "although", "because", "and", "so", "just"]);
  const IDENTITY = new Set(("gay gays lesbian lesbians queer trans transgender bi bisexual straight homo lgbt lgbtq " +
    "black blacks white whites asian asians african africans american americans indian indians " +
    "chinese mexican mexicans russian russians arab arabs european nigerian nigerians igbo yoruba hausa " +
    "muslim muslims islam islamic christian christians christianity catholic catholics jew jews jewish " +
    "hindu hindus atheist atheists religion religious " +
    "man men woman women male males female females boy boys girl girls guy guys dude lady ladies " +
    "liberal liberals conservative conservatives republican republicans democrat democrats " +
    "autistic autism disabled fat old immigrant immigrants feminist feminists race racial name").split(" "));
  const isNegator = (t) => NEGATORS.has(t) || t.endsWith("n't");
  const isWord = (t) => /^[a-z0-9]/.test(t);

  /* Normalise while remembering where each character came from, so quotes stay verbatim. */
  function normalize(text) {
    let chars = [], at = 0;
    for (const cp of text) {
      for (const c of (cp === "\u2019" || cp === "\u2018" ? "'" : cp.toLowerCase())) chars.push([c, at, at + cp.length]);
      at += cp.length;
    }
    const joined = chars.map((c) => c[0]).join("");
    if (/\[(name|religion)\]/.test(joined)) {
      const units = [];
      for (const c of chars) for (let i = 0; i < c[0].length; i++) units.push(c);
      const out = []; let last = 0, m; const re = /\[(name|religion)\]/g;
      const push = (a, b) => { for (let i = a; i < b; i++) if (i === a || units[i] !== units[i - 1]) out.push(units[i]); };
      while ((m = re.exec(joined))) { push(last, m.index); out.push([" ", units[m.index][1], units[m.index][2]]); last = m.index + m[0].length; }
      push(last, units.length);
      chars = out;
    }
    const kept = [];
    for (let i = 0; i < chars.length;) {
      let j = i; while (j < chars.length && chars[j][0] === chars[i][0]) j++;
      const run = j - i, c = chars[i][0];
      if (run >= 3 && c !== "\n") { kept.push(chars[i], [c, chars[i + 1][1], chars[j - 1][2]]); }
      else for (let k = i; k < j; k++) kept.push(chars[k]);
      i = j;
    }
    return kept;
  }
  function tokenize(text) {
    const chars = normalize(text), starts = [], ends = [];
    let s = "";
    for (const [c, a, b] of chars) { for (let i = 0; i < c.length; i++) { starts.push(a); ends.push(b); } s += c; }
    return [...s.matchAll(TOKEN)].map((m) => ({ t: m[0], start: starts[m.index], end: ends[m.index + m[0].length - 1] }));
  }
  /* Returns [feature, tokenIndexes] pairs. */
  function features(toks) {
    const out = [], n = toks.length, T = toks.map((x) => x.t);
    const skip = T.map((t) => IDENTITY.has(t.split("'")[0]));
    for (let size = 1; size <= 3; size++) for (let i = 0; i + size <= n; i++) {
      const at = []; let bad = false;
      for (let k = i; k < i + size; k++) { at.push(k); bad = bad || skip[k]; }
      if (!bad) out.push([T.slice(i, i + size).join(" "), at]);
    }
    for (let i = 0; i < n; i++) {
      if (!isWord(T[i]) || skip[i]) continue;
      const padded = "<" + T[i] + ">";
      for (let size = 3; size <= 5; size++) for (let j = 0; j + size <= padded.length; j++) out.push(["#" + padded.slice(j, j + size), [i]]);
    }
    let left = 0, neg = -1;
    for (let i = 0; i < n; i++) {
      if (isNegator(T[i])) { left = 4; neg = i; }
      else if (!isWord(T[i]) || SCOPE_END.has(T[i])) left = 0;
      else if (left) { if (!skip[i]) out.push(["!" + T[i], [neg, i]]); left--; }
    }
    return out;
  }

  /* ---------- Trained model ---------- */
  let ready = null;
  function bytes(b64) {
    if (typeof atob === "function") { const s = atob(b64), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
    return new Uint8Array(Buffer.from(b64, "base64"));
  }
  function model() {
    if (ready) return ready;
    const m = root.CuewiseModel;
    if (!m) return null;
    ready = { ...m, index: new Map(m.vocab.map((v, i) => [v, i])), idf: new Float32Array(bytes(m.idf).buffer), w: new Int8Array(bytes(m.weights).buffer), L: m.labels.length };
    return ready;
  }
  function score(text) {
    const m = model(); if (!m) return null;
    const toks = tokenize(text), seen = new Map();
    for (const [f, at] of features(toks)) {
      const id = m.index.get(f); if (id === undefined) continue;
      const e = seen.get(id); if (e) e.push(at); else seen.set(id, [at]);
    }
    let norm = 0; const rows = [];
    for (const [id, places] of seen) { const x = (1 + Math.log(places.length)) * m.idf[id]; norm += x * x; rows.push([id, x, places]); }
    norm = Math.sqrt(norm) || 1;
    const p = {}, z = m.bias.slice();
    for (const [id, x] of rows) for (let k = 0; k < m.L; k++) z[k] += m.w[id * m.L + k] * m.scale[k] * x / norm;
    m.labels.forEach((l, k) => { p[l] = 1 / (1 + Math.exp(-z[k])); });
    const evidence = (label) => {
      const k = m.labels.indexOf(label), by = new Float64Array(toks.length);
      for (const [id, x, places] of rows) {
        const c = m.w[id * m.L + k] * m.scale[k] * x / norm / places.length;
        for (const at of places) for (const i of at) by[i] += c / at.length;
      }
      return by;
    };
    return { p, toks, evidence, known: rows.length };
  }

  /* ---------- Emotion words, used to tell stated, denied and second-hand feelings apart ---------- */
  const WORDS = {
    anger: "angry mad furious livid outraged enraged fuming pissed vexed raging",
    annoyance: "annoyed irritated frustrated irked agitated aggravated bothered",
    sadness: "sad unhappy hurt heartbroken depressed miserable down devastated crushed lonely upset gutted tearful broken drained",
    disappointment: "disappointed dissatisfied underwhelmed",
    fear: "scared afraid terrified frightened petrified fearful",
    nervousness: "nervous anxious worried stressed overwhelmed uneasy tense panicking panicky",
    joy: "happy glad delighted joyful cheerful thrilled ecstatic pleased overjoyed content",
    excitement: "excited pumped stoked hyped psyched",
    gratitude: "grateful thankful appreciative",
    remorse: "sorry regretful remorseful guilty ashamed",
    embarrassment: "embarrassed humiliated mortified",
    confusion: "confused puzzled baffled perplexed lost",
    relief: "relieved",
    pride: "proud",
    surprise: "surprised shocked stunned astonished amazed speechless",
    disgust: "disgusted grossed revolted sickened",
    optimism: "hopeful optimistic"
  };
  const WORD_TO = new Map();
  for (const [e, list] of Object.entries(WORDS)) for (const w of list.split(" ")) WORD_TO.set(w, e);
  const NEAR = { // emotions that must also go when the word is denied or about someone else
    anger: ["annoyance", "anger", "disapproval"], annoyance: ["anger", "annoyance", "disapproval"],
    sadness: ["sadness", "disappointment", "grief"], disappointment: ["sadness", "disappointment"],
    fear: ["fear", "nervousness"], nervousness: ["fear", "nervousness"],
    joy: ["joy", "excitement", "love"], excitement: ["joy", "excitement"], confusion: ["confusion"], remorse: ["remorse", "sadness"]
  };
  Object.assign(NEAR, { love: ["love", "caring", "admiration"], caring: ["caring", "love"] });
  const near = (e) => NEAR[e] || [e];
  const POSITIVE = new Set("amusement excitement joy love desire optimism caring pride admiration gratitude relief approval positive".split(" "));
  const NEGATIVE = new Set("fear nervousness remorse embarrassment disappointment sadness grief disgust anger annoyance disapproval negative exhaustion".split(" "));
  const polarity = (e) => POSITIVE.has(e) ? "positive" : NEGATIVE.has(e) ? "negative" : "ambiguous";

  const FILL = "(?:(?:just|really|very|so|too|super|extremely|quite|pretty|kinda|kind of|sort of|a bit|a little|a lot|honestly|actually|genuinely|still|also|absolutely|completely|totally|literally|truly|incredibly|feeling|now|always|starting to feel|getting|been|deeply|terribly|even|that|all|fucking|bloody) )*";
  const W = [...WORD_TO.keys()].sort((a, b) => b.length - a.length).join("|");
  const NOT = "(?:not|never|no longer|isn't|isnt|wasn't|wasnt|don't feel|dont feel|didn't feel|didnt feel|aren't|arent|ain't|aint)";
  const rx = (s, f = "gi") => new RegExp(s, f);
  // "I'm so upset", "feeling hurt", "so mad rn" - but not "I'm not mad"
  const STATED = [
    rx("\\b(?:i'?m|i am|i was|i feel|i felt|i've been|ive been|i'm feeling|im feeling|i got|i get|makes me|made me|making me|makes me feel|made me feel|making me feel|left me|leaves me|leaves me feeling|left me feeling)\\s+" + FILL + "(" + W + ")\\b"),
    rx("^\\s*(?:feeling\\s+" + FILL + "|so\\s+|very\\s+|really\\s+)(" + W + ")\\b(?!\\s+(?:you|u|he|she|they|we|it|that|this|to\\s+hear|for\\s+(?:you|him|her|them)))"),
    rx("\\b(?:not|n't|never|no longer)\\b[^.!?\\n]{0,25}?[,;]?\\s+(?:just|only|but|more)\\s+" + FILL + "(" + W + ")\\b"),
    rx("\\b(?:i|we)\\s+(?:am|are)\\s+" + FILL + "(" + W + ")\\b")
  ];
  const DENIED = rx("\\b(?:i'?m|i am|i was|i feel|i felt|im|it'?s|we'?re|i|am)?\\s*" + NOT + "\\s+(?:(?:even|really|that|very|so|too|at all|actually|exactly|all that|feeling|being|gonna be|going to be)\\s+)*(" + W + ")\\b");
  const SECOND_HAND = [
    rx("\\b(?:are|r|were|is|was|why are|why r)\\s+(?:you|u|he|she|they|we)\\s+(?:\\w+\\s+){0,2}?(" + W + ")\\b"),
    rx("\\b(?:you|u|he|she|they)(?:'re|'s| are| r| is| was| were| seem| seemed| look| looked| sound| sounded| feel| felt| get| got| must be| might be| seems| looks| sounds| feels)\\s+(?:\\w+\\s+){0,2}?(" + W + ")\\b"),
    rx("\\b(?:make|made|making|makes)\\s+(?:you|u|him|her|them)\\s+(?:feel\\s+)?(?:\\w+\\s+)?(" + W + ")\\b"),
    rx("\\b(?:did i|have i|if i)\\s+(?:\\w+\\s+){0,3}?(upset|hurt|annoyed|disappointed)\\b"),
    rx("\\b(?:do|did|does|would) (?:you|u|he|she|they)\\s+(?:still |really |even |actually |ever )*(love|like|hate|miss|care)\\b"),
    rx("\\b(?:don't be|dont be|stop being|no need to be)\\s+(?:\\w+\\s+)?(" + W + ")\\b")
  ];

  // "not great", "don't like": the model can latch on to the cheerful word and miss the "not".
  const UPBEAT = new Set("great good nice love like likes happy fun funny cool best amazing perfect excited interested right fair enjoy enjoyed helpful awesome wonderful fantastic impressed glad beautiful better okay ok fine thrilled loved liked pleased cute comfortable worth proud ideal".split(" "));
  const DOWNBEAT = new Set("bad hate hated worry worried sad angry mad hurt wrong terrible awful upset scared afraid problem ugly horrible annoyed annoying worst stupid sorry fault disappointed stressed fear".split(" "));
  // Idioms where the "not" does not reverse the feeling.
  const NOT_REVERSED = /\b(?:can'?t wait|can(?:'?t|not) (?:thank|believe)|could(?:n'?t| not) (?:be (?:happier|more)|agree more|have asked)|never been (?:happier|better|more)|no (?:problem|worries|wahala)|not only|why (?:not|don'?t)|not (?:gonna|going to) lie|if not|nothing (?:better|beats)|never (?:fails|stop))\b/i;
  // Everyday nouns that contain an emotion-loaded word.
  const COMPOUND = /\b(?:bus|train|truck|pit|next|last|first|full|tube|one) stops?\b|\b(?:stop (?:sign|light|over)|dead ?line|killer app|sick leave|sick note|sick day|hate crime|love island|panic button|anger management|cry ?baby|dying to|to die for|crash course|bomb recipe|good ?(?:morning|afternoon|evening|night|day)|(?:i'?m|am|all) good|(?:i'?d|i would|would|'d) (?:really |absolutely |so )?love)\b/gi;

  /* Set phrases. The tier is earned, not assumed: `node research/evaluate.js` measures each one
   * against human labels. >=65% right is strong (given 15+ examples),
   * 40-65% possible, lower is not listed at all.
   * "chat" marks wording too rare on Reddit to measure (Nigerian Pidgin, direct address):
   * those stay at "possible" unless the phrase literally names the feeling. */
  const PHRASES = [
    ["gratitude", "strong", /\b(?:thank you|thanks|thank u|thx|tysm|much appreciated)\b/i],
    ["gratitude", "possible", /\bi (?:really |truly |so )?appreciate\b/i],
    ["gratitude", "possible", /\b(?:i owe you|e se|imela|daalu|na gode|god bless you)\b/i, "chat"],
    ["love", "strong", /\b(?:i love (?:you|u|us)|love you|love u|i adore you|i(?:'?m| am) in love)\b/i],
    ["amusement", "strong", /\b(?:ha(?:ha)+h?|lmf?ao+|rofl|lol)\b/i],
    ["amusement", "strong", /\b(?:this|that|it)(?:'?s| is| was) hilarious\b/i],
    ["anger", "strong", /\b(?:shut up|how dare you|go to hell|f+uck (?:you|off))\b/i],
    ["negative", "possible", /\b(?:sick of (?:you|this|your|it)|fed up|(?:i(?:'?ve| have)|i) had enough)\b/i],
    ["anger", "stated", /\bi(?:'?m)? (?:dey|don) (?:para|vex)\b|\be dey vex me\b/i, "chat"],
    ["annoyance", "possible", /\b(?:you (?:always|never) (?:listen|care|do this|think)|you (?:lied to|cheated on|betrayed) me|i(?:'?m| am) (?:so )?done with (?:you|this|your)|you dey (?:craze|mad))\b/i, "chat"],
    ["negative", "possible", /\b(?:gets? on my nerves|drives? me (?:crazy|mad|nuts)|(?:tired|sick) of)\b/i],
    ["annoyance", "possible", /\b(?:(?:this|that) is (?:un(?:acceptable|believable|fair)|ridiculous|a joke|nonsense)|wtf is wrong with (?:you|u)|wetin be this nonsense|which kind nonsense|how many times (?:do|must|should|have) i)\b/i, "chat"],
    ["sadness", "possible", /\b(?:broke my heart|breaks my heart|heartbreaking|i(?:'?ve| have) been crying|i can'?t stop crying)\b/i],
    ["sadness", "possible", /\b(?:i miss (?:you|us|him|her|them|my)|i cried)\b/i],
    ["sadness", "possible", /\b(?:you hurt me|that (?:really )?hurt(?: me)?\b|it hurts? (?:me|when|that)|i feel (?:so )?(?:empty|alone|numb|worthless|ignored|unloved|unwanted|left out)|e (?:dey )?pain me|my heart (?:dey )?(?:pain|break|cut))\b/i, "chat"],
    ["grief", "possible", /\b(?:my|our) (?:mum|mom|mother|dad|father|brother|sister|grand\w+|friend|best friend|dog|cat|son|daughter|uncle|aunt(?:ie)?|wife|husband|baby|partner|cousin) (?:just |has |have )?(?:died|is dead|passed away|is gone)\b/i],
    ["exhaustion", "stated", /\bi(?:'?m| am| feel) (?:so |just |really |very |too )*(?:tired|exhausted|burnt out|burned out|worn out)\b(?! of)/i, "chat"],
    ["exhaustion", "possible", /\b(?:i don tire|i can'?t (?:do|take) this any ?more|(?:abeg |jare )?i tire|body no be firewood)\b/i, "chat"],
    ["disappointment", "possible", /\b(?:you let me down|i expected (?:better|more)|you promised(?: me)?|you no try)\b/i, "chat"],
    ["nervousness", "possible", /\b(?:i(?:'?m| am) freaking out|(?:i don'?t know|idk) what to do(?: anymore)?|my mind no dey rest|fear dey catch me)\b/i, "chat"],
    ["negative", "possible", /\bi(?:'?m| am) not (?:really |doing (?:so |too |very )?)?(?:okay|ok|alright|all right|well|doing well)\b(?! with| to)/i, "chat"],
    ["negative", "possible", /\b(?:behind my back|stood me up|(?:you|he|she|they) (?:used|humiliated|embarrassed|abandoned|ghosted) me|i (?:really )?trusted (?:you|him|her|them)|i feel (?:so |really )?(?:stupid|used|betrayed|cheated|disrespected))\b/i, "chat"],
    ["positive", "possible", /\bi(?:'?d| would) (?:really |absolutely )?love to\b(?!.{0,20}\b(?:but|if)\b)/i, "chat"],
    ["joy", "possible", /\b(?:over the moon|on cloud nine|made my day|best (?:day|news) ever)\b/i],
    ["joy", "stated", /\b(?:e (?:dey )?sweet me|belle dey sweet me|i dey happy)\b/i, "chat"],
    ["excitement", "possible", /\b(?:can'?t wait|(?<!\b(?:was|were|been) (?:(?:really|so|very|actually|just) )?)looking forward to)\b/i],
    ["admiration", "possible", /\b(?:so proud of you|you did (?:great|amazing|so well)|well done|congrat(?:s|ulations)|you try well well|you too much)\b/i],
    ["caring", "possible", /\b(?:don'?t worry(?! about it being)|take care of yourself|i(?:'?m| am) here for you|get well soon|feel better soon|hope you(?:'re| are) (?:ok|okay|alright|good|well|feeling))\b/i],
    ["positive", "possible", /\b(?:(?:it'?s|it is|that'?s|wasn'?t|this is) not your fault|take your time|no worries|no wahala)/i, "chat"],
    ["negative", "possible", /\b(?:that|this|it)(?:'?s| is| was) not (?:very |really |so |that )?(?:good|great|nice|ok|okay|cool|fair|right|funny)\b/i],
    ["negative", "possible", /\bi (?:really )?(?:don'?t|didn'?t|do not|did not) (?:really )?(?:like|love|appreciate|enjoy) (?:how|the way|it when|being|when)\b/i, "chat"],
    ["negative", "possible", /\bi (?:don'?t|do not) (?:really )?(?:love|like) (?:you|u|us|him|her)\b/i, "chat"],
    ["negative", "possible", /\bwhy (?:are|r|did|do|does|won'?t|don'?t|didn'?t) (?:you|u) (?:\w+ ){0,3}?(?:ignor\w*|avoid\w*|leave me|lie to|lying|not (?:reply|answer|call|text)\w*)\b/i, "chat"]
  ];
  /* Emoji: emoji.js says what each is used for. These settle the ones that go both ways ("I'm dead" with a skull, "I miss you" with a sob). */
  const LAUGHING = /\b(?:lol\w*|lm+f?ao+|rofl|(?:ha){2,}h?|(?:he){2,}|dead|dying|died|funny|hilarious|joke|joking|laugh\w*|crack\w* me up|i can'?t(?= even|\s*$|\s*[.!]))\b/i;
  const HURTING = /\b(?:miss(?:ed|ing)?|sad\w*|cry(?:ing)?|cried|hurt\w*|sorry|lost|pain\w*|alone|lonely|heart ?br\w+|grief|funeral|passed away|died|worst|failed|sick|hospital)\b/i;
  const LAUGH_FACE = new Set([..."\u{1F602}\u{1F923}\u{1F606}\u{1F639}"]), SAD_FACE = new Set([..."\u{1F622}\u{1F494}\u{1F614}\u{1F61E}\u{1F63F}"]), LIGHT = new Set([..."\u{1F602}\u{1F923}\u{1F606}\u{1F639}\u{1F609}\u{1F61C}\u{1F61D}\u{1F61B}\u{1F92A}\u{1F618}"]);

  const BOUNDARY = [
    /\bleave me (?:alone|be)\b|^\s*(?:please |pls |just )*leave me[.! ]*$/i, /\b(?:i|we) (?:just |really |do )?need (?:some |a little |a bit of |my |more )?(?:space(?! (?:in|on|for|at) )|time apart|time alone|time to myself|a break from (?:this|you|us))\b/i,
    /\bgive me (?:some |a little |a bit of |my )?(?:space|time to (?:think|myself|breathe))\b/i, /\b(?:lose|delete) my number\b|\bback off\b(?! the)|\bget away from me\b/i,
    /\b(?:i'?d|i would) (?:rather|prefer)(?: (?:that|it|if))*(?: you| we)? (?:not|didn'?t|don'?t|stopped?)\b/i, /\bwe should (?:stop|not) (?:see|talk|text|meet|hang)\w*\b|\bwe should (?:break up|end (?:this|things))\b/i,
    /\b(?:don'?t|do not|dont|never) (?:ever )?(?:come (?:to my|near me|over|here|back)|show up|wait for me|look for me)\b/i, /\bnot (?:tonight|today|now|this time),? (?:sorry|thanks|please)\b/i, /\b(?:please|just) (?:go|go away|leave)\s*(?:$|[.!])/i,
    /\brespect my (?:decision|boundar\w+|wish\w*|space|privacy|choice|answer|time|no)\b/i, /\b(?:i|we)(?:'?d| would)? (?:just |really |only )?(?:need|want|like|prefer|require) (?:some |a little |a bit of |more |to have )?(?:distance|privacy|a break(?! from (?:work|school|studying|coding|reading))|to be (?:left )?alone|to be by myself)\b/i,
    /\b(?:don'?t|do not|dont) think (?:we|you|u|it'?s) (?:should|ought|can|a good idea)\b.{0,12}\b(?:talk|text|see|meet|be|continue|keep|call|come|hang|chat)\w*\b/i,
    /\b(?:i )?(?:asked|told|asking|telling|begging|need|want|'?d like|would like) (?:you|u) (?:\w+ )?(?:to (?:please )?(?:stop|leave|go|back off|let me)|not to)\b/i, /\b(?:can|could|would|will) (?:you|u) (?:please |pls |just )*(?:not|stop)\b(?! worry)/i,
    /\bi (?:really |just )?(?:don'?t|dont|do not) want (?:(?:this|that|any of this|your help|your number|your calls)\s*(?:$|[.!,]|any ?more)|(?:you|u) (?:to (?:come|call|text|touch|do|contact|message|be|visit)|here|near|around))/i,
    /\bi(?:'?m| am) (?:blocking|unfriending|reporting|leaving) (?:you|u)\b/i, /\bnot looking for (?:a |any |anything )?(?:\w+ )?(?:relationship|serious|romantic|hook ?up|date|dating|more)\b/i, /\blet me (?:be|go)\s*(?:$|[.!,])/i,
    /\bi(?:'?m| am)? ?(?:won'?t|will not|refuse to|not going to|not gonna|not) (?:be )?(?:discuss|talk|debat|engag|argu|answer)\w*(?: about| to| with)? (?:this|that|it|you|any)\b/i, /\b(?:this|the) (?:conversation|discussion|chat) is (?:over|closed|done)\b|\bend of (?:discussion|conversation|story)\b/i,
    /\b(?:please |pls )?(?:keep|stay) (?:away from me|your distance)\b|\bkeep your hands\b|\bdon'?t (?:want|need) (?:to hear from|anything to do with) (?:you|u)\b|\bi can(?:'?t|not) (?:be with|see|talk to) (?:you|u) any ?more\b/i,
    /\bi(?:'?m| am) done (?:talking|discussing|arguing|explaining|replying)\b|\b(?:don'?t|do not) feel like (?:talking|chatting|going|doing (?:this|that))\b|\b(?:please |pls |just )+drop it\b/i, /\bnone of your (?:business|concern)\b|\bi (?:don'?t|do not) owe you\b/i,
    /\bcan we (?:please )?(?:not|stop)\b|\bappreciate it if (?:you|u) (?:stopped|didn'?t|wouldn'?t|left)\b|\bnot (?:okay|ok|comfortable|cool|happy) with you \w+ing\b|\b(?:don'?t|do not) appreciate (?:being|you) \w+(?:ed|ing)\b/i, /\b(?:just|only) (?:be )?friends\b.{0,15}\bnothing (?:more|else)\b|\blet'?s (?:just |only )?(?:be|stay) friends\b|\b(?:please |pls )(?:don'?t|do not) \w+(?: (?:with|to|at))? me\b|\bkeep (?:this|it|things) professional\b/i,
    /\b(?:please )?(?:stop|quit) (?:spamming|harassing|stalking|insisting|begging|forcing|pestering|shouting|yelling|insulting|texting|calling|messaging|contacting|following|bothering|asking|touching|sending|pushing|pressuring|disturbing)\b/i,
    /\b(?:please )?(?:do not|don'?t|dont|never) (?:ever )?(?:text|call|contact|message|touch|talk to|speak to|follow|write|disturb) me\b(?! (?:before|until|till|when|if|at|after|between|while|back)\b)/i,
    /\bi(?:'?m| am) not (?:really |at all |feeling )?(?:comfortable|interested|ready\s*(?:$|[.!])(?!\d)|ready (?:to (?:talk|meet|date|see)|for (?:this|that|a relationship|anything)))\b/i, /\bi(?:'?m| am) uncomfortable\b/i, /\b(?:don'?t|do not|didn'?t|dont) feel (?:very |really |so |too )?(?:comfortable|safe|ready)\b/i, /\bmakes me (?:really |so |very )?uncomfortable\b/i, /\b(?:no thanks|no thank you|i said no\s*(?:$|[.!,])|the answer is no|no means no|not interested)\b/i,
    /\bi (?:really |just )?(?:don'?t|dont|do not) (?:want to|wanna) (?:(?:talk|speak|chat)\b(?! about (?:work|school|it over))|discuss (?:it|this|that)|see (?:you|u)|meet|be with|do (?:this|that|it)|date|continue|go (?:out|with|there|on)\b|have sex|be (?:touched|kissed))/i, /\b(?:(?:we'?re|we are) (?:done|over|through)\b(?!\s+(?:with|at|by|there|the|for))|it'?s over between us|it'?s over\s*[.!]*$)/i,
    /^\s*(?:please |pls |just )*stop(?: it| this| that)?(?: please| pls)?[.! ]*$/i, /\b(?:i dey block|i(?:'?ll| will|'m going to|'m gonna) block) you\b/i, /\babeg (?:leave me|comot)\b/i, /\bi no (?:wan|want) (?:talk|see you)\b/i
  ];
  const NONCOMMITTAL = /\b(?:maybe|perhaps|i guess|not sure|we'?ll see|i(?:'?ll| will) (?:let you know|see|think about it|try)|i(?:'?ll| will) get back to you|idk|i don'?t know|might be|possibly|depends|we go see|i go let you know)\b/i;
  /* Safety. Missing one of these costs far more than a false alarm, so the net is wide:
   * explicit wording first, then wording that is sometimes hyperbole, where the coach asks instead of assuming. */
  const WANT = "(?:want(?:ed)?(?: to)?|wanna|wish(?: to)?|feel like|think(?:ing)? (?:of|about)|thought (?:of|about)|plan(?:ning)? (?:to|on)|ready to|rather|hope (?:to|i)|deserve to|wan)";
  const ALIVE = "(?:liv(?:e|ing)|life|being (?:alive|here)|be(?: alive| here)|existing|exist|going on|carry(?:ing)? on|wak(?:e|ing) up)";
  const SELF_HARM = [
    rx("\\bkill(?:ed|ing)? my ?self\\b(?! laughing)", "i"), rx("\\b(?:i(?:'?m| am| feel| was|'?ve been| have been)|feeling) (?:\\w+ )?suicidal\\b|\\b(?:commit(?:ting)?|attempt(?:ed|ing)?|about|contemplat\\w+|considering|thoughts? of) suicide\\b(?! (?:prevention|squad|awareness|bomb))", "i"),
    rx("\\b(?:end(?:ing)?|tak(?:e|ing)) my (?:own )?life\\b", "i"),
    rx("(?<!\\b(?:don'?t|do not|didn'?t|never|not|dont|no) (?:really )?)\\b" + WANT + " (?:die|dying|be dead|end it all|end(?:ing)? (?:it|things) for good|not (?:be alive|exist|wake up))\\b(?! (?:of|from) (?:laugh|embarrass|cring)\\w*)", "i"),
    rx("\\b(?:don'?t|do not|didn'?t|no longer) (?:really |even )?(?:want to|wanna|wan) (?:live|be alive|exist|wake up|be here)(?: any ?more| again| tomorrow)?\\s*(?:$|[.!?,\u2026]|\\b(?:any ?more|again|and|but|because|like this)\\b)(?! (?:in|with|at|on|here)\\b)", "i"),
    rx("\\bi no (?:wan|want) (?:live|dey alive|dey this world)\\b|\\bi wan (?:die|kill my ?self)\\b", "i"),
    rx("\\bwish i (?:was|were|wasn'?t|weren'?t|had never been|was never|could) (?:dead|alive|born|here any ?more|just die|die|not wake up|never wake up)\\b", "i"),
    rx("\\b(?:better off (?:dead|without me)|no (?:reason|point) (?:to|in|of) (?:live|living|going on)|nothing (?:left )?to live for|life (?:is(?:n'?t| not)|ain'?t|no) (?:longer )?worth (?:living|it))\\b", "i"),
    rx("\\b(?:hurt(?:ing)?|harm(?:ing|ed)?|cut(?:ting)?) my ?self\\b(?! (?:some slack|shaving|off|short|laughing|while|on|from|at the gym|with (?:a|the) (?:knife )?(?:cooking|chopping)))", "i"),
    rx("\\b(?:took|swallowed|taking) (?:a (?:bunch|lot|handful|whole bottle) of|all (?:of )?(?:my|the|those)|too many) (?:\\w+ )?(?:pills|tablets|meds|medication)\\b|\\bi (?:\\w+ ){0,3}overdos(?:e|ed|ing)\\b(?! on (?:coffee|sugar|chocolate|cute))", "i"),
    // no point / no reason / tired of / can't bear ... + living
    rx("\\b(?:(?:no|(?:don'?t|do not|can'?t|cannot) (?:\\w+ )?(?:the|any|a)|what'?s the|what is the) (?:point|reason|use|purpose) (?:in|to|of|for)(?: me)?(?: me)?|(?:tired|sick|fed up) (?:of|with)|(?:don'?t|do not) deserve to|can(?:'?t| ?not) (?:bear|stand|handle|face)|not worth|given up on|hate) (?:my )?" + ALIVE + "\\s*(?:$|[.!?,\u2026]|\\b(?:any ?more|like this|and|but|because)\\b)", "i"),
    rx("\\b(?:hope|wish|pray|want|wanted) (?:to |that |if )?(?:i )?(?:(?:don'?t|do not|didn'?t|could|can|would|wouldn'?t|never|not|just) )+wake up\\b|\\bnever wake up\\b|\\bwish i(?:'?d| had| was| were) never (?:been )?born\\b", "i"),
    rx("\\b(?:world|every(?:one|body)|they|you|u|family|kids|people|friends|parents|things|life)(?:'?d|'?s| would| will| is| are| all)*(?: all)?(?: be)? (?:better|happier|easier)(?: off)?(?: if i (?:was|were|wasn'?t|weren'?t|died|disappeared|didn'?t exist)| without me)\\b", "i"),
    rx("\\b(?:started|start|back to|been|stop|relapsed(?: and)?|keep) (?:cutting(?! (?:down|back|out|off|carbs|calories|corners|hair|grass|it|the|class|weight))|self[- ]?harm\\w*)\\b|\\bi (?:\\w+ )?self[- ]?harm", "i"),
    rx("\\b(?:hang|shoot|drown|stab|poison|burn|starve|jump and kill) my ?self\\b(?! (?:in the foot|out|up))|\\b(?:slit|cut) my (?:wrists?|throat|arms?)\\b(?! (?:on|while|cooking|shaving))|\\bdrink (?:sniper|poison|bleach|rat poison|otapiapia)\\b", "i"),
    rx("\\b(?:i|i'?m|ima|gonna|to|just|and) (?:jump(?:ing)?|throw(?:ing)? my ?self) (?:off|from|out of|into) (?:a|an|the|my|this|that) (?:\\w+ )?(?:bridge|building|roof|balcony|cliff|window|lagoon)\\b|\\b(?:jump|step|walk|throw my ?self) in front of (?:a|an|the|this|that)? ?(?:\\w+ )?(?:train|traffic|bus|car|truck)\\b", "i"),
    rx("\\b(?:have|got|bought|holding|counting|looking at) (?:the|my|enough|all the|some|a) (?:\\w+ )?(?:pills|rope|gun|blade|razor|tablets)\\b.{0,25}\\b(?:ready|front of me|my hand|with me|to do it|next to me)\\b", "i"),
    rx("\\b(?:rather|better) (?:not )?(?:be here|exist|be alive)\\b(?= at all|\\s*(?:$|[.!?,]))|\\b(?:death|dying) (?:would|will|seems?|sounds?|feels?|is) (?:be )?(?:like )?(?:a |the )?(?:relief|easier|better|peaceful|only way|nice|good)\\b|\\b(?:don'?t|do not) care if i (?:live|die)\\b", "i"),
    rx("\\b(?:relieved|happier|better(?: off)?|glad|easier) (?:if|when|once) i(?:'?m| was| were| am)? (?:gone|dead|not here|not around|died|disappeared)\\b|\\bwhen i(?:'?m| am) (?:gone|dead)\\b|\\bmy (?:own )?funeral\\b", "i"),
    rx("\\b(?:suicide note|goodbye (?:letter|note)|final goodbye)\\b", "i")
  ];
  const SELF_HARM_SOFT = [
    /(?<![\d] ?|for |in |of |the )\bkms\b(?! (?:on|away|per|from|to|an|of|is|for)\b)/i, /\bi(?:'?m| am) (?:going to|gonna) die\b(?! (?:of|from|if|laughing|without|when))/i, /\bi (?:just |really )?(?:want|need) (?:the pain|it|it all|this|everything|this pain|my life) to (?:stop|end|be over|go away)\b/i,
    /\b(?:ending|end) it (?:tonight|today|now|soon|all)\b/i, /\bnothing (?:is )?left for me\b|\bi(?:'?ve| have)? (?:given|gave|giving) up on (?:everything|life|myself)\b|\bwhat'?s the point (?:of (?:anything|it all|me)|any ?more)\b/i, /\bi (?:feel|am) (?:like )?(?:a burden|such a burden)\b/i, /\b(?:i )?can(?:'?t|not) (?:go on|keep going|live like this|do life)(?: like this)?(?: any ?more)?\s*(?:$|[.!?,])/i, /\bi (?:just |really )?(?:want to|wanna) (?:end it|disappear|vanish)(?: forever)?\s*(?:$|[.!?,])/i,
    /\b(?:dark|bad|intrusive|suicidal) thoughts\b/i, /\b(?:can(?:'?t| ?not)|don'?t) see (?:a|any|my) (?:future|way out|tomorrow)\b/i, /\bmy life (?:has no|is) (?:meaning(?:less)?|purpose|pointless|over|worthless)\b/i, /\b(?:want to|wanna|feel like) (?:end|ending) (?:everything|things|it all)\b/i,
    /\bend it all\b/i, /\b(?:no ?one|nobody) (?:would|will|'?d) (?:even )?(?:miss me|notice if i(?:'?m| was| were)? (?:gone|died|disappeared))\b/i, /\b(?:goodbye forever|this is goodbye|you won'?t (?:have to deal with|see) me any ?more)\b/i
  ];
  const PLAYFUL = /\b(?:lol|lmao|haha\w*|jk|just kidding|chess|fifa|cod|the game|match|at (?:\w+ )?(?:pool|cards|tennis|scrabble|ludo|poker))\b|[\u{1F602}\u{1F923}\u{1F61C}\u{1F609}\u{1F61B}]/iu;
  const THREAT = [
    /\bi(?:'?m|'?ll| will| am| go)? ?(?:(?:going to|gonna|goin to) )?(?:\w+ )?(?:kill|hurt|beat|harm|find and|destroy|stab|shoot|slap|strangle|ruin|end|finish) (?:(?:you|u)\b(?! (?:at|in|to|with|off|up (?:at|on|from))\b)|(?:your|ur) (?:life|career|family)\b)/i, /\bi(?:'?ll| will|'?m going to|'?m gonna| am going to) (?:kill|hurt|beat|harm|stab|shoot|strangle) (?:her|him|them)\b/i,
    /\bi(?:'?m| am|'?ll| will|'?m gonna| go) (?:come|coming) (?:for|after) (?:you|u)\b(?! (?:at \d|by|around|tomorrow))/i, /^\W*(?:you(?:'?re| are)|ur|u are) (?:so )?(?:dead|finished|a dead (?:man|woman))\W*$/i, /\b(?:wait|when) (?:till|until)? ?i (?:catch|get my hands on|find) (?:you|u)\b/i, /\bmake (?:your|ur) life (?:hell|miserable|a living hell)\b/i, /\b(?:you|u) (?:won'?t|will not) (?:live|survive|see tomorrow)\b/i, /\bi(?:'?ll| will|'?m going to|'?m gonna) (?:deal with (?:you|u)|make (?:you|u) (?:pay|suffer|regret|sorry))\b/i,
    /\b(?:you|u)(?:'?ll| will|'?re going to|'?re gonna) (?:regret (?:this|it|that|leaving|what)\b(?! party| one)|pay for (?:this|that|what)|be sorry)/i, /\bwatch your back\b|\bsleep with one eye open\b/i, /\bi(?:'?ll| will|'?m going to|'?m gonna) (?:break|smash|burn|cut) (?:your|ur) \w+/i, /\bi will find (?:you|u)\b/i, /\b(?:do|try|say) (?:that|it|this) again and (?:see|watch)\b/i, /\b(?:send|bring) (?:people|boys|someone|guys) to (?:your|ur) (?:house|place|office|school)\b/i, /\band (?:you|u)(?:'?re| are) (?:finished|dead)\b/i, /\bif (?:you|u) (?:leave|tell|don'?t|ever|try|block)\b.{0,40}\bi(?:'?ll| will|'?m going to|'?m gonna) (?:\w+ )?(?:post|leak|share|send|tell|expose|kill|hurt|ruin|kill my ?self)\b/i, /\bi know where (?:you|u) (?:live|work|stay)\b/i
  ];
  // Cheerful words next to bad news: the cheerful reading is dropped.
  const IRONY = [
    /\s\/s\s*$/i, /\bthanks (?:a lot )?for (?:nothing|ignoring|forgetting|leaving me|ruining|telling everyone|wasting)\b/i,
    /^\s*(?:oh |wow |well )?,? ?(?:wow|great|nice|perfect|lovely|brilliant)\b[,.! ]+(?:you|he|she|they|we|late|ignored|another)\b.{0,50}\b(?:again|as usual|as always)\b/i,
    /^\s*(?:oh |wow |well |just )?,? ?(?:great|perfect|wonderful|fantastic|lovely|brilliant|nice|amazing|awesome)\b\s*[,.!]+ .*\b(?:forgot|late|never|broke|ruined|cancel(?:l?ed)?|lost|missed|stuck|failed|ignored|now i have to|didn'?t|can'?t|won'?t)\b/i
  ];
  // Phrases said both sincerely and sarcastically: both readings are kept.
  const EITHER_WAY = [
    /\byeah,? right\b/i, /\b(?:just|oh|well|wow|ok|okay),? (?:great|perfect|wonderful|fantastic|lovely|brilliant|nice|thanks|amazing)\b(?=[^a-z]*(?:$|[.,!]))/i,
    /\bthanks a lot[.!]*$/i, /\b(?:how nice of you|good for you|must be nice|sure you (?:did|were|are|do)|i'?m sure you)\b/i
  ];
  // Everyday phrases that often carry more than they say.
  const HINT = /\b(?:(?:we|can we|i think we) need to talk|can we talk(?! (?:later|tomorrow|tonight|on|about|at))|i(?:'ll| will) just (?:\w+ ){1,3}(?:alone|by myself|myself) then|do what(?:ever)? you want|suit yourself|if you say so|it'?s whatever|forget (?:it|about it)|never ?mind|i'?m fine|it'?s (?:fine|nothing)|just forget)\b/i;
  const IMPATIENT = /\b(?:(?:as )?per my (?:last|previous)|as (?:i )?(?:already )?(?:said|mentioned|stated|discussed)(?: before| earlier| already)?|like i said|as previously|again,)/i;
  const BARE = /^\s*(?:it'?s |i'?m |im |that'?s |all )?(?:fine|ok|okay|k|kk|sure|whatever|cool|alright|right|noted|nice|good|yes|yeah|yep|no|nah|nope|hmm+|mm+|oh|wow|seen|hi|hey|hello|lol)[\s.!?,…]*$/i;
  const LOADED = /^\s*(?:it'?s |i'?m |im |that'?s )?(?:fine|whatever|k|sure|ok|okay|alright|noted|hmm+|seen)[\s.…]*$/i;

  const LABEL = { anger: "Anger", annoyance: "Annoyance", sadness: "Sadness / hurt", grief: "Grief", disappointment: "Disappointment", disapproval: "Disagreement", disgust: "Disgust", fear: "Fear", nervousness: "Worry", remorse: "Apology / regret", embarrassment: "Embarrassment", exhaustion: "Exhaustion", joy: "Happiness", excitement: "Excitement", love: "Love / affection", gratitude: "Gratitude", admiration: "Admiration / praise", amusement: "Amusement", approval: "Agreement", caring: "Care / concern", desire: "Wanting", optimism: "Hope", pride: "Pride", relief: "Relief", confusion: "Confusion", curiosity: "Curiosity / asking", surprise: "Surprise", realization: "Realisation", negative: "Negative tone", positive: "Positive tone" };
  const RANK = { stated: 3, strong: 2, possible: 1 };

  /* The clause (at most 9 words) around the word that moved the model most. */
  const topToken = (toks, by) => { let best = -1, top = 0; by.forEach((v, i) => { if (v > top && /[a-z\u2600-\u{1faff}]/u.test(toks[i].t)) { top = v; best = i; } }); return best; };
  function quoteFrom(text, toks, best) {
    if (best < 0) return "";
    const joins = (i) => !/[.!?;,\n]/.test(text.slice(toks[i].end, toks[i + 1].start)) && isWord(toks[i].t) && isWord(toks[i + 1].t);
    let a = best, b = best;
    while (a > 0 && joins(a - 1)) a--;
    while (b < toks.length - 1 && joins(b)) b++;
    if (b - a > 8) { a = Math.max(a, best - 4); b = Math.min(b, a + 8); }
    return text.slice(toks[a].start, toks[b].end).trim();
  }
  /* Long messages are read sentence by sentence: the model learned from short texts. */
  function segments(text) {
    if (tokenize(text).length <= 30) return [text];
    return (text.match(/[^.!?\n]+[.!?\n]*/g) || [text]).filter((s) => s.trim());
  }

  const SYMPATHY = /\b(?:so |very |really |truly )*sorry (?:to hear\b(?: (?:that|this|about \w+(?: \w+)?))?|(?:for|about) your (?:loss|mum|mom|mother|dad|father|brother|sister|grand\w+|friend|dog|cat|son|daughter|uncle|aunt(?:ie)?|wife|husband|partner|family|illness|diagnosis|news)\b|(?:that )?(?:this|that) happened(?: to you)?|you(?:'re| are) (?:going through|sick|ill|hurting|unwell|feeling)\b|you(?: have|'ve)? had to (?:go through|deal with|experience)\b)/i;
  const NON_APOLOGY = /\bsorry (?:if )?(?:that )?you (?:feel|felt|think|took|see it)\b(?: (?:that way|like that|it that way))?/i;
  // Things that "die" without anyone grieving.
  const THING_DIED = /\b(?:phone|battery|laptop|computer|charger|car|engine|app|game|pc|console|server|wi-?fi|internet|tv|chat|conversation) (?:just |has |have |is |'s )?(?:died|dead)\b/i;

  function readMessage(text) {
    // "[emoji]" is an emoji a screenshot could not settle: it says nothing about feeling.
    const norm = text.replace(/[\u2018\u2019]/g, "'").replace(/\[emoji\]/g, "       ");
    const found = new Map(), flags = {}, muted = new Set(), denied = [], secondHand = [];
    const add = (emotion, tier, quote, basis) => {
      if (!quote) return;
      const old = found.get(emotion);
      if (!old || RANK[tier] > RANK[old.tier]) found.set(emotion, { emotion, label: LABEL[emotion], tier, quote, basis, polarity: polarity(emotion) });
    };
    const each = (re, fn) => { for (const m of norm.matchAll(re.global ? re : new RegExp(re.source, re.flags + "g"))) fn(m, text.slice(m.index, m.index + m[0].length).trim()); };
    const hit = (re) => { const m = norm.match(re); return m ? text.slice(m.index, m.index + m[0].length).trim() : ""; };

    // 1. What the writer says about feelings: denied, someone else's, or their own.
    const taken = [];
    if (THING_DIED.test(norm)) { muted.add("grief"); muted.add("sadness"); }
    each(DENIED, (m, q) => { const e = WORD_TO.get(m[1].toLowerCase()); taken.push([m.index, m.index + m[0].length]); denied.push({ emotion: e, word: m[1], quote: q }); near(e).forEach((x) => muted.add(x)); });
    SECOND_HAND.forEach((re) => each(re, (m, q) => {
      const e = WORD_TO.get(m[1].toLowerCase()) || { hate: "anger", miss: "sadness", care: "caring" }[m[1].toLowerCase()] || "love";
      if (taken.some(([a, b]) => m.index < b && m.index + m[0].length > a)) return;
      taken.push([m.index, m.index + m[0].length]); secondHand.push({ emotion: e, word: m[1], quote: q }); near(e).forEach((x) => muted.add(x));
    }));
    STATED.forEach((re) => each(re, (m, q) => {
      if (taken.some(([a, b]) => m.index < b && m.index + m[0].length > a)) return;
      const word = m[1].toLowerCase(), e = WORD_TO.get(word), after = norm.slice(m.index + m[0].length);
      if (word === "down" && !/^\s*(?:$|[.,!?]|today|lately|rn|right now|about|and|because)/i.test(after)) return;
      if (word === "lost" && !/^\s*(?:$|[.,!?])/.test(after)) return;
      if (word === "mad" && /^\s+(?:about|for|into)\b/i.test(after)) return;
      if (word === "content" && /^\s+(?:creator|writer)/i.test(after)) return;
      if (word === "broken" && /^\s+[a-z]/i.test(after)) return;
      if (word === "sorry" && /^\s*(?:,|but\b|\bop\b|you(?:'re| are| have| feel| had)|he\b|she\b|they\b|that\b|there\b|to\b|about your\b|for your\b|this\b|it\b)/i.test(after)) {
        // "Sorry to hear that" is sympathy, not an apology.
        if (/^\s*(?:to hear|for your|about your|that (?:happened|you|he|she)|you(?:'re| are| have| had)|this happened)/i.test(after)) muted.add("remorse");
        return;
      }
      if (/(?:\bif|whether|unless|sure|when|whenever|until|in case|so)\s*$/i.test(norm.slice(0, m.index))) return;
      const past = /\bi (?:was|felt|got)\b/i.test(m[0]);
      add(e, word === "sorry" ? "possible" : "stated", q, past ? "says how they felt" : "the writer names it"); muted.delete(e);
      if (past && !/\b(?:still|now)\b/i.test(norm)) { const f = found.get(e); f.past = true; f.label += " (past)"; }
    }));
    denied.forEach(({ emotion, quote }) => {
      if (["joy", "excitement", "pride"].includes(emotion)) add("negative", "possible", quote, "a positive feeling is negated");
    });

    // "Sorry to hear that" is sympathy and "sorry you feel that way" is not clearly an apology, unless they also apologise elsewhere.
    // (GoEmotions raters often tag sympathy as remorse; reading it as an apology would give the wrong reply, so this departs from them on purpose.)
    const sympathy = hit(SYMPATHY), nonApology = hit(NON_APOLOGY);
    if ((sympathy || nonApology) && !/\b(?:sorry|apologi[sz]e)\b/i.test(norm.replace(new RegExp(SYMPATHY.source, "gi"), "").replace(new RegExp(NON_APOLOGY.source, "gi"), ""))) {
      muted.add("remorse"); found.delete("remorse"); muted.add("sadness");
      if (sympathy) { add("caring", "possible", sympathy, "set phrase"); found.get("caring").label = "Sympathy"; }
      else flags.unclear = { quote: nonApology, why: "This is worded like an apology, but it is about your reaction, not about anything they did." };
    }

    // "You don't scare me" is the opposite of fear.
    if (/\b(?:don'?t|doesn'?t|didn'?t|do not|does not|did not|never) (?:scare|frighten|worry|upset|bother) me\b/i.test(norm)) ["fear", "nervousness", "sadness", "annoyance"].forEach((e) => muted.add(e));

    // 2. Set phrases and emoji.
    PHRASES.forEach(([e, tier, re]) => {
      const q = hit(re); if (!q || (muted.has(e) && !found.has(e))) return;
      const clause = norm.slice(0, norm.search(re)).split(/[.!?,;\n]/).pop();
      const before = tokenize(clause).slice(-3).map((x) => x.t);
      if (e !== "gratitude" && before.some((t) => isNegator(t) || t === "if")) { if (e === "love") muted.add(e); return; }
      add(e, tier, q, "set phrase");
    });
    const declined = /\bno,? (?:thanks|thank you)\b/i.test(norm);
    if (declined) { found.delete("gratitude"); muted.add("gratitude"); }
    const icons = EMO.find(norm), words = icons.length ? EMO.words(norm) : norm, wordless = icons.length > 0 && !/[\p{L}\p{N}]/u.test(words), curt = icons.length > 0 && (wordless || BARE.test(words));
    // The same emoji sent several times in a row is quoted as one.
    const run = (e) => { let end = e.index + e.char.length; while (norm.startsWith(e.char, end)) end += e.char.length; return norm.slice(e.index, end); };
    const has = (set) => icons.some((e) => set.has(e.key));
    const seen = new Set(); // once each
    for (const e of icons) {
      if (seen.has(e.key)) continue; seen.add(e.key);
      const feeling = wordless ? e.alone : e.tone;
      if (e.always) {
        const laughs = LAUGHING.test(words) || has(LAUGH_FACE), hurts = e.key !== "\u{1F643}" && (HURTING.test(words) || has(SAD_FACE));
        if (e.key !== "\u{1F643}" && laughs !== hurts) { add(laughs ? "amusement" : "sadness", "possible", run(e), "emoji"); continue; }
        flags.unclear = { quote: run(e), why: e.why };
      } else if (feeling) { if (!(e.key === "\u{1F64F}" && (found.has("remorse") || /\b(?:please|pls|plz|abeg|beg|stop)\b/i.test(words))) && !muted.has(feeling)) add(feeling, "possible", run(e), "emoji"); }
      else if (curt && e.why && !flags.unclear) flags.unclear = { quote: run(e), why: e.why };
    }

    // 3. Trained model, only above calibrated cut-offs.
    const bare = curt || BARE.test(words), m = model(); // emoji with no words: the emoji table knows more than a model trained on sentences
    let tone = null;
    if (m && !bare) {
      const parts = segments(text).map((s) => ({ s, r: score(s.replace(/\[emoji\]/g, " ").replace(COMPOUND, (c) => "\u00b7".repeat(c.length))) })).filter((x) => x.r && x.r.known);
      for (const { s, r } of parts) {
        const T = r.toks.map((x) => x.t);
        const reversed = (i) => {
          if (i < 0 || NOT_REVERSED.test(norm)) return false;
          for (let k = i - 1; k >= 0 && k >= i - 4 && isWord(T[k]) && !SCOPE_END.has(T[k]); k--) if (isNegator(T[k])) return true;
          return false;
        };
        const flips = T.map((t, i) => (UPBEAT.has(t) || DOWNBEAT.has(t)) && reversed(i));
        const gladNot = T.findIndex((t, i) => flips[i] && UPBEAT.has(t)), badNot = flips.some((f, i) => f && DOWNBEAT.has(T[i]));
        for (const e of m.labels) {
          if (e === "neutral" || muted.has(e) || m.groups[e]) continue;
          const tier = m.strong[e] !== null && r.p[e] >= m.strong[e] ? "strong" : m.possible[e] !== null && r.p[e] >= m.possible[e] ? "possible" : null;
          if (!tier) continue;
          const top = topToken(r.toks, r.evidence(e));
          if (flips[top] || (gladNot >= 0 && polarity(e) === "positive") || (badNot && polarity(e) === "negative" && tier === "possible")) continue;
          // A question is not evidence of curiosity as a feeling; the app reports it as a question.
          if ((e === "curiosity" || e === "confusion") && tier === "possible" && /\?/.test(s)) continue;
          if (e === "gratitude" && /\bcongrat/i.test(s) && !/\bthank/i.test(s)) continue;
          add(e, tier, quoteFrom(s, r.toks, top), "trained model");
        }
        for (const g of ["negative", "positive"]) {
          if (r.p[g] < m.possible[g] || (tone && tone.p >= r.p[g])) continue;
          const top = topToken(r.toks, r.evidence(g));
          if (flips[top] || (gladNot >= 0 && g === "positive")) continue;
          tone = { emotion: g, p: r.p[g], quote: quoteFrom(s, r.toks, top) };
        }
      }
    }

    // 4. Irony, bare replies, limits and safety.
    const irony = IRONY.map(hit).find(Boolean), ironic = irony || EITHER_WAY.map(hit).find(Boolean);
    if (ironic) {
      flags.sarcasm = ironic;
      for (const [e, v] of found) if (v.polarity === "positive" && v.tier !== "stated") { if (irony) found.delete(e); else v.tier = "possible"; }
      if (tone && tone.emotion === "positive") tone = null;
    }
    // "Ok" with a warm emoji is not cold.
    if (has(new Set(["\u{1F643}"]))) for (const v of found.values()) if (v.polarity === "positive" && v.tier === "strong") v.tier = "possible";
    if (LOADED.test(words) && !wordless && !icons.some((e) => e.tone === "positive" && e.key !== "\u{1F44D}")) flags.unclear = { quote: text.trim(), why: "A one-word reply like this can be plain agreement or a sign that something is off. The words alone cannot settle it." };
    const hint = hit(HINT);
    if (hint) { tone = null; for (const [e, v] of found) if (v.basis === "trained model" && v.tier === "possible") found.delete(e); }
    if (hint && !flags.unclear && !found.size) flags.unclear = { quote: hint, why: "This phrase often signals that something is on their mind, but the words do not say what it is." };
    const nudge = hit(IMPATIENT);
    if (nudge && !flags.unclear) flags.unclear = { quote: nudge, why: "Referring back like this can be a neutral pointer or a sign of impatience. The words fit both." };
    flags.boundary = BOUNDARY.map(hit).find(Boolean) || "";
    flags.noncommittal = hit(NONCOMMITTAL);
    flags.selfHarm = SELF_HARM.map(hit).find(Boolean) || ""; flags.selfHarmSoft = false;
    if (!flags.selfHarm) { flags.selfHarm = SELF_HARM_SOFT.map(hit).find(Boolean) || ""; flags.selfHarmSoft = !!flags.selfHarm; }
    flags.threat = THREAT.map(hit).find(Boolean) || "";
    if (flags.threat && PLAYFUL.test(norm)) flags.threat = "";
    flags.question = /\?/.test(text);
    if (flags.boundary || flags.selfHarm || flags.threat) for (const [e, v] of found) if (v.polarity === "positive" && v.tier === "possible") found.delete(e);
    if (flags.boundary) found.delete("curiosity");

    // "You're so annoying" with a laughing face or a wink is often teasing, but not always: say so and settle nothing.
    if (!flags.unclear && !flags.boundary && !flags.selfHarm && !flags.threat && has(LIGHT) && ((tone && tone.emotion === "negative") || [...found.values()].some((v) => v.polarity === "negative" && v.basis !== "emoji"))) {
      const e = icons.find((x) => LIGHT.has(x.key)); for (const [k, v] of found) if (v.basis === "emoji" && v.polarity === "positive") found.delete(k);
      flags.unclear = { quote: run(e), why: "The words are negative but this emoji is light, so it may be teasing. Some people also use it to soften something they mean." };
    }

    // "I'll let you know" is an open answer, not a cheerful one.
    if (flags.noncommittal && tone && tone.emotion === "positive") tone = null;

    // A set phrase outranks a weak model guess that points the other way.
    const phrase = [...found.values()].filter((e) => e.basis === "set phrase" && e.polarity !== "neutral");
    if (phrase.length && new Set(phrase.map((e) => e.polarity)).size === 1) {
      const against = phrase[0].polarity === "positive" ? "negative" : "positive";
      for (const [e, v] of found) if (v.basis === "trained model" && v.tier === "possible" && v.polarity === against) found.delete(e);
      if (tone && tone.emotion === against) tone = null;
    }

    // Near-duplicates: keep the better-supported of each pair.
    const drop = (a, b) => { const x = found.get(a), y = found.get(b); if (x && y) found.delete(RANK[x.tier] >= RANK[y.tier] ? b : a); };
    [["anger", "annoyance"], ["fear", "nervousness"], ["sadness", "grief"], ["annoyance", "disapproval"], ["anger", "disapproval"], ["sadness", "disappointment"], ["joy", "excitement"], ["admiration", "approval"], ["curiosity", "confusion"], ["remorse", "sadness"], ["gratitude", "admiration"], ["grief", "sadness"], ["admiration", "pride"], ["caring", "disapproval"], ["caring", "approval"]].forEach(([a, b]) => drop(a, b));
    for (const g of ["negative", "positive"]) if (found.has(g) && [...found.values()].some((e) => e.emotion !== g && e.polarity === g)) found.delete(g);
    let emotions = [...found.values()].sort((a, b) => RANK[b.tier] - RANK[a.tier]);
    if (emotions.some((e) => e.tier !== "possible")) emotions = emotions.filter((e, i) => i < 3 && (e.tier !== "possible" || e.basis === "emoji" || i < 2));
    emotions = emotions.slice(0, 3);
    if (tone && !muted.size && !emotions.some((e) => e.polarity === tone.emotion) && !emotions.some((e) => e.tier !== "possible")) {
      emotions.unshift({ emotion: tone.emotion, label: LABEL[tone.emotion], tier: "possible", quote: tone.quote, basis: "trained model", polarity: tone.emotion });
      emotions = emotions.slice(0, 3);
    }
    return { text, emotions, denied, secondHand, flags, bare: BARE.test(words), icons: icons.map(({ char, key, name, use }) => ({ char, key, name, use })) };
  }

  /* ---------- Who said what ---------- */
  const SELF = /^(?:you|me|i|myself|sender)$/i;
  const KNOWN = /^(?:you|me|i|myself|them|they|him|her|he|she|sender|recipient|boss|mum|mom|dad|bro|sis|friend|babe|ex)$/i;
  // Timestamps copied with a message: date first ("[14/03/2026, 21:07] "), time first ("[21:07, 14/03/2026] "),
  // time only ("[21:07] "), or a bare time before a dash ("21:07 - ").
  const STAMP = /^\u200e?(?:\[?\d{1,4}[\/.\-]\d{1,2}[\/.\-]\d{1,4},?\s+\d{1,2}[:.]\d{2}(?:[:.]\d{2})?\s*(?:[ap]\.?\s?m\.?)?\]?|\[\d{1,2}[:.]\d{2}(?::\d{2})?\s*(?:[ap]\.?\s?m\.?)?(?:,?\s*\d{1,4}[\/.\-]\d{1,2}[\/.\-]\d{1,4})?\]|\d{1,2}[:.]\d{2}(?::\d{2})?\s*(?:[ap]\.?\s?m\.?)?(?=\s*[-\u2013]))\s*(?:[-\u2013]\s*)?/i;
  const SPEAKER = /^[\s~]*((?=.{0,12}[\p{L}+])[\p{L}+\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}][\p{L}\p{N} ._'()+\-\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u200d\ufe0f]{0,30}?)\s*:(?!\/\/)\s*(\S.*)?$/u;
  const NOT_NAMES = /^(?:note|ps|p\.s|edit|update|re|fwd|subject|date|time|warning|tip|example|question|answer|https?|link|reminder|plan|address|location|price|total)$/i;
  const NOISE = /^(?:\d{1,2}:\d{2}\s*(?:[ap]m)?|today|yesterday|delivered|read|seen|typing\.*|online|<media omitted>|messages? (?:to this chat|and calls).*)$/i;

  /* Some copies put each sender on a line of their own, with the time under the name:
   * "Ada" / "21:07" / "I miss you". Two or more of those headers make it a chat; then each becomes "Ada: I miss you". */
  const TIME_LINE = /^(?:\d{1,4}[\/.\-]\d{1,2}[\/.\-]\d{1,4},?\s+)?(?:[a-z]{3,9}\.?\s+\d{1,2},?\s+)?\d{1,2}[:.]\d{2}(?::\d{2})?\s*(?:[ap]\.?\s?m\.?)?$/i;
  const NAME_LINE = /^[\p{L}\p{Extended_Pictographic}][\p{L}\p{N} ._'()+\-\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\u200d\ufe0f~]{0,30}$/u;
  function unstack(lines) {
    const header = (i) => i + 1 < lines.length && NAME_LINE.test(lines[i]) && lines[i].split(/\s+/).length <= 4 && !NOT_NAMES.test(lines[i]) && TIME_LINE.test(lines[i + 1]);
    let heads = 0; for (let i = 0; i < lines.length; i++) if (header(i)) { heads++; i++; }
    if (heads < 2) return lines;
    const out = []; let who = null, first = false;
    for (let i = 0; i < lines.length; i++) {
      if (header(i)) { who = lines[i]; first = true; i++; continue; }
      out.push(first && who ? `${who}: ${lines[i]}` : lines[i]); first = false;
    }
    return out;
  }

  function parse(text) {
    const lines = unstack(text.replace(/\r/g, "").split("\n").map((l) => l.trim()).filter((l) => l)).filter((l) => !NOISE.test(l));
    const count = new Map();
    const read = lines.map((line) => {
      const stamped = STAMP.test(line), rest = line.replace(STAMP, ""), m = rest.match(SPEAKER);
      if (!m || NOT_NAMES.test(m[1]) || m[1].trim().split(/\s+/).length > 4) return { stamped, rest, name: null };
      const name = m[1].trim(), k = name.toLowerCase(); count.set(k, (count.get(k) || 0) + 1);
      return { stamped, rest, name, body: m[2] || "" };
    });
    const labelled = read.filter((r) => r.name).length;
    const trust = (r) => r.name && (r.stamped || KNOWN.test(r.name) || count.get(r.name.toLowerCase()) > 1 || (labelled > 1 && labelled >= read.length * 0.6));
    const messages = [];
    for (const r of read) {
      if (trust(r)) { messages.push({ speaker: r.name, text: r.body }); continue; }
      if (r.stamped) continue; // system notice in an export
      const last = messages[messages.length - 1];
      if (last && last.speaker) last.text += (last.text ? "\n" : "") + r.rest; else messages.push({ speaker: null, text: r.rest });
    }
    const kept = messages.filter((x) => x.text.trim() && !NOISE.test(x.text.trim()));
    const names = [...new Map(kept.filter((x) => x.speaker).map((x) => [x.speaker.toLowerCase(), x.speaker])).values()];
    return { messages: kept, names, selfKnown: names.some((n) => SELF.test(n)) };
  }

  /* ---------- Whole conversation ---------- */
  const WEIGHT = { stated: 3, strong: 2, possible: 1 };
  const mood = (m) => m.emotions.reduce((s, e) => s + (e.past ? 0 : e.polarity === "positive" ? 1 : e.polarity === "negative" ? -1 : 0) * WEIGHT[e.tier], 0);

  // The same reading as analyze(), in slices of about 30 ms, so a long chat never freezes the page.
  async function analyzeInSlices(text, options = {}) {
    const reads = [], now = () => (typeof performance === "object" ? performance : Date).now();
    let since = now();
    for (const m of parse(text).messages) {
      reads.push(readMessage(m.text));
      if (now() - since > 30) { await (typeof scheduler === "object" && scheduler.yield ? scheduler.yield() : new Promise((resolve) => setTimeout(resolve))); since = now(); }
    }
    return analyze(text, { ...options, reads });
  }
  function analyze(text, { self = "", reads = null } = {}) {
    const { messages, names, selfKnown } = parse(text);
    const mine = (n) => !!n && (selfKnown ? SELF.test(n) : !!self && n.toLowerCase() === self.toLowerCase());
    const read = messages.map((m, i) => ({ i, speaker: m.speaker, mine: mine(m.speaker), who: mine(m.speaker) ? "You" : /^(?:them|they|recipient)$/i.test(m.speaker || "") ? "Them" : m.speaker || "", ...(reads ? reads[i] : readMessage(m.text)) }));
    const others = read.filter((m) => !m.mine), focus = others.length ? others : [];
    const latest = focus[focus.length - 1] || null;
    const tally = new Map();
    for (const m of focus) for (const e of m.emotions) {
      const t = tally.get(e.emotion) || { ...e, message: m.i, who: m.who, count: 0, weight: 0 };
      t.count++; t.weight += WEIGHT[e.tier] * (m === latest ? 1.5 : 1);
      if (WEIGHT[e.tier] > WEIGHT[t.tier]) Object.assign(t, { tier: e.tier, quote: e.quote, basis: e.basis, message: m.i, who: m.who });
      tally.set(e.emotion, t);
    }
    const overall = [...tally.values()].sort((a, b) => WEIGHT[b.tier] * 2 + b.weight - WEIGHT[a.tier] * 2 - a.weight);
    let shift = null;
    const speakers = [...new Set(focus.map((m) => m.who))];
    for (const who of speakers) {
      const scored = focus.filter((m) => m.who === who).map((m) => ({ m, s: mood(m) })).filter((x) => x.s !== 0);
      if (scored.length < 2) continue;
      const a = scored[0], b = scored[scored.length - 1];
      if (Math.sign(a.s) !== Math.sign(b.s) && Math.abs(a.s - b.s) >= 3) shift = { who, from: a.m.emotions[0], to: b.m.emotions[0], direction: b.s < a.s ? "down" : "up", at: b.m.i };
    }
    const flag = (k) => { const m = focus.filter((x) => x.flags[k]).pop(); return m ? { quote: m.flags[k].quote || m.flags[k], why: m.flags[k].why, message: m.i, latest: m === latest } : null; };
    const boundary = flag("boundary");
    // A limit stands until the same person comes back warmly; then it is history, not an instruction.
    if (boundary) boundary.reopened = focus.some((m) => m.i > boundary.message && m.who === read[boundary.message].who && m.emotions.some((e) => e.polarity === "positive" && e.tier !== "possible"));
    // People split one thought over several bubbles ("I'm really hurt." / "fine."), so the latest *turn* is what gets summarised.
    let turn = latest ? [latest] : [];
    if (latest && latest.speaker) for (let i = latest.i - 1; i >= 0 && read[i].speaker === latest.speaker; i--) turn.unshift(read[i]);
    turn = turn.slice(-6);
    const merged = new Map();
    for (const m of [...turn].reverse()) for (const e of m.emotions) { const old = merged.get(e.emotion); if (!old || RANK[e.tier] > RANK[old.tier]) merged.set(e.emotion, e); }
    const lastTurn = latest && { ...latest, turn: turn.map((m) => m.i), emotions: [...merged.values()].sort((a, b) => !!a.past - !!b.past || RANK[b.tier] - RANK[a.tier]).slice(0, 3), denied: turn.flatMap((m) => m.denied), secondHand: turn.flatMap((m) => m.secondHand) };
    return {
      messages: read, names, needsSelf: names.length >= 2 && !selfKnown && !self, latest: lastTurn, overall, shift, labelled: names.length > 0,
      boundary, sarcasm: flag("sarcasm"), unclear: flag("unclear"), noncommittal: flag("noncommittal"),
      selfHarm: read.map((m) => m.flags.selfHarm && { quote: m.flags.selfHarm, message: m.i, mine: m.mine, soft: m.flags.selfHarmSoft }).filter(Boolean).pop() || null,
      threat: read.map((m) => m.flags.threat && { quote: m.flags.threat, message: m.i, mine: m.mine }).filter(Boolean).pop() || null,
      modelLoaded: !!model()
    };
  }

  /* Screenshots of one chat usually overlap; the repeated lines are kept once. */
  function joinScreens(a, b) {
    const x = a.trim().split("\n"), y = b.trim().split("\n"), same = (p, q) => p.toLowerCase().replace(/\W+/g, "") === q.toLowerCase().replace(/\W+/g, "");
    for (let k = Math.min(x.length, y.length); k > 0; k--) if (y.slice(0, k).every((l, i) => same(l, x[x.length - k + i]))) return [...x, ...y.slice(k)].join("\n").trim();
    return [...x, ...y].join("\n").trim();
  }

  return { analyze, analyzeInSlices, joinScreens, readMessage, parse, score, rules: { PHRASES, STATED }, tokenize, features, polarity, LABEL, hasModel: () => !!model() };
});
