# Phase 02 · Voice feasibility and provider decision

**Status: Closed · Text-first**

**Decision date: 10 December 2026 (IST)**

**Progress updated: 11 December 2026 (IST)**

The roadmap allows Phase 02 to close with a Text-first decision when any voice threshold is unverified. Customer voice stays OFF. This decision allows the text path to proceed through its own roadmap gates. Both customer-facing flags remain OFF. [Roadmap](../ai-better-implementation-roadmap.html#phase-02)

## Evidence

| Route or gate | Result |
| --- | --- |
| Sarvam Saaras v4 → Gemini 3.1 Flash-Lite → Sarvam Bulbul v4 Flash | Gemini initially returned HTTP 403 due to a billing issue. After billing was fixed, the primary route passed a synthetic English fixture turn in both the direct and LangGraph arms. |
| Sarvam → GPT-6.1 Terra → Sarvam | One direct-arm and one graph-arm turn completed on the same synthetic English request. Both selected the approved fixture dish and spoke its fixture price. This verifies the text fallback in the fixture harness. |
| Gemini 4 Live and GPT-Realtime-2.1 mini | Native playback and output withholding were not verified. OpenAI model metadata was accessible. Neither route is approved for the pilot. |
| Private phone smoke test | An authenticated phone preview was made available. A synthetic Marathi WebM produced a 4.08 s WAV through the phone harness. No physical-phone results were recorded. |
| ≥90% Marathi required-slot accuracy on ≥60 distinct requests | Unverified. No consented Marathi evaluation set was run. |
| ≤5% false stops on ≥50 playback trials without intended interruption | Unverified. No scored phone speaker or headphone trials are recorded. |
| Client p95 ≤2.0 s on ≥100 turns | Unverified. Server timings and the phone page's browser playback-start estimate are diagnostic. No measured client playback cohort is recorded. |

The paired fixture used direct provider adapters and the same three stages in LangGraph 1.3.1 with tracing disabled and no persistent checkpoints. Stage times below are milliseconds from the local server clock.

| Arm | Capture | Resolve and validate | Release | Total |
| --- | ---: | ---: | ---: | ---: |
| Direct | 1,588 | 1,903 | 1,965 | 5,455 |
| LangGraph | 1,331 | 1,768 | 891 | 4,007 |

The graph arm was 1,448 ms faster in this one sequential pair. Provider timing varied across arms, so this is not an estimate of graph overhead or evidence for the p95 gate. In a later primary-route retest, the direct and graph arms took 5,136 ms and 4,323 ms server-side respectively. Both emitted the approved fixture reply. These timings also exclude phone playback and do not score the latency gate. The AI suite passed 9 tests, including checks that an unapproved dish ID never reaches speech. Ruff and strict mypy passed. Only synthetic audio was used in the recorded runs.

## Reproduce the private fixture run

The benchmark protocol and fixture harness are in the local Phase 02 workspace. This progress update publishes only the decision record to `dev`. With the harness available, run from the repository root with a short synthetic English WAV, configured Sarvam and OpenAI credentials, and output paths outside Git:

```sh
output_dir=$(mktemp -d)
uv run --project services/ai --locked --env-file .env \
  python services/ai/sarvam_voice_smoke.py --text-provider openai --compare \
  /path/to/synthetic.wav "$output_dir/reply.wav"
```

Omit `--text-provider openai` to run the default Gemini route with the Gemini key configured. This CLI makes no customer-facing service available.

## Conditions for reopening voice

- Prove that each native candidate withholds recommendations until validation and recheck. Reject any route that releases output early.
- Run the benchmark protocol with consented Marathi requests and target phones, measuring end-of-turn and first played audio on the client clock. Include the graph arm and count timeouts and failed starts as misses.
- Record an eligible route passing all three gates before enabling voice for pilot outlets. Apply the protocol's private storage and deletion rules to recordings from the retest.
