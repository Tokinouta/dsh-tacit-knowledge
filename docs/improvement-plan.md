# Tacit Knowledge System — Improvement Plan

**Grounding:** `report.md` (reverse-engineered Claude Code v2.1.331 agent-memory implementation) mapped against this plugin's verified current state (`plugin/src/retriever.js`, `plugin/src/learner.js`, `plugin/src/evaluator.js`, `plugin/src/store.js`, `plugin/index.js`).

**Status of this document:** proposed plan, not implemented. Each phase lists the concrete change and where it lands.

---

## 0. The mapping — what Claude Code has, what we have, what's missing

| Blog / binary component | Claude Code v2.1.331 | This plugin today | Verdict |
|---|---|---|---|
| Transcripts (event log) | `sessions/*.jsonl`, grepped narrowly during dreaming | DSH session logs exist but the plugin never reads them | **unused layer** |
| Memory notes (online extraction) | `post_turn_memory` LLM fork w/ anti-hallucination contract, owed queue | regex safety-net (just de-noised) + explicit tool + interview preset | cheap but low ceiling |
| Representations (wikis) | topic files, `[[links]]`, `recall select/synthesize` | flat `policies/` `lenses/` YAML, no links, no synthesize | **missing** |
| Injected context | `MEMORY.md` index, 200-line/25-KB cap + warning banner, one-line hooks | constitution (8 × 1-line) + packet (≤4 items / 1200 tokens, session dedupe) | equivalent, healthy |
| Dreaming (offline consolidation) | `dream` op: 24 h/5-session gating, drift detection, dedupe, delete contradicted, prune index | nothing — candidates accumulate until manual Studio triage | **biggest gap** |
| Safety / validation | size caps, path checks, **credential screening**, write locks | atomic rename only; no caps, no secret screening, no locking | **missing** |
| Telemetry | persisted counters (`tengu_memdir_loaded`, `memories_saved`, dream failed) | `recordTurnActivity` = in-memory Map, cap 60, **lost on restart** | **missing** |
| Deployment | ships in the product | web profile only — recall AND capture never fire in real work | **highest-impact gap** |

The noise fix that just landed (commit `5da8f1a`/`9cc75ac`) solved the *precision* of the online extractor. This plan addresses everything else: making the loop actually run, then closing the dreaming, safety, and measurement gaps the report proves are the production-grade parts.

---

## Phase 1 — Make the loop actually run (foundation, ~1 day)

### P1.1 Deploy to the working profile
The prior diagnosis (`.dsh/diagnosis-recall-never-triggers.md`) measured it: the plugin is bundled only in the `web` profile, so real-work sessions never load the retriever, the gate, or the learner — the whole system is inert outside this repo. Deploy to `superagent` (add the bundle link + restart the user service, which rotates the panel token), then verify with P1.3's activity log that injections start appearing in real sessions. Nothing else in this plan matters if this doesn't happen.

### P1.2 Feed structured signals to the retriever
The pre-step call site passes **only text** (`plugin/index.js:199-210` — `{ workspace, prompt: incomingText }`). Consequences, verified in `plugin/src/retriever.js`:
- `triggers.tools` matches fire only when the tool name literally appears in message text (retriever.js:121); `signals.tools` is never populated at the call site.
- `triggers.path_globs` never match from runtime data (retriever.js:137); `signals.paths` is never populated — while the harness *gives* us @-mentioned paths in the user batch.

Change: harvest from the pre-step payload (a) @-mentioned file paths → `signals.paths`, (b) the planned step's tool name(s) when exposed → `signals.tools`, (c) active skill names → `signals.skills`. This turns the deterministic multi-signal matcher from "text search over policy fields" into what design §5.1 actually specified. Expected effect: tool/path triggers stop depending on lucky substring hits.

### P1.3 Durable activity log
`recordTurnActivity` (store.js:668-679) is an in-memory Map capped at 60 entries, lost at every restart — we currently cannot answer "did this system do anything last week". Add a bounded append-only `activity.jsonl` at the global root (rotate at N MB, keep last 5): every `pre_step_injection`, `gate_block`/`gate_ask`/`gate_require_eval`, `candidate_auto_staged`, and future dream/extract event. This is the substrate for Phase 6 measurement and the drift signals Phase 3 consumes. Privacy note: log ids/reasons, not full user quotes.

---

## Phase 2 — Extraction quality: the `post_turn_memory` analog (~1–2 days, config-gated)

