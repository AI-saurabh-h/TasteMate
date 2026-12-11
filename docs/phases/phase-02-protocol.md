# Phase 02 · Voice feasibility protocol

Use a fixed, versioned public-menu fixture and consented Pune audio. Freeze the request labels, scenario mix, model versions, and harness settings before scoring. Keep customer voice OFF during the benchmark. At the end of week two, record **Pass** only if an eligible voice route passes all three gates with the graph included. If a gate fails or remains unverified, record **Text-first** and the conditions for retesting. [Roadmap](../ai-better-implementation-roadmap.html#phase-02) · [Architecture gate](../ai-better-plan.html#voice-gate)

## Acceptance gates

| Gate | Pass threshold | Scoring |
| --- | --- | --- |
| Marathi required-slot accuracy | **≥90% on ≥60 distinct Marathi requests** | A request passes only if every annotated required slot is correct. Divide successful requests by all distinct requests attempted per route. Replays and retries do not create new requests. |
| False stops | **≤5% on ≥50 playback trials without intended interruption** | Count trials in which playback stops early because of an unintended cancellation, such as room noise or phone-speaker echo. Divide by the attempted no-interruption trials. Run deliberate barge-in and playback-stop controls separately. |
| Response speed | **p95 ≤ 2.0 s from end-of-turn to first usable audio on ≥100 representative turns** | Use the nearest-rank p95 across all attempted turns per route. Rank missing audio after all finite observations, and report the miss count alongside p95. |

Timeouts and failed speech starts count as misses. Keep them in the denominator of the applicable gate. For the no-interruption cohort, report observed false stops and failed starts or timeouts separately. Charge either outcome against the 5% allowance so an unplayable trial cannot improve the result. Any route retry stays inside the original turn and its measured wall time.

## Measurement boundaries

- **End-of-turn** is the client's tap-to-stop event ending input capture or the client's VAD end event that commits the turn. Record which boundary was used. The separate tap that interrupts response playback belongs to the interruption controls.
- **First usable audio** is the timestamp of the first audio sample actually played on the client from the intelligible, validated response for that turn. A progress chime, silence, receipt of audio bytes, or a queued playback buffer does not count.
- Timestamp both events with the same monotonic client clock. Where playback exposes a separate audio clock, map it to the client clock. Report missing instrumentation as an unverified measurement. Do not substitute server timestamps.
- Record server-side durations separately for transcription finalization, candidate lookup and model selection, validation and live recheck, formatting, and synthesis or native audio readiness. Correlate using opaque attempt and turn IDs.

## Required slots

An annotator records the expected values for each distinct request before the runs. Combined requests require every applicable slot. Score semantic equivalence against normalized labels, preserve negation, and distinguish an unstated constraint from a default inferred by the model. A materially invented constraint fails the request.

| Request type | Required slot and expected fields |
| --- | --- |
| Dish lookup or comparison | **Dish**. The fixture dish ID for each named item, resolved through approved Marathi or mixed-language aliases. Preserve which dish each qualifier refers to. |
| Taste preference | **Taste**. The requested taste attribute and direction or intensity when stated, including exclusions such as “not spicy.” |
| Budget | **Budget**. INR amount or range, ceiling or other comparator, and whether it applies per person or to the total when stated. |
| Party size or portions | **Party size**. The number of diners, including an explicitly requested split if it affects portions. |
| Dietary request | **Diet**. The stated diet, required restriction, or ingredient exclusion, including negation and scope if stated. Treat allergy or gluten-free safety requests as staff handoffs without making a safety assurance. |

## Devices, networks, and acoustic conditions

Use a balanced, predeclared set of representative combinations across the rows below. Replay matched scenarios for every compared route. Include slow-network and loud phone-speaker combinations. Record device model, OS, browser and version, output mode, observed network conditions, and noise at the phone mic. Include mixed-language dish names and different consented Pune speakers.

| Dimension | Profiles |
| --- | --- |
| Devices and browsers | Low-end Android and a current Android in Chrome, plus iPhone in Safari. Also exercise relevant in-app launch paths through GPay, PhonePe, Paytm, Google Lens, and WhatsApp. Record unavailable mic or audio support and verify the browser or text fallback. |
| Audio output | Built-in speaker with a fixed, recorded volume and headphones. Include speaker echo and repeat intentional interruption controls in both modes. |
| Network | Stable Wi-Fi or mobile baseline. Shaped normal mobile at 10 Mbps down / 3 Mbps up, 60 ms RTT, 0% packet loss. Shaped slow mobile at 1 Mbps down / 256 kbps up, 200 ms RTT, 1% packet loss. Record measured RTT and loss in each run. |
| Noise | Clean at ≤45 dBA, moderate restaurant background at 55–65 dBA, and loud restaurant background at 70–80 dBA. Measure A-weighted equivalent level at the phone position. Use repeatable background audio without identifiable bystander speech. |

The network and noise values are benchmark profiles. Report results by profile as well as the aggregate gates.

## Routes and eligibility

| Route | Role |
| --- | --- |
| Sarvam STT → Gemini 3.1 Flash-Lite → Sarvam Bulbul | Separated streaming voice baseline. |
| Gemini 4 Live | Native voice candidate. |
| GPT-Realtime-2.1 mini | Native voice candidate. |
| GPT-6.1 Terra | Text fallback candidate. Validate its text output and recovery behavior separately. It does not enter the voice latency gate. |

A native route is **ineligible** unless it can hold recommendation audio, text, and cards until project validation and the authoritative live recheck of eligibility, price, and availability pass. Verify withholding with an invalid dish ID and a stale price or availability case. A route that emits a recommendation before validation is ineligible regardless of its scores. When the menu backend is unavailable, use the same approved fixture and a controlled recheck for every route. Keep fixture-only findings scoped to the benchmark.

## Paired adapter and LangGraph comparison

For each eligible voice route, compare direct calls to the project-owned adapters with the same work through a three-node LangGraph skeleton. Use the pinned version intended for Phase 13:

1. **Capture intent** from the finalized input, with transcription or the native equivalent and normalization into required slots.
2. **Resolve and validate** the recommendation against fixture candidates and the authoritative live recheck before approving output.
3. **Format and release** approved content to speech or native playback.

Match each pair on input audio, fixture revision, device, network, noise, provider and model settings, validation work, and session warmth. Alternate run order to reduce warm-up bias. Record per-node server times, paired client latency differences (graph minus direct), failures in either arm, and end-to-end p95 with the graph included. Report paired latency differences for pairs with two observed times and retain failed pairs in route-level miss counts.

## Consent, storage, and deletion

Use only consented recordings for the benchmark. Explain the purpose, provider processing, retention, and withdrawal process before recording. Store audio in private, access-controlled storage outside Git. Limit access to the benchmark team and keep the participant-to-clip mapping separately restricted. Do not log transcripts, raw audio, or prompts in application logs, provider traces, or score exports. Annotate and score from private working data. Export only opaque IDs, slot outcomes, timings, and aggregate results.

Delete benchmark audio, working transcripts, participant mappings, and their temporary copies by **24 December 2026 at 23:59 IST**, or earlier on consent withdrawal. Confirm provider retention and deletion controls before submitting consented recordings. Keep only de-identified aggregate results after deletion and record who completed the cleanup and when.
