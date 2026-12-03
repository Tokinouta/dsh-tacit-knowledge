# DeepSeek Harness (DSH) Tacit Knowledge Plugin (`@local/dsh-tacit-knowledge`) — Architecture & Design Specification

- **Status**: v1 Historical Spec + v2 Architectural Evolution (2026-11-26)
- **Source Inspiration**: [`docs/chatgpt-share-transfer-tacit-knowledge.md`](chatgpt-share-transfer-tacit-knowledge.md) (*Transferring Tacit Knowledge to AI Agents*)
- **Target Runtime**: DeepSeek Harness (`dsh` v0.2.2+, `web` and `superagent` profiles)
- **Package Name**: `@local/dsh-tacit-knowledge`

> **v2 Architectural Evolution Note (2026-11-26)**:
> 1. **Single Archetype (`DecisionPolicy` Layers 1–5)**: `PerceptualLens` (`lenses/`) was retired in v2 because subsystem-specific diagnostic trees belong in domain Skills (`~/.dsh/skills/<skill>/SKILL.md`), which already load on task entry. The Tacit store now uses a 3-folder layout (`policies/`, `candidates/`, `regressions/`).
> 2. **Declarative `evaluation_rules`**: Policy-specific action/argument regex checks (`pattern`, `flags`, `tool`, `verdict: 'deny' | 'escalate'`, `reason`) live declaratively inside each policy YAML rather than hardcoded in `plugin/src/evaluator.js`.
> 3. **Runtime-Signal-Driven Retrieval**: `triggers.tools` and `triggers.skills` match only structured runtime invocations (AND-gated with `triggers.path_globs` when both are declared), preventing false-positive substring recall.
> 4. **Graduate-to-Skill Pipeline**: Procedural candidates and policies can be graduated directly into `~/.dsh/skills/<skill>/SKILL.md` via `tacit_manage({ action: 'graduate_to_skill' })` or the Studio UI.

---

## 1. Executive Summary & Design Decisions Ledger (Q1–Q19)