### P2.1 Optional LLM extraction pass
The regex safety net is deliberately cheap and just got precise (3 hits / 84 messages, all genuine). But its ceiling is structural: a regex cannot write a structured `DecisionPolicy` — it stages a quote and a fixed confidence 0.78 for a human to do the real work. Claude Code's answer is a background extraction fork. Ours:
- On a turn-stopping hit (or a queued hit), spawn the existing `tacit-interviewer` preset (or a subagent) in the background with the **anti-hallucination contract from report.md §4, verbatim in spirit**: "You MUST only use content from the last N messages… no grepping source files, no reading code to confirm a pattern exists, no git commands."
- Tool discipline: read-only over the candidate schema + `tacit_propose_candidate`; nothing else.
- Output still lands in the **inbox** — human approves/rejects in Studio. The safety net stays fallback-only (already enforced, index.js:263).
- Config: `learner.llm_extract` (default **false** — token cost is a real decision, see Open Decisions).

### P2.2 Owed-extraction queue
If the turn-stopping moment is aborted or the session dies, the signal is lost. Keep a small persisted queue (global root, bounded) of owed extractions; drain on next plugin boot. (Analog of the `Tt` owed-extraction class.)

### P2.3 Keep the regex layer honest
Every new machine-injection wrapper that appears in the runtime becomes a new self-trigger risk. Maintenance rule: extend `MACHINE_TEXT_PREFIXES` (learner.js:11) + a negative test case for each new wrapper, in the same commit that adopts it.

---

## Phase 3 — Dreaming: the biggest missing piece (~2–3 days)

The report's strongest production proof is that Claude Code ships a first-class consolidation op. Our inbox has no lifecycle: nothing merges near-duplicates, nothing deletes contradicted policies, nothing prunes, nothing detects drift. Plan:

### P3.1 The `dream` pass
A single consolidation run, triggered via `tacit_manage action:"dream"` + an HTTP endpoint (http-api.js already has the surface) + a DSH scheduled task as the cadence driver (DSH has no idle hook; a scheduled task is the honest substitute).

**Gating** (persist `lastConsolidatedAt` in the global root; 10-minute scan throttle):
- run only when ≥24 h and ≥5 sessions have accumulated since the last run — same defaults as the binary, tunable in `config.yaml`.

**Phases** (following the recovered dream prompt, adapted):
1. **Orient** — load index, count items, list inbox.
2. **Gather** — priority order: (a) *drift*: items whose `triggers.keywords` never matched anything in the durable activity log since the last dream, and candidates contradicting an approved policy; (b) *transcripts*: narrowly grep DSH session logs (the never-used transcripts layer) for correction patterns and policy ids — `grep`-style narrow reads, never whole-file loads, exactly like the binary does.
3. **Consolidate** — merge near-duplicate candidates (same trigger surface + same behavioral effect → one candidate, evidence concatenated); resolve contradictions through the existing 4-rule conflict engine (design §5.2) instead of a new one; **delete contradicted facts** (real deletion for auto-staged candidates, status→`contradicted` for human-approved items — reversible); convert relative dates to absolute.
4. **Prune & index** — demote (never hard-delete) items with zero matches across N dreams; rebuild `index.json`; keep the constitution's Tier-1 slice ≤8 (already enforced, retriever.js:45).
5. **Report** — post a dream summary (files touched, merges, deletions, drift list) into the activity log and a Studio banner. "If nothing changed, say so."

**Safety rails:** dry-run mode first (`dream?dryRun=true` prints the plan, touches nothing); every destructive step reversible via trash directory (`.trash/` in global root, 30-day retention) — stronger than the binary, cheaper than regret.

### P3.2 Regression suite as the dream gate
The two-stage preference suite already exists (learner.js `runRegressionSuite`). Wire it into dreaming: confidence decay for items that fail Stage 2 (`confidence *= 0.7`, floor 0.3, surface in Studio) instead of blind deletion; auto-promote candidates that pass both stages *and* dream-merge clean.

---

## Phase 4 — Store safety: report.md §5 analogs (~1 day)

### P4.1 Write validation
`proposeCandidate`/`saveItem` currently accept anything that serializes. Add (all in `store.js`):
- content size cap (100 KB) → `content_too_large`;
- path checks: length ≤1024, ≤20 segments, NFC-normalized, no `.`/`..` (slugifyId already sanitizes ids — extend to all written paths);
- **credential screening**: regex sweep (api keys, tokens, `password=`, private-key headers) over candidate quotes and bodies → refuse with `content_secret` and rotate advice. This matters *now* because the auto-learner writes raw user quotes into YAML files under `$HOME`.

