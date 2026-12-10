# AI service

- Use a pinned LangGraph `StateGraph` for the shared text and voice turn engine. Keep nodes typed and routing explicit. Exclude LangChain agents, ReAct loops, model-selected routes and LangChain model wrappers.
- Call language models through project-owned provider adapters. NestJS is authoritative for menu facts, eligibility, ranking, prices and availability. Validate selections and recheck with NestJS before emitting recommendation text, cards or audio.
- Keep raw guest input in transient invocation context. Save only bounded structured state in Redis with the guest session's absolute expiry of at most four hours. Delete the thread on close and reject late writes. Keep checkpoints outside business PostgreSQL.
- Disable LangSmith. Export OpenTelemetry node timing and outcomes without message contents, prompts, raw audio or checkpoint state.
- Validate cancellation by turn ID and test nodes with fake adapters. Follow the phase boundaries and provider gates in the architecture and roadmap.
