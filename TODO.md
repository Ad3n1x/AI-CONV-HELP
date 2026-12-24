# Cuewise — Implementation Checklist

## Implemented in the current repository

- [x] Responsive conversation-coaching interface.
- [x] Paste conversation text and upload PNG/JPG/WEBP screenshots.
- [x] Open TXT, DOCX, PDF, ZIP and other files, and chat exports, in the browser.
- [ ] Try real chat exports from each app (layouts so far follow published descriptions).
- [x] Browser-side screenshot OCR with Tesseract.js, on pictures cleaned by `screenshot.js`.
- [x] On-device emotion reading with quoted evidence, available without an API key.
- [x] Speaker separation, negation, sarcasm and unclear-reply handling.
- [x] Screenshot reading for WhatsApp, Instagram, Messenger, Telegram, Snapchat, iMessage and similar layouts, light and dark, with speakers from bubble position and colour (scores in README).
- [x] AI claims checked against the text; on-device result shown when AI fails.
- [x] Optional server-side AI analysis with explicit consent.
- [x] Free models by default (Groq, Gemini, OpenRouter), with fall-through when a daily limit is used up.
- [x] Names, numbers, emails, links and handles hidden on the device before AI mode sends a chat.
- [x] Consent text that names the services and what they may do with the text.
- [x] One-column phone layout, visible choices, 44 px main controls, dark mode, checked contrast.
- [x] Provider fallback when a configured provider fails.
- [x] Server-side input validation and a 20,000-character limit.
- [x] Provider request timeout and bounded output validation.
- [x] Editable reply suggestions and copy action.
- [x] Provider credentials are read from server-side environment variables.
- [x] Product safety rules prohibit mind-reading claims, coercion and boundary evasion.

## Still required before broad public promotion

- [ ] Verify a real production AI request using a non-sensitive sample.
- [ ] Confirm the production serverless route with a real POST (the project and deployment are confirmed).
- [ ] Collect consented, labelled real chats, including Nigerian Pidgin, to measure and retrain on the app's actual use.
- [ ] Add durable/platform-level rate limiting; the current in-memory limit is per serverless instance.
- [ ] Configure and verify provider usage/spending limits.
- [x] Add automated tests for method validation, missing configuration, provider failover, malformed output, timeout, oversized input and boundary cases.
- [ ] Add a free `GROQ_API_KEY` in Vercel so AI mode does not depend on Gemini's free tier.
- [ ] Test on real phones and with a screen reader (headless Chromium layouts and keyboard use are checked).
- [ ] Conduct opt-in usability testing and improve suggestions based on actual usefulness.
- [ ] Review provider terms, data handling and user-facing consent text.

## Known limitations

- Text alone cannot reliably reveal hidden feelings, attraction, honesty, personality or intent.
- On-device reading is right about 8 times in 10 for "strong" labels and half the time for "possible" ones on Reddit text, and less often on dialogue (see README).
- It may miss sarcasm, slang, cultural context, other languages and indirect safety wording.
- Screenshot reading knows English letters only and is weaker on busy wallpapers, memes and tiny or heavily compressed pictures (see README). Some emoji are left as `[emoji]`, and a few are misnamed.
- AI output may be wrong and must remain editable and reviewable.
- The application does not store conversation content in its own database, but remote AI mode sends the submitted excerpt/context to the configured provider.
- Per-instance in-memory throttling is not sufficient abuse prevention for a high-traffic service.
- The live frontend URL does not independently prove that production AI configuration and the serverless endpoint are functioning.

## Completion rule

Do not mark production readiness complete until the live provider request, abuse controls, cost limits, accessibility checks and opt-in usability checks have evidence recorded.