### P4.2 Write locking
Studio HTTP, agent tools, auto-stage, and (soon) dream all write the same YAML tree. Atomic rename prevents corruption but not lost updates (last-writer-wins silently). Add a global-root lockfile with claim/give-back semantics around multi-file operations (dream, index rebuild); single-file saves keep atomic rename. The report's shared-memory overwrite hazard (41/57 facts lost in the LAB benchmark) is exactly this failure.

### P4.3 Injection caps discipline
Packet budget (≤4 items / 1200 tokens, session dedupe) is already the "keep the injected layer small" rule — add a byte-level guard + a warning line when a single item block exceeds ~2000 tokens ("demote detail into a linked topic file" guidance), the analog of the `> WARNING: MEMORY.md is …` banner.

### P4.4 Post-compaction re-anchoring
Claude Code ties memory refresh to compaction (`memory_after_compaction`). Our injected packets get folded by compression and nothing re-injects. Investigate whether DSH exposes a compaction-finished event; if yes, re-run Tier-2 retrieval for the active turn's human text once after compaction. If no event exists, document as future work — do not poll.

---

## Phase 5 — Representation quality (~1–2 days, after Phase 3)

- **P5.1 Links**: add optional `related: [<item-ids>]` to both schemas; render as `See also:` in packets and Studio. Liberal linking encouraged — a `related` id that doesn't exist yet "marks something worth writing later" (the `[[name]]` philosophy).
- **P5.2 `synthesize` retrieval mode**: `tacit_retrieve` currently returns full bodies. Add a mode that, when >N items match weakly, distills them into one paragraph via the Phase-2 LLM path (cheap: it's one bounded call) — the `memory_recall synthesize` analog.
- **P5.3 Typed save guidance**: mirror the binary's `when_to_save`/`how_to_use` per category in the candidate schema (feedback = record from failure AND success, check contradiction against approved policy first; project = only what's not derivable from code/git; convert relative dates). This is the "memory is a prediction" discipline — it raises the odds that what we save is what future turns need.

---

## Phase 6 — Measurement: close the loop (ongoing, cheap once P1.3 exists)

From the durable activity log, compute and show in Studio:
- **Injection→outcome correlation**: gated-tool turns where an injected policy produced a `gate_block`/`ask` — i.e., the system demonstrably changed a decision. This is the only metric that justifies the token spend.
- **Auto-stage precision**: inbox candidates approved vs rejected over time (regression target: keep ≥80% after the noise fix; alert if it degrades).
- **Recall coverage**: turns where a policy *should* have matched (tool/path signals present) but didn't — feeds Phase 3 drift detection and trigger-tuning.
- **Retirement data**: items with zero matches across 30 days — feeds P3.1 Phase 4.
- **Quarterly**: re-run `.dsh/diag-learner-noise.mjs` against fresh transcripts to catch precision regressions early (it already exists and is cheap).

---

## Sequencing & effort

| Order | Item | Effort | Why this order |
|---|---|---|---|
| 1 | P1.1 deploy + P1.3 durable log | 0.5 d | the system is inert without it; measurement substrate |
| 2 | P1.2 structured signals | 0.5 d | multi-signal matcher becomes real; feeds coverage metric |
| 3 | P4.1 credential screening | 0.5 d | auto-stage writes user quotes today — do this before volume grows |
| 4 | P3.1–P3.2 dream (dry-run first) | 2–3 d | biggest gap; inbox hygiene; unlocks retirement data |
| 5 | P2.1–P2.2 LLM extraction (gated) | 1–2 d | after dream, so the inbox it feeds is already clean |
| 6 | P4.2 locking + P4.3/P4.4 | 1 d | concurrency becomes real once dream + extraction run |
| 7 | P5 links/synthesize/guidance | 1–2 d | representation polish after the loop runs |
| 8 | P6 dashboards | ongoing | nearly free once P1.3 lands |

## Open decisions (operator)

1. **Deploy to superagent now?** (P1.1 — rotates the panel token on restart; needs a moment of downtime.)
2. **Enable LLM extraction by default?** Costs tokens per captured correction; the regex net already catches the loud cases. Recommendation: keep off until Phase 3 lands, then A/B for two weeks.
3. **Dream cadence 24 h / 5 sessions** — accept Claude Code's defaults, or align to work rhythm (e.g. nightly)?
4. **Retirement policy**: demote-only (recommended — reversible, auditable) or hard-delete after N clean dreams?
5. **Deletion of contradicted approved items**: status→`contradicted` (recommended) vs true delete?
