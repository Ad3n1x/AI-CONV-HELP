# Cuewise — Enterprise Readiness Programme

This is a staged engineering target, not a certification or a claim that the product is already enterprise-ready.

## Completed in this branch
- [x] Require AI cue evidence to be an exact substring of the submitted conversation before returning it.
- [x] Reject AI responses that do not contain three distinct reply texts.
- [x] Clarify that provider fallback can transmit the excerpt/context to more than one configured provider.
- [x] Add a regression test for an invented evidence quote.

## P0 — Security, privacy and reliability
- [ ] Replace per-instance in-memory throttling with a shared durable rate limiter at the edge/platform or a managed store.
- [ ] Enforce request-body size limits before JSON parsing at the platform boundary.
- [ ] Add provider-level spend caps, quotas, circuit breakers and alerting; the global request ceiling limits request volume but does not equal a monetary spend cap. Never silently route to a provider not disclosed to the user.
- [ ] Review proxy/IP trust, request IDs and metadata-only observability; never log conversation text, context, OCR output, prompts or provider response bodies.
- [ ] Document retention, processing region, subprocessors and deletion terms for every enabled provider.
- [ ] Add a clear provider list and fallback order to the consent UI or provide a single-provider mode.
- [ ] Add CSP, security headers, dependency pinning/SBOM and automated dependency/security scanning.

## P1 — Output quality and safety
- [ ] Build a labelled evaluation set covering ambiguity, sarcasm, slang, multilingual text, context changes and short messages.
- [ ] Score quote grounding, unsupported claims, uncertainty calibration, boundary compliance and reply usefulness.
- [ ] Add tests for timeout, malformed JSON, empty output, duplicate replies, fabricated quotes, no-contact boundaries and coercive requests.
- [ ] Keep local analysis fully usable without network access; add transparent confidence/limitations rather than emotion labels.
- [ ] Make local OCR library loading integrity-controlled and provide a clear offline/unavailable state.

## P2 — Accessibility and operations
- [ ] Complete keyboard, screen-reader, contrast, reduced-motion and mobile testing.
- [ ] Add uptime/error/latency monitoring without collecting message content.
- [ ] Add deployment smoke tests for the production route and a non-sensitive sample.
- [ ] Run opt-in usability tests and document findings.

## Release gate
Do not claim enterprise readiness until P0 controls are deployed and independently verified, P1 safety/quality tests pass, and P2 accessibility and operational evidence is recorded.