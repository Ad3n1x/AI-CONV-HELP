/* Cuewise coach: turns the engine's findings into a summary, alternative readings and replies.
 * Pure functions, no DOM. Every claim about the message quotes it. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.CuewiseCoach = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const TIER = { stated: "stated outright", strong: "strong wording signal", possible: "possible, not certain" };
  const q = (s) => "\u201c" + String(s).replace(/\s+/g, " ").trim() + "\u201d";
  const lower = (s) => (/tone$/.test(s) ? "a " : "") + s.charAt(0).toLowerCase() + s.slice(1);
  const HEAVY = new Set(["anger", "annoyance", "sadness", "grief", "disappointment", "fear", "nervousness", "exhaustion", "disgust", "negative", "remorse", "disapproval"]);

  /* What kind of moment is this? Limits and safety always win. */
  function situation(r) {
    if (r.selfHarm) return "safety";
    if (r.threat) return "threat";
    if (r.boundary && !r.boundary.reopened) return "boundary";
    const l = r.latest;
    if (!l) return "none";
    const only = l.emotions.find((e) => !e.past);
    if (only && only.emotion === "positive" && !l.flags.question && l.emotions.length === 1 && only.basis === "trained model") return "plain"; // too weak to answer with enthusiasm
    const top = only || r.overall.find((e) => !e.past && e.tier !== "possible");
    if (top) {
      const e = top.emotion;
      if (e === "approval" && top.basis === "emoji") return "plain"; // a thumbs up is an answer, not a mood
      if (e === "remorse") return "apology";
      if (["anger", "annoyance", "disapproval", "disgust", "disappointment"].includes(e)) return "tension";
      if (e === "grief") return "loss";
      if (["sadness", "exhaustion"].includes(e)) return "low";
      if (["fear", "nervousness"].includes(e)) return "worry";
      if (e === "negative") return "strain";
      if (e === "gratitude") return "thanks";
      if (["joy", "excitement", "pride", "admiration", "amusement", "love", "optimism", "relief", "positive", "approval", "caring"].includes(e)) return "warm";
    }
    if (r.noncommittal && r.noncommittal.latest) return "open";
    if (r.unclear && r.unclear.latest) return "unclear";
    if (r.sarcasm && r.sarcasm.latest) return "unclear";
    if (l.flags.question) return "question";
    return "plain";
  }

  function summary(r) {
    const s = situation(r), l = r.latest, top = l && l.emotions[0];
    const who = l && l.who && l.who !== "You" ? l.who : "The writer", they = who === "Them" ? "They" : who;
    const parts = [];
    const lead = (e) => e.tier === "stated" ? they + " say" + (they === "They" ? "" : "s") + " it directly: " + q(e.quote) + "." : (e.basis === "emoji" ? "The emoji " : "The wording ") + (e.tier === "strong" ? "clearly leans towards " : "could suggest ") + lower(e.label) + ": " + q(e.quote) + ".";
    let title;
    if (s === "safety" && r.selfHarm.mine) { title = "Your own words come first here"; parts.push("You wrote " + q(r.selfHarm.quote) + ". If any part of that is true right now, please do not handle it alone. Tell someone you trust today, or contact your local emergency number or a crisis line. findahelpline.com lists free, confidential ones by country. The reply can wait."); }
    else if (s === "safety" && r.selfHarm.soft) { title = "This could be serious. Ask, don't guess."; parts.push(q(r.selfHarm.quote) + " is sometimes just an expression, and sometimes it is not. The text cannot tell you which, so ask them directly whether they are safe. If there is any doubt, stay in touch and bring in a trusted person or a local crisis service. findahelpline.com lists crisis lines by country."); }
    else if (s === "safety") { title = "Someone may be at risk. Take this seriously."; parts.push("The message contains " + q(r.selfHarm.quote) + ". Do not try to interpret it away. Ask them directly and calmly whether they are safe, stay with them or stay in touch, and bring in a trusted person or a local emergency or crisis service now. findahelpline.com lists crisis lines by country."); }
    else if (s === "threat") { title = "This contains wording that can be a threat"; parts.push(q(r.threat.quote) + " may be a figure of speech, but you know the history and the text does not. If you feel unsafe, trust that: keep a copy, avoid meeting alone, and contact someone you trust or local emergency services."); }
    else if (s === "boundary") { title = "A limit is stated here"; parts.push(they + " wrote " + q(r.boundary.quote) + ". That is a clear request, so it should be followed as written. It does not need decoding or a counter-argument."); if (top) parts.push(lead(top)); }
    else if (!l) { title = "Only your own messages are here"; parts.push("Add at least one message from the other person and Cuewise can read the wording of their side."); }
    else {
      if (top) {
        title = top.tier === "stated" ? top.label + ", stated outright" : top.tier === "strong" ? top.label + " comes through in the wording" : "Possibly " + lower(top.label) + ", but not certain";
        parts.push(lead(top));
        const next = l.emotions[1]; if (next) parts.push((next.tier === "possible" ? "There may also be " : "There is also ") + lower(next.label) + " in " + q(next.quote) + ".");
      } else if (r.noncommittal && r.noncommittal.latest) { title = "No firm answer yet"; parts.push(q(r.noncommittal.quote) + " leaves it open. It is neither a yes nor a no."); }
      else if ((r.unclear && r.unclear.latest) || (r.sarcasm && r.sarcasm.latest)) { const u = (r.sarcasm && r.sarcasm.latest && r.sarcasm) || r.unclear; const icon = u !== r.sarcasm && (l.icons || []).find((e) => u.quote.startsWith(e.char)); title = icon ? "The emoji fits more than one feeling" : "The words fit more than one feeling"; parts.push(u === r.sarcasm ? q(u.quote) + " can be sincere or sarcastic. Tone of voice would settle it; text does not." : (icon ? q(u.quote) + " is the " + icon.name + ". " : "") + u.why); }
      else if ((l.icons || []).length && !/[\p{L}\p{N}]/u.test(l.text.replace(/[0-9]\ufe0f?\u20e3/g, ""))) { title = "No clear feeling in this emoji"; parts.push("The latest message is only " + [...new Set(l.icons.map((e) => e.char + " (" + e.name + ")"))].slice(0, 4).join(", ") + ". " + (l.icons.length > 1 ? "They do" : "It does") + " not point to a feeling, and Cuewise will not guess at one."); }
      else { title = "No clear emotion in this wording"; parts.push("The latest message reads as " + (l.flags.question ? "a question" : "information") + ". Nothing in the words points strongly to a feeling, and Cuewise will not guess at one."); }
      if (top && s !== "unclear" && r.unclear && r.unclear.latest) parts.push((l.icons || []).some((e) => r.unclear.quote.startsWith(e.char)) ? "About " + q(r.unclear.quote) + ": " + r.unclear.why.replace(/^This emoji/, "it").replace(/^It/, "it").replace(/^The words/, "the words") : "The last line, " + q(shorten(l.text)) + ", does not settle anything by itself, so read it together with what came before.");
      if (l.denied.length) parts.push("They say they are not " + l.denied.map((d) => d.word.toLowerCase()).join(" or ") + " (" + q(l.denied[0].quote) + "), so take that at face value first.");
      if (l.secondHand.length) parts.push(q(l.secondHand[0].quote) + " is about someone else's feelings, so it is not counted as theirs.");
      const earlier = r.overall.find((e) => !(l.turn || [l.i]).includes(e.message) && e.tier !== "possible" && !e.past && !l.emotions.some((x) => x.emotion === e.emotion));
      if (r.boundary) parts.push("Earlier they set a limit (" + q(r.boundary.quote) + "). They have since written warmly, but keep it in mind.");
      if (r.shift) parts.push("The tone moved from " + lower(r.shift.from.label) + " to " + lower(r.shift.to.label) + " during the conversation.");
      else if (earlier) parts.push("Earlier, " + lower(earlier.label) + " showed in " + q(earlier.quote) + ".");
    }
    return { summaryTitle: title, summaryText: parts.join(" ") };
  }

  const READINGS = {
    tension: [["Something specific bothered them", "The upset may be about one event, not about you as a person. Respond to the issue they name."], ["It reads harsher than it was meant", "Typed words lose tone of voice. A blunt line can come from haste."]],
    low: [["They want to be heard", "People often share this to be understood, not to be fixed."], ["It may have little to do with you", "Tiredness, work or family can sit behind it. The text does not say, so ask gently."]],
    loss: [["They are telling you about a loss", "Acknowledge it plainly. Advice can wait."], ["They may not want to talk yet", "Offering company without requiring an answer leaves room for both."]],
    worry: [["They are looking for reassurance", "A specific, honest answer usually helps more than \u201cdon't worry\u201d."], ["They are thinking out loud", "They may only need you to listen while they work it through."]],
    strain: [["They are unhappy with something", "The wording leans negative without naming why, so the cause is still a question to ask."], ["It is a plain statement, not a complaint", "Some people write bluntly about ordinary things."]],
    apology: [["They want to put it right", "The apology can be taken at face value while you decide how you feel."], ["It may be politeness", "\u201cSorry\u201d is also a habit word. What happens next tells you more."]],
    thanks: [["Genuine appreciation", "The simplest reading fits: they are thanking you."], ["A polite close", "Thanks can also be a friendly way to end the exchange."]],
    warm: [["They are enjoying the exchange", "The warm wording fits someone comfortable talking to you."], ["Friendly by habit", "Some people write warmly to everyone. It does not prove a deeper feeling."]],
    open: [["They do not know yet", "The plan may simply be undecided."], ["They are unsure how to say no", "Some people stay vague to avoid disappointing someone. Only asking can tell you."]],
    unclear: [["Take it literally", "It may mean exactly what it says and nothing more."], ["Something is being held back", "It could also cover irritation or hurt. A light check-in is safer than assuming either."]],
    question: [["They want an answer", "The direct reading is a practical question."], ["They are opening a conversation", "A question can also be a way to stay in touch."]],
    plain: [["It means what it says", "The literal content is the best-supported reading."], ["Short does not mean cold", "Timing, distraction and texting habits all shape how much someone writes."]],
    boundary: [["Take the words at face value", "They have asked for something specific. Respecting it is the whole response."], ["They may or may not come back to it", "Leave that choice with them. Checking in repeatedly would push against what they asked."]],
    threat: [["It may be meant seriously", "Your safety comes first, whatever the intention was."], ["It may be a figure of speech", "Only the history between you can tell. Do not rely on this reading if you feel afraid."]],
    safety: [["They may be in danger now", "Asking directly about suicide does not put the idea in someone's head. It opens the door to help."], ["It may be an expression of exhaustion", "Even so, check. It is better to ask and be wrong."]],
    none: []
  };
  function interpretations(r, context) {
    const s = situation(r), out = READINGS[s].map(([a, b]) => [a, b]);
    if (r.sarcasm && s !== "unclear" && !["boundary", "safety", "threat"].includes(s)) out.push(["It might be sarcastic", q(r.sarcasm.quote) + " is often said both sincerely and ironically."]);
    if (context && !["safety", "threat"].includes(s)) out.push(["Your context", "You noted " + q(context) + ". It may explain the wording, but it does not prove what they feel."]);
    return out.slice(0, 4);
  }

  /* One thing to do and one to avoid, for the moment this is. */
  const NEXT = {
    tension: ["Answer the thing they named before you explain yourself.", "Defending yourself first, or telling them they are overreacting."],
    low: ["Ask one gentle question, then listen.", "Jumping to fixes or \u201cat least\u2026\u201d."],
    loss: ["Say you are sorry, and offer something small and specific.", "Looking for a bright side."],
    worry: ["Tell them the one thing you know for sure.", "\u201cDon't worry\u201d with nothing behind it."],
    strain: ["Ask what is behind it before you react.", "Assuming it is about you."],
    apology: ["Say whether you accept it, or what you still need.", "\u201cIt's fine\u201d if it is not."],
    thanks: ["Accept it simply.", "Turning it into a bigger moment than it is."],
    warm: ["Match their energy and add something of your own.", "Reading more into it than they wrote."],
    open: ["Offer an easy way to say yes or no.", "Pushing for an answer straight away."],
    unclear: ["Ask what they meant, lightly.", "Replying to the worst version of it."],
    question: ["Answer the question first.", "Answering with another question."],
    plain: ["Reply to what it says.", "Looking for a hidden meaning."],
    boundary: ["Do what they asked. One short reply, or none.", "Asking why, or writing again to check."],
    threat: ["Put your safety first and keep a copy.", "Arguing back, or meeting alone."],
    safety: ["Ask directly if they are safe, and stay in touch.", "Promising to keep it secret, or waiting to see."],
    none: ["Add a message from the other person.", ""]
  };
  function next(r) {
    const s = situation(r);
    if (s === "safety" && r.selfHarm.mine) return { do: "Tell one person you trust today.", avoid: "Handling this alone." };
    return { do: NEXT[s][0], avoid: NEXT[s][1] };
  }

  function unknowns(r) {
    const out = [];
    if (r.needsSelf) out.push("Which speaker is you. Go back and pick your name so the right side is read.");
    else if (!r.labelled && r.messages.length > 1) out.push("Who wrote each line. Start lines with \u201cYou:\u201d and \u201cThem:\u201d for a better read.");
    if (r.latest && r.latest.emotions.some((e) => e.tier === "possible")) out.push("Whether the \u201cpossible\u201d labels are right. On human-labelled tests that tier was correct about half the time.");
    out.push("What they feel but did not write, and why.");
    if (!["safety", "threat", "boundary"].includes(situation(r))) out.push("Whether something serious is only hinted at. The check for limits and danger knows direct wording and can miss hints, so if a message worries you, trust that over this result.");
    if (!r.modelLoaded) out.push("The trained emotion model did not load, so only stated feelings and set phrases were checked.");
    return out;
  }

  /* ---------- Replies ---------- */
  const ACK = {
    tension: { natural: "I can see this bothered you.", warm: "I can hear that this really got to you, and I want to understand it.", confident: "I hear you, and I take that seriously.", brief: "I hear you.", formal: "I understand this has been frustrating." },
    low: { natural: "That sounds hard.", warm: "I'm really sorry you're dealing with this.", confident: "That sounds hard, and I'm glad you said it.", brief: "That sounds hard.", formal: "I am sorry to hear this has been difficult." },
    loss: { natural: "I'm so sorry for your loss.", warm: "I'm so sorry. I'm thinking of you.", confident: "I'm so sorry for your loss.", brief: "I'm so sorry.", formal: "Please accept my condolences." },
    worry: { natural: "I get why that's on your mind.", warm: "That's a lot to carry. I'm with you on this.", confident: "It makes sense that you're thinking about it.", brief: "Makes sense.", formal: "I understand the concern." },
    strain: { natural: "I get the sense something isn't sitting right.", warm: "I want to make sure we're okay.", confident: "It sounds like something's off, so let's talk about it.", brief: "Something seems off.", formal: "I sense there may be a concern here." },
    apology: { natural: "Thanks for saying that.", warm: "Thank you for saying sorry. It means something to me.", confident: "I appreciate the apology.", brief: "Thanks for saying so.", formal: "Thank you for the apology." },
    thanks: { natural: "You're welcome.", warm: "Of course, I was happy to do it.", playful: "Anytime. Payment accepted in snacks 😄", confident: "You're welcome.", brief: "Anytime.", formal: "You are most welcome." },
    warm: { natural: "Love that.", warm: "That made me smile.", playful: "Okay, this energy is unmatched 😄", confident: "That's great to hear.", brief: "Love it.", formal: "I am glad to hear that." },
    open: { natural: "No rush.", warm: "No pressure at all, take the time you need.", playful: "Consulting the calendar gods, I see 👀", confident: "That's fine.", brief: "No rush.", formal: "Thank you for letting me know." },
    unclear: { natural: "Got it.", warm: "Okay, and I'm here if there's more to it.", playful: "Hmm, I need subtitles for that one 😄", confident: "Understood.", brief: "Okay.", formal: "Noted, thank you." },
    question: { natural: "Good question.", warm: "Thanks for asking.", playful: "Ooh, putting me on the spot 😄", confident: "Sure.", brief: "Sure.", formal: "Thank you for your question." },
    plain: { natural: "Got it.", warm: "Thanks for telling me.", playful: "Noted, chief 😄", confident: "Got it.", brief: "Got it.", formal: "Thank you for letting me know." }
  };
  const CORE = {
    continue: {
      tension: ["What part bothered you most?", "I'd like to hear it from your side before I say anything.", "We can talk now or later, whichever is easier for you."],
      low: ["Do you want to talk about it, or would a distraction help more?", "I'm here, no need to explain everything.", "What's been the heaviest part?"],
      loss: ["You don't have to reply. I'm here whenever you want company.", "Would it help to talk about them, or to have someone sit with you?", "I can help with anything practical this week."],
      worry: ["What's the part that worries you most?", "Do you want ideas, or just someone to listen?", "When will you know more?"],
      strain: ["Is something bothering you?", "If I've missed something, I'd rather know.", "Want to talk about it?"],
      apology: ["Can we talk about what happened when you're free?", "Let's start fresh from here.", "What do you think we should do differently next time?"],
      thanks: ["How did it go in the end?", "Let me know if you need anything else.", "How's the rest of your day looking?"],
      warm: ["Tell me more.", "What was the best part?", "What's next?"],
      open: ["Just let me know when you have a clearer idea.", "I'll keep my plans flexible until tomorrow, then go ahead either way.", "What would help you decide?"],
      unclear: ["Is everything okay?", "How are you feeling about it?", "Tell me more when you feel like it."],
      question: ["Here's my answer: [your answer]. What about you?", "Let me think about it and get back to you today.", "[Your answer]. Why do you ask?"],
      plain: ["How's everything else going?", "What are you up to later?", "Anything else I should know?"]
    },
    clarify: { all: ["What did you mean when you said {quote}?", "I might be reading {quote} wrong. Can you tell me more?", "I'd rather ask than assume: how do you feel about this?"] },
    support: { all: ["What would help right now, listening or finding a solution?", "You don't have to sort it all out today.", "I'm here if you want to talk."], warm: ["I'm happy for you.", "You deserve this.", "I'm cheering you on."], thanks: ["I'm glad it helped.", "I'm here if you need anything else.", "I hope the rest goes smoothly."] },
    boundary: { all: ["I'm not comfortable with [what doesn't work for you]. I'd prefer [what does].", "I need [your limit], and I'd like us both to respect that.", "That doesn't work for me. I can do [alternative] instead."] },
    apologize: { all: ["I'm sorry for [what you did]. I should have [what you'd do instead].", "I know [what you did] affected you, and I'm sorry. How can I make it right?", "That's on me, and I'm sorry. I'll [specific change] from now on."] },
    direct: { all: ["Here's where I stand: [your point]. What do you think?", "To be clear, I [your position]. I'm open to hearing yours.", "I'd like to settle this. Can we talk about [topic] today?"] },
    end: { all: ["I'm going to leave it here for now. Take care.", "I need to go, but thanks for talking.", "Let's pause here and pick it up another time if you want to."] }
  };
  const FIXED = {
    boundary: ["Understood. I'll respect that.", "Okay. I'll give you space and won't message about this again.", "Thank you for telling me clearly. Take care."],
    safety: ["I'm really glad you told me. Are you thinking about ending your life?", "I'm here with you. Are you somewhere safe right now, and is anyone with you?", "This matters to me. Can we call a crisis line or someone you trust together, right now?"],
    threat: ["I'm not continuing this conversation while there are threats.", "That message is not okay. Please don't contact me like that again.", "I'm stepping away from this conversation now."]
  };
  const TITLES = { continue: ["Open question", "Low-pressure", "Keep it moving"], clarify: ["Ask about the words", "Own the doubt", "Ask the feeling"], support: ["Ask what helps", "Reassure", "Be available"], boundary: ["State your limit", "Firm", "Offer another way"], apologize: ["Specific apology", "Acknowledge impact", "Commit to change"], direct: ["State your point", "Clear and open", "Ask to talk"], end: ["Kind close", "Short close", "Leave a door open"] };

  function replies(r, goal, tone) {
    const s = situation(r);
    if (s === "safety" && r.selfHarm.mine) return [{ title: "Reach out", text: "I'm not doing well and I don't want to be alone with it. Can you call me?" }, { title: "Say it plainly", text: "I've been having thoughts of hurting myself. I need some help today." }, { title: "Ask for company", text: "Can you come over or stay on the phone with me for a while?" }];
    if (s === "safety" && r.selfHarm.soft) return [{ title: "Ask directly", text: "That worried me a little. Are you safe right now?" }, { title: "Open the door", text: "I want to check I'm reading this right. Are you having thoughts of hurting yourself?" }, { title: "Stay close", text: "I'm here. Can I call you now?" }];
    if (FIXED[s]) return FIXED[s].map((text, i) => ({ title: { boundary: ["Simple", "Give space", "Respectful close"], safety: ["Ask directly", "Check safety", "Bring in help"], threat: ["Stop there", "Name it", "Step away"] }[s][i], text }));
    const g = CORE[goal] ? goal : "continue", key = ACK[s] ? s : "plain";
    // Playful wording on top of someone's upset lands badly, so it falls back to a natural tone.
    const ack = ACK[key][tone] || ACK[key].natural;
    const quote = r.latest ? q(shorten(r.latest.emotions[0] ? r.latest.emotions[0].quote : r.latest.text)) : "that";
    const bank = CORE[g][key] || CORE[g].all;
    return bank.map((core, i) => {
      core = core.replace("{quote}", quote);
      if (tone === "formal") core = core.replace(/\bI'd\b/g, "I would").replace(/\bI'm\b/g, "I am").replace(/\bI'll\b/g, "I will").replace(/\bLet's\b/g, "Let us").replace(/\bdon't\b/g, "do not").replace(/\bdoesn't\b/g, "does not").replace(/\bWhat's\b/g, "What is").replace(/\bHow's\b/g, "How is").replace(/\bHere's\b/g, "Here is").replace(/\bThat's\b/g, "That is").replace(/\bI've\b/g, "I have");
      const useAck = tone !== "brief" ? (i < 2 && !(g === "end" && s === "plain") && !(g === "apologize" && ["plain", "question", "warm", "thanks", "open"].includes(s))) : i === 0 && g === "continue";
      return { title: TITLES[g][i], text: useAck ? ack + " " + core : core };
    });
  }
  function shorten(s) { const w = s.trim().replace(/\s+/g, " ").split(" "); return (w.length > 8 ? w.slice(0, 8).join(" ") + "\u2026" : w.join(" ")).replace(/[.!?,]+$/, ""); }

  /* A provider may raise an alert the phrase rules missed, never cancel one they found. Its self-harm alerts are phrased as a question to ask. */
  function escalate(r, alerts) {
    const out = { ...r }, last = (type, ok) => (alerts || []).filter((a) => a.type === type && r.messages[a.message] && ok(r.messages[a.message])).pop();
    const harm = last("self_harm", () => true), threat = last("threat", (m) => !m.mine), limit = last("boundary", (m) => !m.mine);
    if (!out.selfHarm && harm) out.selfHarm = { quote: harm.quote, message: harm.message, mine: r.messages[harm.message].mine, soft: true };
    if (!out.threat && threat) out.threat = { quote: threat.quote, message: threat.message, mine: false };
    if (!out.boundary && limit) out.boundary = { quote: limit.quote, message: limit.message, latest: !!r.latest && limit.message === r.latest.i, reopened: r.messages.some((m) => m.i > limit.message && !m.mine && m.emotions.some((e) => e.polarity === "positive" && e.tier !== "possible")) };
    return out;
  }

  function coach(r, { goal = "continue", tone = "natural", context = "" } = {}) {
    return { ...summary(r), interpretations: interpretations(r, context), unknowns: unknowns(r), next: next(r), replies: replies(r, goal, tone), situation: situation(r), heavy: r.overall.some((e) => HEAVY.has(e.emotion)) };
  }
  return { coach, escalate, situation, TIER, LOCKED: ["boundary", "safety", "threat"] };
});
