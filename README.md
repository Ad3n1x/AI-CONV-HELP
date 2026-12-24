# Cuewise — by AD3N1X

Cuewise is a responsive conversation-understanding and reply-coaching app created by AD3N1X. It helps users separate what a message literally says from assumptions, consider alternatives, and choose a thoughtful reply—not “read minds.”

The maintained product vision is in [`PRODUCT_VISION.md`](PRODUCT_VISION.md). Cuewise is a reflection and writing aid: it must not claim to establish another person's hidden feelings, honesty, personality or intent.

## Features
- Paste a chat, or add one or more PNG, JPG or WEBP screenshots. `screenshot.js` finds the bubbles, works out who said what, drops times, ticks, quotes, keyboards and buttons, and cleans the letters before Tesseract.js reads them. All of it runs in the browser. Overlapping screenshots are joined.
- Add a file: TXT, MD, CSV, HTML, JSON, RTF, DOCX, ODT, XLSX, PDF or ZIP. `documents.js` opens it in the browser. It understands chat exports from WhatsApp, Instagram, Messenger, Telegram and Discord, and drops the lines the app wrote itself. Scanned PDFs, and Word files or zips of screenshots, go through the screenshot reader. When a zip holds several chats, the user picks one. Long chats keep their latest 20,000 characters.
- See the chat itself marked up: solid ink for stated and strong wording, a dashed line for possible readings.
- Choose relationship context, communication goal, and reply style.
- See the emotion in each message, by speaker, with the exact words that show it and how sure the reading is (stated, strong or possible).
- See when wording is denied ("I'm not angry"), about someone else, possibly sarcastic, or simply unreadable ("fine.").
- Requests for space, threats and self-harm wording take priority over the chosen goal and reply style.
- Get one thing to do and one thing to avoid before you answer.
- Review alternative interpretations and three editable reply suggestions.
- Everything above works on the device with no API key. Server-side AI is optional.