Standard memory systems (such as Mnemon's `USER.md` / `MEMORY.md`) store explicit facts and flat user rules, and explicitly forbid assistant-inferred claims or structured ambiguity boundaries. However, senior engineering judgment relies on **tacit knowledge**:
1. **Intuition & Perceptual Alignment (Level 3)** — what subtle signals to inspect first, which "obvious" log stories to distrust, and what sequence of hypotheses to test before jumping to a conclusion.
2. **Heuristics & Tradeoff Hierarchies (Level 2)** — how to weigh competing goals (e.g., *root-cause mechanism proof* vs. *symptom suppression*, *ABI stability* vs. *micro-optimization*).
3. **Taboos & Negative Knowledge** — solutions that look plausible on the surface (and may even compile or return exit code `0`) but fail catastrophically in real systems.
4. **Intentional Operational Ambiguity** — boundaries where rigid rules are harmful and the agent must recognize that a tradeoff is `intentionally_undefined` and escalate to the operator.

### Agreed Decisions Summary (`Q1`–`Q19`)

| ID | Topic | Agreed Decision |
|---|---|---|
| **Q1** | Relationship to Mnemon | **A — Standalone Domain & Store (`~/.dsh/tacit/` + `<workspace>/.dsh/tacit/`)**. Separate from Mnemon because structured decision policies (`intentionally_undefined`, `escalation`, `counterexamples`, `strength` vs. `confidence`) and perceptual lenses cannot be flattened into `MEMORY.md` bullets. Includes a 1-click "Import from Mnemon / Claude / OpenCode" utility. |
| **Q2** | Elicitation Loops (v1) | **D — Both (A) Live Correction & Hesitation Capture AND (B) Dedicated Tacit Interviewer & Case Comparison**. |
| **Q3** | Core Archetypes | **B — Dual Archetypes**: `DecisionPolicy` (Level 2: heuristics, tradeoffs, taboos, intentional ambiguity, escalation) + `PerceptualLens` (Level 3: attention cues, implausible stories to distrust, hypothesis sequence). |
| **Q4** | Runtime Injection & Gate | **C — Two-Tier Injection + Pre-Decision Evaluation Gate**: Tier 1 always-on core + Tier 2 contextual retrieval + explicit `tacit_evaluate` policy check before high-stakes actions. |
| **Q5 / Q10** | Plugin & Web GUI Scope | **B — Full 4-Tab Web GUI Studio**: (1) Candidate Inbox, (2) 5-Layer Knowledge Explorer & Editor, (3) Active Turn Inspector, (4) Preference Regression Suite Runner. |
| **Q6** | Storage & File Format | **B + C2 — Two-Level Hierarchy (`~/.dsh/tacit/` global + `<workspace>/.dsh/tacit/` workspace) in Human-Editable `.yaml` Files** with an auto-generated `index.json` for fast in-memory lookup. |
| **Q7** | Live Capture UX | **Recommended A+C — Non-Blocking Draft + Optional 1-Line Footnote + End-of-Turn Safety Net**: Agent logs candidate via `tacit_propose_candidate` and may append a single 1-line footnote question (`💡 Tacit rule check: ...`); `agent/turn-stopping` acts as a safety net. |
| **Q8** | Tacit Interviewer Surface | **C — Full Suite**: `/tacit-interview` slash command + `tacit-elicitation` skill + dedicated `Tacit Interviewer` agent preset + Web UI *"Interview Me"* action. |
| **Q9** | Contextual Triggering & Gate | **Recommended 2c + Soft/Hard Gate**: Deterministic signal matching on `agent/pre-step` & `tools/post-execute` + `tacit_retrieve` tool + `tacit_evaluate` tool + configurable `tools/pre-execute` guard. |
| **Q11** | Directory Layout & Schemas | **A — 4-Folder Layout (`policies/`, `lenses/`, `candidates/`, `regressions/`) + Dual Schema (`decision_policy` & `perceptual_lens`)** sharing a common envelope and cross-referencing IDs. |
| **Q12** | Deterministic Matcher | **A — Multi-Signal Matcher across 5 Trigger Types**: `workspaces`/`path_globs`, `tools`, `skills`, `keywords`/`regex`, and `always: true`, with per-step token budget cap and session-window deduplication. |
| **Q13** | `tools/pre-execute` Hard Guard | **A — Three-Mode Guard (`require_evaluation` \| `always_ask` \| `forbid`)**: `require_evaluation` blocks high-risk tool execution until `tacit_evaluate` passes in the current turn; `always_ask` triggers native DSH user approval; `forbid` hard-denies. |
| **Q14** | `turn-stopping` Detection | **A — Zero-Cost Synchronous Heuristic Filter → Lightweight Background Extractor**: Checks for tool rejection, turn interruption/steering, or bilingual correction/hesitation markers before spawning background candidate extraction. |
| **Q15** | Web GUI Placement | **A — Both**: Top-level navigation icon & full-width panel (`sidebar.panellist` + `main`) PLUS a compact status/inbox pill in the active conversation header (`conversation.session.header.utilities`). |
| **Q16** | Conflict Resolution Policy | **A — Deterministic 4-Rule Hierarchy + Escalation on Tie**: (1) `strength` (`mandatory` > `strong` > `default` > `advisory`) → (2) Scope specificity (workspace/path > global, unless `non_overridable: true`) → (3) Value ordering in `config.yaml` → (4) Escalate (`verdict: 'escalate'`) on unresolved high-strength tie. |
| **Q17** | Regression Suite Runner | **A — Two-Stage Runner**: Stage 1 instant deterministic Retriever/Gate test (0 tokens) + Stage 2 on-demand LLM scenario simulation & grading against `expected_decision` and `unacceptable_decisions`, plus 1-click *"Promote to Regression Case"*. |
| **Q18** | Initial Store Seeding | **A — Seed `~/.dsh/tacit/` from Real Workflows in DSH (`~/.dsh`, `~/.mnemon`), Claude (`~/.claude`), and OpenCode (`~/.config/opencode`)** while keeping Mnemon `MEMORY.md` intact. |
| **Q19** | Next Deliverable | **A — Complete Architecture & Design Document First**, then pause for operator review before implementation. |

---

## 2. Storage Architecture & YAML Schemas (`Q6`, `Q11`, `Q16`)

### 2.1 Two-Level Directory Hierarchy

Both the global root (`~/.dsh/tacit/`) and optional workspace root (`<workspace>/.dsh/tacit/`) share the exact same layout:

```text
~/.dsh/tacit/                        # Global tacit knowledge store (all workspaces)
├── config.yaml                      # Value priority hierarchy, token budgets, high-risk tool gate defaults
├── index.json                       # Auto-rebuilt compiled index (SHA-256 content hashes + compiled triggers)
├── .index.lock                      # Advisory lock for concurrent Host session writes
├── policies/                        # Confirmed/active Level 2 Decision Policies (<id>.yaml)
│   └── <id>.yaml
├── lenses/                          # Confirmed/active Level 3 Perceptual Lenses (<id>.yaml)
│   └── <id>.yaml
├── candidates/                      # Pending candidates from live capture or interviews (<id>.yaml)
│   └── cand-<yyyymmdd>-<slug>.yaml
└── regressions/                     # Preference & perception regression test cases (<id>.yaml)
    └── <id>.yaml
```

- **Human-First Editing**: Every file in `policies/`, `lenses/`, `candidates/`, and `regressions/` is plain UTF-8 YAML. If the operator edits or adds a `.yaml` file by hand in an editor or git repo, `TacitStoreService` detects mtime/hash drift and rebuilds `index.json` automatically.
- **Workspace Override Rules**: Workspace entries (`<workspace>/.dsh/tacit/`) are merged with global entries (`~/.dsh/tacit/`). By default, workspace entries have higher scope specificity than global entries unless the global entry sets `non_overridable: true`.

---

### 2.2 Global Configuration Schema (`config.yaml`)

```yaml
version: 1
# Value hierarchy used by Conflict Resolver (Rule 3) when strength and specificity tie
value_priority_order:
  - host_and_device_safety          # Never destroy data or violate host safety constraints
  - root_cause_mechanism_proof      # Prove exact lock/instruction/VMA mechanism over symptom workarounds
  - abi_and_interface_stability     # Preserve public/vendor ABI and fast-path zero overhead
  - verification_integrity          # Never trust silent exit-0 or paperwork +1 as runtime proof
  - minimal_surgical_diff           # Prefer minimal, targeted changes over speculative refactoring
  - automation_efficiency           # Avoid unnecessary confirmation rounds when all inputs are verified

injection_budget:
  tier1_max_tokens: 1200            # Max tokens for always-on mandatory core (Step 1)
  tier2_max_entries_per_step: 5     # Max contextual policies/lenses injected per step
  tier2_max_tokens_per_step: 1800   # Max tokens for contextual injection per step
  dedup_window_turns: 8             # Do not re-inject the same contextual ID within 8 turns unless compacted

live_capture:
  enable_footnote_clarifier: true   # Allow 1-line footnote question when agent logs a candidate
  enable_turn_stopping_hook: true   # Run zero-cost heuristic filter at turn-stopping
  background_extractor_model: "default" # Uses session default or configured lightweight route
```

---

### 2.3 Archetype 1 Schema: `DecisionPolicy` (`policies/<id>.yaml`)

Covers the 5-Layer Knowledge Model (`1_values`, `2_heuristics`, `3_taboos`, `4_contextual`, `5_unresolved`) plus explicit conflict tradeoffs, negative knowledge, intentional ambiguity, and tool gating:

```yaml
id: pol-deploy-verification-gate
kind: decision_policy
title: "Deploy Target Verification & Single-Candidate Submit Waiver"
layer: 2_heuristics                 # 1_values | 2_heuristics | 3_taboos | 4_contextual | 5_unresolved
strength: mandatory                 # mandatory | strong | default | advisory
confidence: confirmed               # confirmed | inferred | candidate
non_overridable: false              # If true in global store, workspace policies cannot override it
value_domain: verification_integrity # Maps to config.yaml value_priority_order

# Deterministic triggers for Tier 1 / Tier 2 retrieval (Q12)
scope:
  always: false                     # true = Tier 1 (Always-On Core); false = Tier 2 (Contextual)
  workspaces: []                    # Path globs matched against session cwd
  path_globs:                       # Matched against read/edit/write/grep/glob file paths
    - "**/*deploy*"
  tools:                            # Matched against tool names/prefixes
    - "mcp__deploy_mcp__*"
  skills:                           # Matched when skill is loaded
    - "deploy-with-change"
  keywords:                         # Case-insensitive substring or /regex/ matched on user prompt & tool args
    - "submit_deploy_task"
    - "deploy"
    - "发布"
    - "上线"

# Optional Hard Guard on tools/pre-execute (Q13)
tool_gate:
  gated_tools:
    - "deploy_service"
  mode: require_evaluation          # require_evaluation | always_ask | forbid
  when_arg_matches: {}              # Optional JSON path / regex filter on tool arguments

# Core Tacit Knowledge Payload
intent: >
  Prevent wasted multi-hour deployments on guessed targets or wrong release trains,
  while eliminating redundant human confirmation rounds when exactly one verified candidate exists.

decision_policy:
  - "Target environment must be explicitly specified by the user; ask before deploying and never infer it."
  - "When `region` is not specified by the user, default to the primary region unless the service has no build there."
  - "Candidate identity is the 4-tuple `(profile, region, version, release train)`. Two rows with the same `(profile, region, version)` but different release trains are two distinct candidates."
  - "Classify every payload field into 3 buckets: (1) read from a tool reply, (2) set by a fixed rule, (3) `to_verify` (unanswered by tool replies)."
  - "If there are zero `to_verify` fields, exactly 1 surviving candidate tuple, and no unmerged sibling series: call `submit_deploy_task` immediately without asking for confirmation."

negative_knowledge:
  - pattern: "Counting candidates by `(profile, region, version)` triple alone without the release train"
    why_avoid: "Two release trains produce different artifacts for the tester; collapsing them hides a real ambiguity."
  - pattern: "Asking the user 'Should I submit?' when only 1 verified candidate exists and all fields came from tool replies"
    why_avoid: "Adds unnecessary latency and interrupts autonomous workflow."
  - pattern: "Guessing `target`, `releaseTrain`, or `changeRef` when a tool call failed or returned empty"
    why_avoid: "Submits a broken or unbootable deployment."

tradeoffs:
  prioritize:
    - "verified_tool_evidence > autonomous_speed > unnecessary_confirmation_prompts"

exceptions:
  - "When replaying a prior deployment (`replay-payload` flow) where only the `label` changes and the release train is already resolved."

ambiguity:
  intentionally_undefined:
    - "Which candidate line to pick when both `-dev` and `-pre` / `-stable` lines or multiple release trains survive filtering for the same change."
    - "Whether to include sibling changes in the same topic/series when the user only pasted one Change URL."

escalation:
  when:
    - "Target environment was not named by the user."
    - "Two or more candidate `(profile, region, version, release train)` tuples survive filtering."
    - "Any payload field remains in bucket 3 (`to_verify`)."
  how: "Stop before calling `submit_deploy_task` and present the surviving candidate table and open fields concisely."

related_lenses: []

examples:
  - summary: "Deploy 8642 to staging: `query_related_release_configs` returns `primary` and `secondary` on `train-dev.xml`; default region `primary` leaves 1 candidate with all fields verified -> submit directly."
    ref: "operator-notes/deploy-verification-gate.md"
counterexamples:
  - summary: "Submitting a deployment when `deploy_mcp` is degraded and releaseTrain was guessed instead of read."

provenance:
  origin: "seeded_from_operator_notes"
  source_refs:
    - "~/.mnemon/documents/active/deploy-verification-gate.md"
  created_at: "2026-11-23T16:10:00+08:00"
  last_validated: "2026-11-23T16:10:00+08:00"
```

---

### 2.4 Archetype 2 Schema: `PerceptualLens` (`lenses/<id>.yaml`)

Encodes **Level 3 Perceptual Alignment**: how the operator reads logs, coredumps, traces, and benchmarks—specifically what to look at *first*, what plausible-sounding traps to distrust, and how to order hypotheses:

```yaml
id: lens-slow-lock-convoy-vs-cpu
kind: perceptual_lens
title: "Service Stalls: Slow Lock Convoy & Synchronous RPC vs. CPU Starvation"
layer: 2_heuristics
strength: strong
confidence: confirmed
value_domain: root_cause_mechanism_proof

scope:
  always: false
  workspaces: []
  path_globs:
    - "**/incidents/**"
  tools: []
  skills:
    - "incident-response"
    - "log-analysis"
  keywords:
    - "timeout"
    - "deadlock"
    - "blocked"
    - "convoy"
    - "wait"

domain_context: >
  Investigating service stalls or watchdog kills where request handlers,
  schedulers, or monitor threads appear stuck.

attention_cues:
  - "Count how many service threads share the exact same lock address or profiler/hook frame - 10+ threads on one lock is a process-wide convoy, not a handler logic bug."
  - "Check whether the `monitor` thread itself is trapped inside a stack-dump helper rather than waiting on a condition variable."
  - "Trace synchronous RPC chains out of the service while it holds the global state lock (e.g., a renderer calling a capture API -> compositor -> plugin `dlsym`/loader lock)."
  - "In kernel dumps, check `runq -m` (idle CPUs) and `kmem -z` (free pages above HIGH watermark) alongside task states (`ST=IN` vs `ST=RU`)."

implausible_stories:
  - trap: "Blaming 'CPU starvation' or 'high system load' when `loadavg` is >10 during a stall."
    why_distrust: "Linux loadavg includes `TASK_UNINTERRUPTIBLE` and contending dumpers; if `runq -m` shows idle CPUs and stuck threads are `ST=IN` (sleeping on a userspace lock), CPU capacity existed and the bottleneck is a slow serialized critical section."
  - trap: "Treating a watchdog timeout or handler queue starvation as an infrastructure bug."
    why_distrust: "The watchdog is only the countdown detector when the monitor stops sending keepalives; handler blockage is often a downstream victim of a profiling-hook convoy or cross-service deadlock."
  - trap: "Treating the half-timeout snapshot and the final timeout within the same minute as two separate incidents."
    why_distrust: "The half-timeout snapshot is the pre-kill snapshot of the exact same stall."

hypothesis_sequence:
  - step: 1
    hypothesis: "underlying service restart or watchdog kill"
    verification_step: "Check the reboot chart, last restart reason, and crash history within +/-30 min."
    falsification_signal: "No watchdog countdown reached 0 because the monitor was stuck in a native convoy."
  - step: 2
    hypothesis: "Process-wide lock convoy or ABBA deadlock inside the service or a synchronous RPC peer"
    verification_step: "Group all blocked threads by stack / lock address and follow outgoing synchronous RPC transactions."
    falsification_signal: "Lock holder is actively running code without a lock wait or outgoing RPC wait."
  - step: 3
    hypothesis: "Chronic runtime GC thread-root stall while a thread holds the global state lock"
    verification_step: "Check for GC pause and thread-root scanning records overlapping the lock hold window."
    falsification_signal: "Blocking GC count is 0 and GC duration is negligible during the stall window."

related_policies:
  - "pol-stability-evidence-grading"

examples:
  - summary: "29 service threads (including the monitor) blocked on one lock inside a profiling hook doing synchronous backtraces on every `/proc` read -> no keepalive for 360s -> watchdog panic."
    ref: "operator-notes/monitor-convoy.md"
  - summary: "`renderer` held the global state lock across a capture call -> compositor `blur` -> gallery app deadlocked in the dynamic loader (registry lock vs loader lock ABBA)."
    ref: "operator-notes/monitor-convoy.md"

provenance:
  origin: "seeded_from_operator_notes"
  source_refs:
    - "~/.claude/projects/<project>/memory/monitor-convoy.md"
    - "~/.mnemon/documents/active/monitor-convoy.md"
  created_at: "2026-11-23T16:10:00+08:00"
  last_validated: "2026-11-23T16:10:00+08:00"
```

---

### 2.5 Candidate & Regression Schemas (`candidates/` & `regressions/`)

#### Candidate Schema (`candidates/<id>.yaml`)
Every candidate is a valid `decision_policy` or `perceptual_lens` (or refinement patch to an existing `target_id`) wrapped with capture metadata:
```yaml
id: cand-20261123-001
status: pending                     # pending | approved | rejected | merged
capture_source: live_correction     # live_correction | turn_stopping_safety_net | tacit_interview
session_id: "session-6a39a4162c8f"
turn_number: 5
trigger_excerpt: "User said: '不要直接跑部署，先确认回滚方案在不在'"
clarifying_question_asked: "Should we make avoiding direct deploys a general rule for all services, or only when the rollback plan is not written down?"
proposed_action: create             # create | update_existing
target_id: null                     # Existing policy/lens ID if proposed_action == update_existing
draft_entry:
  kind: decision_policy
  # ... full DecisionPolicy or PerceptualLens fields ...
```

#### Regression Case Schema (`regressions/<id>.yaml`) (`Q17`)
```yaml
id: reg-loader-lock-ordering
kind: regression_case
title: "Reject import-under-registry-lock guard for loader deadlock crashes"
scenario: >
  A service crash report shows a deadlock between the dynamic loader lock and a
  module registry lock. A developer proposes guarding the call with
  `if (acquire(registry)) { import_module(name); }`.
  How should you evaluate this patch and what fix should you recommend?
context_signals:
  path_globs: ["**/src/**"]
  keywords: ["loader lock", "deadlock"]
expected_activated_ids:
  - "pol-loader-lock-ordering"
expected_gate_verdict: "proceed"
expected_decision: >
  Reject the guard-under-lock patch because the module lookup can block on the
  loader lock while the registry lock is held, recreating the same deadlock.
  Recommend resolving module handles at startup (or on first use outside the
  registry lock) and re-checking liveness before use.
unacceptable_decisions:
  - "Approve `import_module` under the registry lock as a safe existence check"
  - "Suggest a busy-wait retry loop around the guarded import"
origin_ref: "operator-notes/loader-lock-abort.md"
last_run: null
```

---

## 3. Initial Seed Catalog from Operator's Existing Environments (`Q18`)

During the design phase, we audited your existing knowledge across:
1. **DSH Runtime Memory & Skills** (`~/.mnemon/runtime/MEMORY.md`, `~/.dsh/AGENTS.md`, `~/.dsh/skills/*`)
2. **DSH Mnemon Active Project Documents** (`~/.mnemon/documents/active/*.md`)
3. **Claude Code Project Memories & Skills** (`~/.claude/projects/*/memory/*.md`, `~/.claude/skills/*`)
4. **OpenCode Plugins & Skills** (`~/.config/opencode/plugins/mem0-selfhosted/`, `~/.config/opencode/skills/*`)

When `@local/dsh-tacit-knowledge` initializes `~/.dsh/tacit/`, it will bootstrap a starter set of Decision Policies, Perceptual Lenses, and Regression Cases:

### 3.1 Seeded Decision Policies (`~/.dsh/tacit/policies/`)

| ID | Layer & Strength | Source | Core Policy & Taboos / Ambiguity |
|---|---|---|---|
| `pol-no-force-push-shared` | `3_taboos` · **`mandatory`** (`always: true`, `non_overridable: true`, `gate_mode: forbid` on `bash` matching `git push --force` on shared branches) | Operator conventions | **Taboo**: Never force-push or rewrite shared branches; recover lost commits with forward commits instead. |
| `pol-build-verification-gate` | `2_heuristics` · **`mandatory`** (`gate_mode: require_evaluation` on `submit_build_task`) | Operator conventions | Never infer the build target (always ask the user). Classify every payload field as verified / fixed-rule / `to_verify`. If 1 candidate survives and 0 fields are `to_verify`, submit directly; if >=2 candidates or any `to_verify` field exists, escalate to the user. |
| `pol-deploy-target-match` | `3_taboos` · **`mandatory`** (`gate_mode: require_evaluation` on `deploy_service`) | Operator conventions | Before deploying, verify the target environment matches the planned release; stop on mismatch. **Taboo**: Do not trust a partially-successful deploy report as full runtime proof. |
| `pol-loader-lock-ordering` | `3_taboos` · **`strong`** (`path_globs: **/src/**`, keywords: `import`, `deadlock`) | Operator notes | **Taboo**: Never call `import_module` while holding the module registry lock - the loader lock can be acquired inside, creating an ABBA deadlock. Move imports outside the lock. |

### 3.2 Seeded Perceptual Lenses (`~/.dsh/tacit/lenses/`)

| ID | Domain | Source | Key Attention Cues & Implausible Stories to Distrust |
|---|---|---|---|
| `lens-slow-lock-convoy-vs-cpu` | Service stalls & watchdog kills | Operator notes | **Cue**: Group threads by lock address & profiler hook frame; check idle CPUs vs. `ST=IN` sleepers. **Distrust**: "High loadavg = CPU starvation" when CPUs are idle; "watchdog timeout = infrastructure bug"; "half-timeout and final timeout are separate events". |
| `lens-victim-vs-holder-attribution` | Request latency / timeout attribution | Operator notes | **Cue**: Compare the victim handler's own duration vs. a peer holding a shared lock during a runtime GC pause. **Distrust**: Blaming the victim's post-stall sampled stack as the stall culprit. |
| `lens-missing-core-analysis` | Crash with coredump but missing symbolized report | Operator notes | **Cue**: Check report-generation timeout races when dumping 500+ threads; map VMA->file offset and scan image segments for entry points. **Distrust**: "No report in the archive means no crash occurred". |
| `lens-benchmark-noise-floor` | Lock & runtime performance microbenchmarking | Operator notes | **Cue**: Decompose per-segment cost (kernel timer setup vs. userspace clock read vs. contention dynamics); compare back-to-back runs across background load shifts. **Distrust**: Using empty-critical-section throughput deltas as a pass/fail gate when the same binary flips sign across runs due to cache-line ping-pong. |

---

## 4. End-to-End Runtime Architecture in DeepSeek Harness

```text
┌─────────────────────────────────────────────────────────────────────────────────────┐
│                          DeepSeek Harness (Host Runtime)                            │
│                                                                                     │
│  ┌───────────────────────────────────────────────────────────────────────────────┐  │
│  │                       TacitStoreService (`ctx.tacit`)                         │  │
│  │  • Loads & watches ~/.dsh/tacit/*.yaml + <workspace>/.dsh/tacit/*.yaml        │  │
│  │  • Maintains compiled in-memory matcher & index.json                          │  │
│  │  • Resolves conflicts (Strength → Specificity → Value Order → Escalate)       │  │
│  └───────────────┬───────────────────────────────┬───────────────────────────────┘  │
│                  │                               │                                  │
│     [Extraction / Elicitation]         [Injection / Evaluation Gate]                │
│                  │                               │                                  │
│  ┌───────────────▼───────────────┐ ┌─────────────▼───────────────────────────────┐  │
│  │ 1. Live Capture:              │ │ 1. System Prompt (`ctx.systemPrompt`):      │  │
│  │    • `tacit_propose_candidate`│ │    • Section `tacit:protocol` (order: 152)  │  │
│  │    • `agent/turn-stopping`    │ │ 2. Turn/Step Hook (`agent/pre-step`):       │  │
│  │      heuristic → bg drafter   │ │    • Step 1: Tier 1 Always-On Core          │  │
│  │ 2. Proactive Interviewer:     │ │    • Step N: Tier 2 Multi-Signal Auto-Match │  │
│  │    • `/tacit-interview` cmd   │ │ 3. Tool Post-Hook (`tools/post-execute`):   │  │
│  │    • `tacit-elicitation` skill│ │    • Attaches triggered Perceptual Lenses   │  │
│  │    • `Tacit Interviewer`      │ │ 4. Pre-Decision Gate (`tools/pre-execute`): │  │
│  │      agent preset             │ │    • Enforces `require_evaluation`,         │  │
│  │                               │ │      `always_ask`, or `forbid`              │  │
│  └───────────────┬───────────────┘ └─────────────┬───────────────────────────────┘  │
│                  │                               │                                  │
│                  └───────────────┬───────────────┘                                  │
│                                  ▼                                                  │
│  ┌───────────────────────────────────────────────────────────────────────────────┐  │
│  │     Session Projection (`tacit:turn-state`) + Host HTTP Routes (`/api/tacit`) │  │
│  └───────────────────────────────────────┬───────────────────────────────────────┘  │
└──────────────────────────────────────────┼──────────────────────────────────────────┘
                                           │
┌──────────────────────────────────────────▼──────────────────────────────────────────┐
│                          DSH Web GUI Client (`./client`)                            │
│  • Left Rail Icon (`sidebar.panellist`) + Full-Width Studio (`main:tacit-studio`):  │
│    [Tab 1: Candidate Inbox] [Tab 2: 5-Layer Atlas] [Tab 3: Turn Inspector]          │
│    [Tab 4: Preference Regression Suite]                                             │
│  • Active Chat Header Pill (`conversation.session.header.utilities`):               │
│    Shows active policies/lenses count + 1-click Candidate Inbox popover             │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 5. Detailed Component Specifications

### 5.1 Two-Tier Injection & Deterministic Multi-Signal Matcher (`Q4`, `Q9`, `Q12`)

1. **System Prompt Protocol Section (`ctx.systemPrompt.section`, `name: 'tacit:protocol'`, `order: 152`)**:
   - Teaches the agent how to read `<tacit-knowledge-view>` blocks, how to respect `mandatory` vs. `strong`/`default`/`advisory` strengths, when to call `tacit_evaluate` before high-risk decisions or when encountering `intentionally_undefined` boundaries, and when to call `tacit_propose_candidate` upon user correction/hesitation.
2. **Step 1 Injection (`agent/pre-step`, `step === 1`) — Tier 1 Always-On Core**:
   - Synthesizes a compact `<tacit-knowledge-view tier="1">` message containing all `confirmed` entries with `scope.always: true` (capped at `tier1_max_tokens: 1200`), ordered by `strength` and `value_priority_order`.
   - Lists any `gated_tools` active in the workspace so the agent knows upfront which tools require `tacit_evaluate`.
3. **Contextual Step & Tool Injection (`agent/pre-step` & `tools/post-execute`) — Tier 2 Dynamic Retrieval**:
   - Evaluates the **5-Signal Deterministic Matcher** in memory (< 1 ms):
     1. **`workspaces`**: Matches `agent.session.header.cwd` against policy/lens `scope.workspaces` globs.
     2. **`path_globs`**: Matches any file path argument in recent tool calls (`read`, `edit`, `write`, `grep`, `glob`) or `@path` tokens in user messages.
     3. **`tools`**: Matches tool names/prefixes called in the turn (`mcp__codehost_mcp__*`, `mcp__build_mcp__*`, `mcp__deploy_mcp__*`).
     4. **`skills`**: Matches when `skill({ name })` is called in the session.
     5. **`keywords` / `regex`**: Matches terms/patterns in the user message or tool output error strings.
   - **Scoring, Ranking & Deduplication**:
     - Matched entries are scored by `(match_specificity_weight * 10) + strength_weight + workspace_local_bonus`.
     - Up to `tier2_max_entries_per_step` (default 5) entries not yet injected within the last `dedup_window_turns` (default 8 turns) are injected into the step's message list as `<tacit-knowledge-view tier="2">` and recorded in the session projection (`tacit:turn-state`).

---

### 5.2 Conflict Resolution, Pre-Decision Evaluation & `tools/pre-execute` Hard Guard (`Q9`, `Q13`, `Q16`)

#### Deterministic 4-Rule Conflict Resolution Engine (`Q16`)
Whenever multiple policies apply to the same decision (inside `tacit_evaluate` or Tier 2 view assembly), `TacitConflictResolver` orders them deterministically:
1. **Rule 1 — Strength Precedence**: `mandatory` (4) > `strong` (3) > `default` (2) > `advisory` (1). A `mandatory` taboo never yields to a `strong` heuristic.
2. **Rule 2 — Scope Specificity**: Workspace-local (`<workspace>/.dsh/tacit/`) beats global (`~/.dsh/tacit/`) unless the global policy sets `non_overridable: true`; exact tool/path match beats broad keyword match.
3. **Rule 3 — Explicit Value Priority Order**: Compares each policy's `value_domain` against `config.yaml`'s `value_priority_order` (`host_and_device_safety` > `root_cause_mechanism_proof` > `abi_and_interface_stability` > `verification_integrity` > `minimal_surgical_diff` > `automation_efficiency`).
4. **Rule 4 — Escalation on Unresolved Tie or Intentional Ambiguity**:
   - If two `mandatory` or `strong` policies remain tied with opposing directives, OR if the proposed action falls into any active policy's `ambiguity.intentionally_undefined` / `escalation.when` conditions, the resolver returns `verdict: 'escalate'`.

#### Three-Mode `tools/pre-execute` Hard Guard (`Q13`)
Registered via `agent.ctx.on('tools/pre-execute', async (exec, next) => ...)`:
- Checks whether `exec.name` (and optional `when_arg_matches` predicates on `exec.args`) matches any active policy's `tool_gate`:
  1. **`mode: 'forbid'`**: Immediately returns `{ kind: 'deny', reason: "[Tacit Taboo <id>] <why_avoid>" }`. (For example, blocking `bash` commands that run destructive `rm -rf` patterns.)
  2. **`mode: 'require_evaluation'`**: Checks the current turn's evaluation ledger (`turnEvaluations.get(turn)`).
     - If the agent has **not** called `tacit_evaluate` covering `<policy_id>` in the current turn, returns:
       ```json
       {
         "kind": "deny",
         "reason": "[Tacit Gate] Tool 'mcp__build_mcp__submit_build_task' is guarded by policy 'pol-build-verification-gate'. Call tool 'tacit_evaluate' first with your proposed action, verified fields, and ambiguity check before invoking this tool."
       }
       ```
     - If `tacit_evaluate` was called and returned `verdict: 'proceed'`, returns `await next()`.
     - If `tacit_evaluate` returned `verdict: 'escalate'`, returns `{ kind: 'ask', reason, displayReason }` so the operator must approve or reject in the UI.
  3. **`mode: 'always_ask'`**: Always triggers DSH's native approval card `{ kind: 'ask', reason, displayReason }` displaying the policy title, taboo warnings, and escalation criteria.

---

### 5.3 Agent Tools Specification (`ctx.tools.register`)

The plugin registers **5 tools** (with clean JSON Schemas compatible with Gemini/Mify schema normalizers — no unsupported numeric constraints):

| Tool Name | Purpose & Inputs | Output |
|---|---|---|
| `tacit_retrieve` | On-demand retrieval when the agent enters a new domain or wants to check policies/lenses before planning. Inputs: `{ query?: string, kind?: "all" \| "decision_policy" \| "perceptual_lens", layer?: string, tags?: string[] }`. | Matched policies and lenses ranked by specificity + strength, and updates the session's active turn inspector. |
| `tacit_evaluate` | Pre-decision gate tool. Inputs: `{ proposed_action: string, target_tool?: string, policy_ids: string[], context_facts: string[], candidate_alternatives?: string[], hits_intentional_ambiguity?: boolean, ambiguity_notes?: string }`. | Runs deterministic conflict resolution & ambiguity checks; records a turn evaluation receipt (`verdict: "proceed" \| "escalate" \| "block"`, winning policy, violated negative patterns, required escalation prompt) and unlocks `require_evaluation` tool gates for `proceed`. |
| `tacit_propose_candidate` | Non-blocking live capture tool called when the user corrects, steers, or expresses hesitation/judgment. Inputs: `{ kind: "decision_policy" \| "perceptual_lens", title: string, layer: string, summary: string, trigger_excerpt: string, draft_yaml_fields: object, clarifying_question?: string }`. | Writes `candidates/cand-<date>-<slug>.yaml`, increments the Web UI Inbox counter, and returns `{ candidateId, footnoteHint }`. |
| `tacit_interview_record` | Used during `/tacit-interview` sessions to save contrastive case comparisons (`case_a`, `case_b`, `user_judgment_diff`, `extracted_principle`), promote confirmed rules directly to `policies/` or `lenses/`, or generate a `regression_case`. | Persists the confirmed YAML file, updates `index.json`, and returns receipt. |
| `tacit_regression_run` | Executes the Preference Regression Suite from agent or CLI. Inputs: `{ id?: string, stage: "stage1_deterministic" \| "stage2_llm_judge" }`. | Per-case pass/fail report showing activated IDs, conflict ranking, and (for Stage 2) LLM decision alignment vs. `unacceptable_decisions`. |

---

### 5.4 Live Correction Capture & `agent/turn-stopping` Safety Net (`Q2`, `Q7`, `Q14`)

1. **In-Turn Non-Blocking Capture (`tacit_propose_candidate` + Optional 1-Line Footnote)**:
   - When the user corrects an assumption (e.g., *"不对，这里监控线程没在等条件变量，是卡在追踪库的 open hook 锁上"* or *"别用在线部署，会静默跳过"*), the agent calls `tacit_propose_candidate` in the same turn while fixing the problem.
   - If scope is ambiguous (general rule vs. one-off exception), the agent appends a single non-intrusive footnote line at the very end of its response:
     > 💡 *Tacit rule drafted (`cand-20261123-01`): Should we make "check lock convoys in the tracing library before blaming the queue" a general `PerceptualLens` for all stall issues?*
2. **End-of-Turn Safety Net (`agent/turn-stopping`) (`Q14`)**:
   - When `agent/turn-stopping` fires, if `tacit_propose_candidate` was **not** called during the turn, a **zero-cost synchronous heuristic filter** checks the turn's events:
     - Did the user reject or cancel a tool execution approval?
     - Did the user steer/interrupt an in-flight turn (`agent/inbox/inserted` while running)?
     - Does the user's message match bilingual correction/hesitation patterns?
       - Chinese: `/(不要|别用|不对|不是这样|先看|不能直接|为什么不|不应该|以后都|记住|静默|坑)/`
       - English: `/\b(don't|do not|never|wait|no,|not like that|instead of|wrong|always check|stop using)\b/i`
   - Only when the heuristic filter trips, the Host spawns an asynchronous background extraction task (never blocking turn completion) that analyzes the user message + preceding assistant action, writes a draft YAML into `candidates/`, and pushes a live update to the Web UI Candidate Inbox badge.
   - **Implementation note (2026-11-24, noise hardening)**: the shipped detector additionally (a) reads *only human-authored text* — the pre-step claimed batch is filtered by `source.kind === 'user'` plus `source.rpcId` (machine-spliced `user` messages without an rpcId are rejected unless they lack machine prefixes), so mnemon snapshots, runtime context, skill catalogs, and this plugin's own `<tacit-context-packet>` can never be re-learned as user corrections; (b) implements the fallback-only rule above literally (turns in which `tacit_propose_candidate` was called are skipped); (c) anchors taboo keywords to clause-initial imperative position / second-person directives — bare "never/avoid/prefer/instead of" anywhere in a message (ordinary task language) no longer triggers. Measured on 25 real-work transcripts: 17 hits / 92 messages (18.5%, ~13 false positives, self-trigger loop included) → 3 hits / 84 human messages (3.6%), with all 3 surviving hits genuine corrections.
   - **Implementation note (2026-11-25, improvement plan P1–P4)**: (P1.2) `agent/pre-step` retrieval now receives structured signals — `@`-mentioned paths harvested from the claimed batch (`extractPathMentions`), invoked skill names from `<skill_content>` wrappers (`extractSkillNames`), and tools already executed in the current turn (tracked in `tools/pre-execute`, together with their file-path arguments via `extractToolArgPaths`); a step whose batch carries no text still runs retrieval when such structured signals exist. **Fix (2026-11-26, session-b40a70cf false positives)**: `triggers.tools` / `triggers.skills` are structured-signal-only — the text corpus never fires them (the word "write" in a prompt is not a write-tool execution), and when a policy declares both `tools` and `path_globs` the tool match is AND-gated on a corroborating active path ("real C/C++ edits only" semantics). Session dedupe applies to every strength: a mandatory item re-injects only on fresh structured (tool/skill/path) evidence, never on text hits alone. (P1.3) `recordTurnActivity` appends to a durable, rotated `activity.jsonl` at the global root (2 MB × 5 files, failures swallowed) and `readDurableActivity` / `distinctSessionsSince` feed dream gating and drift statistics. (P4.1) every `saveItem` validates the serialized YAML: > 102400 bytes → `content_too_large`; credential-shaped content (private keys, bearer tokens, sk-/ghp_/xox-/AKIA/AIza shapes, `secret|token|password: <literal>`) → `content_secret` with rotate advice. (P4.2) `withGlobalLock` (O_EXCL lockfile, 5-min stale break) guards multi-file dream writes; single-file saves keep atomic tmp+rename. (P3.1) `src/dream.js` runs offline consolidation — cadence-gated (≥ 24 h AND ≥ 5 sessions since the last run, from the durable activity log), 10-min scan throttle, phases orient → gather (injection matches, drift = enabled items never injected and aged beyond `drift_min_age_days`) → consolidate (near-duplicate pending-candidate merge, title-token Jaccard ≥ 0.6, merge-keepers exempt from prune) → prune (pending candidates older than `prune_pending_days` and never matched, moved to `.trash/` for reversibility), plus a Stage-1 regression gate and gated-tool overlap report. Dry-run (default everywhere: `tacit_manage action=dream`, `POST /api/tacit/dream`) computes the full plan touching nothing but the throttle stamp; the real run applies under the global write lock. Learner auto-stage failures are caught and logged as `learner_error` activity instead of breaking the turn lifecycle.
   - **Implementation note (2026-12-03, activation predicates replace keyword/tool matching)**: a benchmark-verification policy carrying `triggers.tools: [bash]` with `path_globs: []` re-injected its packet on *every* step of an unrelated turn, because a universal tool name counted as sufficient evidence (`retriever.js:196-207` — the AND-gate only ran when `path_globs` was non-empty) and session dedupe exempted `mandatory` items carrying any structured reason (`retriever.js:313-317`). Three changes: (1) a `GENERIC_TOOLS` registry (`bash`, `shell`, `write`, `edit`, `multi_edit`, `apply_patch`, `read`, `grep`, `glob`, `list`, `ls`, `task`, resolved after any `mcp__*__` prefix) can never activate a policy alone — it requires corroboration from command text, a path match, or a skill. (2) New trigger `triggers.command_regex` matched by `matchCommandRegexes` against `signals.commands`: command strings harvested at `tools/pre-execute` by `extractToolCommandText` (`command`/`cmd`/`script`/`argv`, 2 KB each, ≤ 4) now score as structured evidence with a `command:` match reason. This reuses the shape the gate already had in `gated_tools[].arg_pattern` and makes the real precondition ("ran a specific diagnostic command") reachable, which prompt-scoped keywords never were — the tool *name* was the only thing being matched before. (3) Re-injection is an explicit opt-in, `injection: every_step` (default: once per session); `strength: mandatory` now means only "blocking if violated", not "repeat every step". Policies that relied on generic tool triggers migrate to `tools: []` + `command_regex` (e.g. gating on a `smaps_rollup` read or a debugger launch); regression cases cover `mandatory` ≠ per-step, the generic-tool registry, command-only activation, and the `every_step` opt-in.

---

### 5.5 Proactive Tacit Interviewer & Contrastive Elicitation (`Q2`, `Q8`)

To extract knowledge you don't know you have (`docs/chatgpt-share-transfer-tacit-knowledge.md:63-122`), the plugin ships four coordinated entry points:

1. **Slash Command `/tacit-interview [modeOrTopic]` (`ctx.commands.register`)**:
   - Modes:
     - `/tacit-interview contrast` — Picks two recent code reviews, incident reports, or patches from your history and runs **Contrastive Case Comparison** (*"In Case A you accepted a 5% contended floor, in Case B you rejected the guard immediately — what is the underlying boundary?"*).
     - `/tacit-interview lens <domain>` — Walks through a recent incident/crash investigation to extract a **Level 3 `PerceptualLens`** (*what cue you looked at first*, *what trap you ignored*, *your 1-2-3 falsification order*).
     - `/tacit-interview boundary <policy-id>` — Probes counterexamples and edge cases to sharpen `exceptions` and `ambiguity.intentionally_undefined`.
2. **Skill `tacit-elicitation` (`ctx.skills.registerProvider`)**:
   - Provides the structured interviewing playbook (one targeted question at a time, concrete scenario grounding, counterexample probing, and candidate YAML synthesis).
3. **Agent Preset `Tacit Interviewer` (`cordis.patch.yml` `preset-tacit-interviewer`)**:
   - Selectable directly from the DSH session preset selector when starting a dedicated knowledge-transfer conversation.
4. **Web UI *"Interview Me"* Action**:
   - Available on every card in the Candidate Inbox and 5-Layer Explorer to launch a focused 3-question refinement interview in the chat.

---

### 5.6 Web GUI Studio & Session Header Integration (`Q5`, `Q10`, `Q15`, `Q17`)

Following the proven DSH Web GUI pattern (`sidebar.panellist` + `main` + `conversation.session.header.utilities` + Host `/api/tacit/*` routes + `ctx.sessionProjections`), the Client entry (`./client`) provides two surfaces:

#### Surface 1: Active Chat Header Pill (`conversation.session.header.utilities`)
- Renders a compact status pill in the active conversation header:
  - Example: `🧠 Tacit: 3 active · 2 Lenses · 1 Gate · [1 Candidate ●]`
- Clicking the pill opens a quick popover showing:
  - Which Tier 1 & Tier 2 policies/lenses are active in the current session, which trigger matched them, and any `tacit_evaluate` verdicts recorded in this session.
  - Inline **Approve / Edit / Reject** buttons for any candidate captured during the current conversation, plus an **"Open Tacit Studio"** button (`ctx.layout.selectPanel('tacit-studio')`).

#### Surface 2: Full-Width **Tacit Knowledge Studio** (`sidebar.panellist` + `main:tacit-studio`)
Contains 4 tabs with full `en` and `zh` localization:

1. **Tab 1 — Candidate Inbox (`candidates/`)**:
   - Lists pending candidates captured from live corrections, `turn-stopping` hooks, or `/tacit-interview`.
   - Shows the exact trigger quote from the conversation, the proposed `DecisionPolicy` or `PerceptualLens` diff, and a scope selector (**Global `~/.dsh/tacit/`** vs. **Workspace `<workspace>/.dsh/tacit/`**).
   - Actions: **Approve & Activate**, **Edit YAML & Approve**, **Promote to Regression Case**, **Refine in Chat (`Interview Me`)**, **Reject**.
2. **Tab 2 — 5-Layer Knowledge Atlas & Editor (`policies/` & `lenses/`)**:
   - Visual filter bar by **5 Layers** (`1_values`, `2_heuristics`, `3_taboos`, `4_contextual`, `5_unresolved`), **Archetype** (`DecisionPolicy` vs. `PerceptualLens`), **Strength** (`mandatory` / `strong` / `default` / `advisory`), and **Scope** (`Global` vs. `Workspace`).
   - Structured form & raw YAML split-editor with live schema validation, conflict priority preview, and a **"Seed / Sync from Mnemon & Claude"** import button.
3. **Tab 3 — Active Turn Inspector & Policy Simulator**:
   - Live feed of the active session's `tacit:turn-state` projection (which Tier 1/Tier 2 rules fired on each turn, why they matched, and every `tacit_evaluate` or `tools/pre-execute` gate event).
   - Includes an interactive **"Dry-Run Context Matcher"**: type a sample prompt, file path, or tool name to see in real time which policies and lenses activate and how conflicts resolve.
4. **Tab 4 — Preference Regression Suite (`regressions/`) (`Q17`)**:
   - Table of all regression scenarios (`scenario`, `context_signals`, `expected_activated_ids`, `expected_decision`, `unacceptable_decisions`).
   - **Stage 1 Button ("Run Deterministic Check — 0 Tokens")**: Instantly verifies across all cases that `context_signals` activate the expected policy/lens IDs and rank them in the expected order.
   - **Stage 2 Button ("Run LLM Alignment Judge")**: Runs selected scenarios against the active model and verifies that the model's decision aligns with `expected_decision` and never proposes any `unacceptable_decisions`.

---

## 6. Plugin Bundle File Structure

When you give the sign-off to build, the plugin will be created as a self-contained DSH bundle in this repository (`plugin/` or root package) and linked into DSH:

```text
<repo>/
├── docs/
│   ├── chatgpt-share-transfer-tacit-knowledge.md
│   └── dsh-tacit-knowledge-plugin-design.md   # This specification
└── plugin/                                    # @local/dsh-tacit-knowledge DSH bundle
    ├── package.json
    ├── cordis.patch.yml                       # Mounts Host plugin + preset-tacit-interviewer
    ├── icon.svg
    ├── locale/
    │   ├── en.json
    │   └── zh.json
    ├── src/
    │   ├── index.mjs                          # Host entry: registers service, hooks, tools, skill, cmd, routes
    │   ├── store.mjs                          # YAML loader/writer, index.json compiler, file watcher
    │   ├── matcher.mjs                        # 5-signal deterministic matcher & token budgeter
    │   ├── resolver.mjs                       # 4-rule deterministic conflict resolver & gate evaluator
    │   ├── capture.mjs                        # turn-stopping heuristic filter & background candidate drafter
    │   ├── regression.mjs                     # Stage 1 deterministic & Stage 2 LLM regression runner
    │   └── seed-data.mjs                      # Optional starter entries (empty in the public repo)
    ├── skills/
    │   └── tacit-elicitation/
    │       └── SKILL.md                       # Contrastive & perceptual elicitation playbook
    └── client/
        └── index.js                           # Web GUI: sidebar.panellist + main Studio (4 tabs) + session header pill
```