## How the emotion reading works
1. `emotion-engine.js` splits the chat into speakers, then checks stated feelings, negation, set phrases (including some Nigerian Pidgin), emoji, sarcasm, limits and safety wording.
2. `emotion-model.js` is a small text classifier trained on [GoEmotions](https://github.com/google-research/google-research/tree/master/goemotions) (Demszky et al., 2020, CC BY 4.0): 58,000 English Reddit comments labelled by people. It runs in the browser (about 450 KB compressed) and loads only when needed.
3. `coach.js` turns the findings into a summary, advice, alternative readings and replies.
4. In AI mode the provider must quote the message for every emotion. The server removes any claim whose quote is not in that message. A provider can raise a safety or limit alert, but cannot cancel one found on the device. If AI fails, the on-device reading is shown and labelled.

### Measured accuracy
Compared with human labels, on-device reading only:

| | GoEmotions test (5,427 Reddit comments) | Friends scripts (1,328 lines, never trained on) |
|---|---|---|
| "Stated" labels that match a rater | 78% (115 shown) | 38% (only 8 shown) |
| "Strong" labels that match | 82% (1,429) | 51% (113) |
| "Possible" labels that match | 52% (2,170) | 50% (318) |
| Positive tone, precision / recall | 79% / 80% | 61% / 36% |
| Negative tone, precision / recall | 67% / 61% | 55% / 23% |
| No clear emotion shown | 39% | 55% |

Read these with care:
- No text-only system is perfect: people disagree about the same sentence, and tone of voice is missing. The GoEmotions paper's BERT model reached a macro F1 of 0.46 on the full label set; this one reaches 0.49.
- Test scores were seen while rules and cut-offs were being designed, so they are slightly optimistic.
- Private chats differ from Reddit, and the Friends column shows how much accuracy drops on dialogue. Pidgin phrases have no benchmark here. Other languages are not supported on the device.
- **The safety check is not a crisis detector.** It knows direct wording. On hand-written phrases it had not seen before, early versions missed most indirect ones, and it will still miss some. If a message worries you, trust that over the app.

Reproduce: `node research/evaluate.js <goemotions/data>`; retrain: see `research/train_emotion_model.py`.

## Free AI models
AI mode runs on free tiers. The server tries services in this order and uses only those with a key. Within a service it tries the models left to right, so a used-up daily limit falls through to the next model.

| Service | Default models | What the free plan may do with text (checked December 2026) |
|---|---|---|
| Groq | `openai/gpt-oss-120b`, `openai/gpt-oss-20b` | [Not kept by default](https://console.groq.com/docs/your-data); logs up to 30 days only for faults or abuse checks |
| Google Gemini | `gemini-3.8-flash`, `gemini-3.5-flash-lite` | [May be used to improve Google products and read by reviewers](https://ai.google.dev/gemini-api/terms) |
| OpenRouter | `google/gemma-4-31b-it:free`, `openrouter/free` | Cuewise asks for endpoints that do not store text |

- **Recommended: add a free Groq key.** It is the most private free option.
- Free Gemini is not offered to visitors in the EEA, UK or Switzerland, because Google's terms require the paid service there. They get the on-device reading, or another service if you set one up.
- If your Google project has billing on, set `GEMINI_PAID=true`. This changes the privacy text and removes the country limit. It is then no longer free.
- OpenAI is paid. It is used only if you add `openai` to `AI_PROVIDERS`.
- Free limits are small and shared by all your visitors, and they change without notice. Check your provider dashboards. When they run out, the on-device reading is still shown.
- Groq's free limit of 8,000 tokens a minute rules out long chats; those go to the next service.

### Configure on Vercel
1. Create a key at https://console.groq.com/keys and/or https://aistudio.google.com/apikey.
2. In **Settings → Environment Variables**, add `GROQ_API_KEY` and/or `GEMINI_API_KEY`. Other settings are optional; see `.env.example`.
3. Redeploy, open the app, turn on **Add a free AI reading** and test with a made-up chat. `/api/status` lists the services that are set up.

**Never put provider keys in `app.js`, `index.html`, or any client-side variable. Never share a key in chat or commit it to GitHub.** Keys belong only in server-side environment settings. A provider processes submitted conversation text under its own service terms and data policies; remove names and sensitive details when possible.

## Privacy and responsible use
AI mode is off until the user turns it on. The note beside the switch names the services and says what they may do with the text. Before anything is sent, `privacy.js` replaces speaker names, phone numbers, long numbers, emails, links and handles with tokens on the device, and puts them back in the answer. **Other people's names, places and the story itself are not hidden.** The app does not create accounts, automatically send messages, or save conversation text to its own database. Provider data terms apply. Text-only cues cannot prove someone's feelings, attraction, honesty, personality, or intent. Treat interpretations as possibilities, not facts, and respect boundaries.

## Reliability
The endpoint validates input, caps text at 20,000 characters, times out requests, validates output shape, and applies best-effort in-memory throttling. Serverless in-memory throttling is not complete abuse prevention; add stronger platform-level rate limits before promoting this as a high-traffic public service.

## Run locally
Serve the folder with a static development server. Without the `/api` routes the AI switch is off and the on-device reading still works. Screenshot OCR downloads Tesseract.js, and PDFs download PDF.js (Mozilla, Apache 2.0), from a CDN on first use.

## Verification status

`npm run check` verifies syntax. `npm test` covers the engine, the coach, the privacy step and the API with simulated providers: failover, timeout, truncated, blocked and malformed output, and invented quotes. It also covers the screenshot reader on drawn chats and the file reader on made-up files of each main type. Export layouts follow published descriptions; no real person's export has been tried. The web flow was checked in headless Chromium at 320, 375 and 1280 px, in light and dark mode and by keyboard, with generated images and a simulated provider. No real phone or screen reader has been used. A real provider request has not been verified. A configured provider, successful build or deployment does not prove a real production AI request has succeeded. Keep production request verification, platform-level abuse protection, spend limits, mobile/accessibility review and opt-in usefulness testing open until evidence is recorded. The per-instance in-memory throttle is best-effort and is not a durable distributed rate limiter.

### Screenshot reading

Scores from the real page in headless Chromium. "Letter-perfect" ignores emoji; "right speaker" counts missed messages as wrong.

| Screenshots | Messages | Letter-perfect | Right speaker | Extra lines | Emoji named right | Named wrong |
|---|---|---|---|---|---|---|
| 28 drawn copies of app layouts | 193 | 193 (100%) | 193 (100%) | 0 | 105 of 105 | 0 |
| 9 real chats | 68 | 66 (97%) | 68 (100%) | 1 | 44 of 44 | 0 |
| Real chats, set 2 (15) | 107 | 95 (89%) | 104 (97%) | 2 | 14 of 20 | 2 |
| Real chats, set 3 (8, heavy wallpapers and memes) | 63 | 44 (70%) | 53 (84%) | 2 | 33 of 43 | 0 |
| Real chats, set 4 (8) | 47 | 45 (96%) | 47 (100%) | 1 | 13 of 14 | 1 |
| Real chats, set 5 (4, emoji-heavy) | 39 | 24 (62%) | 38 (97%) | 0 | 85 of 89 | 2 |
| Real chats, set 6 (8) | 72 | 62 (86%) | 65 (90%) | 1 | 82 of 90 | 1 |
| Real chats, set 7 (6) | 49 | 40 (82%) | 49 (100%) | 0 | 24 of 26 | 0 |

Every set above was used to improve the reader, so these scores are optimistic. The fair figures are first runs, before any tuning on that set. The latest (set 7, 49 messages) found every message with the right speaker, read 41 letter-perfect, named 21 of 26 emoji and named none wrongly. The one before it (set 6, an earlier version) found 56 of 72 messages and named 50 of 90 emoji, none wrongly. The test pictures are third-party images and are not in this repository.

The emoji network was also tested on emoji art it was never trained on: it named 92% of 4,000 pictures of popular Apple emoji and 82% of Facebook's. An emoji without a clear winner is left as `[emoji]`.

Known limits: English letters only (other scripts are refused with a message); busy wallpapers and tiny or heavily compressed pictures lose words; look-alike emoji such as 😌 and 😔, or very small ones, may be left as `[emoji]` or misnamed. Always check the text before relying on it.

## Credits

`emoji-net.bin` holds the numbers of a small network that names emoji. It was trained on openly licensed emoji drawings (Noto Emoji, FxEmoji, Fluent Emoji, Twemoji, EmojiTwo, Streamline Emojis); the file contains no pictures. Sources and licences are in `licenses/emoji-art.txt`. Apple and Facebook emoji were used only to test it. Emoji names come from unicode-emoji-json (MIT).

## Project files
- `index.html` — interface and consent notice
- `styles.css` — responsive design
- `screenshot.js` — finds bubbles, speakers and emoji in a chat screenshot (runs as a web worker)
- `documents.js` — turns documents, chat exports and zips into chat text, in the browser
- `emoji-net.bin` — small network that names the emoji in a screenshot (runs in the browser)
- `emoji.js` — every standard emoji with its name, and a meaning for those that carry feeling (generated, do not edit)
- `emoji-meanings.html`, `how-it-works.html`, `sitemap.xml`, `llms.txt` and the head of `index.html` — written by `node scripts/build-pages.js`; `npm test` fails when they are out of date
- `lookup.js` — search box on the emoji page
- `robots.txt`, `site.webmanifest`, `share.png`, icons — for search engines, link previews and phones
- `app.js` — interface logic, screenshot flow, optional API request, and reply editing
- `emotion-engine.js` — speakers, emotions, limits and safety wording
- `emotion-model.js` — trained model (generated, do not edit)
- `coach.js` — summary, interpretations and replies
- `research/` — training, evaluation and stored scores
- `privacy.js` — hides personal details before AI mode sends a chat
- `api/analyze.js` — AI endpoint and the list of free models
- `api/status.js` — tells the page which AI services are set up
- `fonts/` — Bricolage Grotesque and Atkinson Hyperlegible Next (SIL OFL 1.1), served from the site
- `vercel.json` — serverless function configuration
- `.env.example` — environment variable names (no secrets)
- `PROJECT_PLAN.md` — product scope and roadmap
- `TODO.md` — implementation checklist
