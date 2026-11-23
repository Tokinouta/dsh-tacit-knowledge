# `@local/dsh-tacit-knowledge` — Tacit Knowledge Studio for DeepSeek Harness

**`@local/dsh-tacit-knowledge`** is a full-stack Host + Web Client plugin for **DeepSeek Harness (DSH)** that extracts, evaluates, gates, and injects your operational **tacit knowledge** into AI agents.

Unlike flat memory notes (`USER.md` / `MEMORY.md`), tacit knowledge is the hard-won engineering intuition, judgment heuristics, hard taboos, diagnostic perceptual lenses, and intentional operational ambiguities that distinguish an experienced systems engineer from a novice agent following literal instructions.

---

## Key Capabilities

1. **Dual Knowledge Archetypes (Maturity Levels 2 & 3)**
   - **Level 2 `DecisionPolicy` (5-Layer Knowledge Model)**:
     - **Layer 1 — Values & Principles**: Core trade-off ordering and workspace invariants.
     - **Layer 2 — Heuristics & Judgment**: Default engineering rules of thumb and trade-offs.
     - **Layer 3 — Boundaries & Taboos**: Non-negotiable `prohibit` rules, anti-patterns, and gated tool protections.
     - **Layer 4 — Contextual & Social Conventions**: Team, platform, and release-branch workflows (code review, build pipelines, ticketing, docs).
     - **Layer 5 — Intentional Operational Ambiguity**: Decisions where boundaries are deliberately kept open (`intentionally_undefined`) and require escalation rather than premature guessing.
   - **Level 3 `PerceptualLens` (Diagnostic Alignment)**:
     - Teaches agents **what to notice first** (`attention_cues`), **which plausible-sounding stories to reject** (`implausible_stories` with concrete contradicting evidence), and **what order to test hypotheses in** (`hypothesis_sequence`).

2. **Two-Tier Injection + Three-Mode Hard Tool Gate**
   - **Tier 1 Always-On Constitution (`ctx.systemPrompt.section`, `order: 155`)**: Compact standing Layer 1 Values and Layer 3 Mandatory Taboos injected into every turn, plus the 4-step Tacit Knowledge Protocol.
   - **Tier 2 Dynamic Contextual Retrieval (`agent/pre-step`)**: Multi-signal deterministic matching across `workspaces`, `path_globs`, `tools`, `skills`, and `keywords`/`regex` with per-step token budgeting (`1200` tokens default) and within-session deduplication (`<tacit-context-packet>`).
   - **Three-Mode Pre-Execution Hard Gate (`tools/pre-execute`)**: Intercepts high-risk tools (`bash`, `rm`, `curl`, database write clients) with `forbid`, `always_ask`, or `require_evaluation` modes.

3. **Deterministic 4-Rule Conflict Resolution Engine**
   - Resolves competing policies deterministically via:
     1. **Strength**: `mandatory` > `strong` > `default` > `advisory`
     2. **Scope Specificity**: Workspace/path-specific override > Global rule (unless `non_overridable: true`)
     3. **Value Priority Order**: Configured hierarchy in `config.yaml` (`hardware_and_data_safety` > `causal_accuracy_and_evidence` > `abi_and_concurrency_correctness` > ...)
     4. **Escalation**: Automatic `verdict: "escalate"` on unresolved high-strength ties or Layer 5 `intentionally_undefined` triggers.

4. **Dual Elicitation & Continuous Learning**
   - **Live Non-Blocking Capture**: `tacit_propose_candidate` tool stages candidates into the Inbox during conversation without derailing the active task, backed by a zero-cost `agent/turn-stopping` heuristic detector for user rejections, steering, and bilingual correction markers.
   - **Dedicated Contrastive Interviewer**: `/tacit-interview` slash command, `tacit-elicitation` skill, and `Tacit Interviewer` agent preset for comparing Case A vs. Case B decisions.

5. **Web GUI — Tacit Knowledge Studio & Chat Header Pill**
   - **Left-Rail Studio (`sidebar.panellist` + `main:tacit-studio`)**: 5 tabs for **5-Layer Explorer & YAML Editor**, **Candidate Inbox**, **Active Turn Inspector & Gate Simulator**, **Two-Stage Preference Regression Suite Runner**, and **Guide & Tutorials** (the bundled README / User Guide / Tutorials rendered in-panel).
   - **Session Header Pill (`conversation.session.header.utilities`)**: Live badge showing active policies/lenses and pending Inbox candidates.
   - **Theme-Aware UI**: every surface, border, text, and state color rides the host's `--dsw-alias-*` theme tokens (plus scoped `--tacit-*` accents), so the whole Studio and Header Pill follow the DSH light/dark appearance setting automatically — no reload needed.

---

## Documentation Index

| Document | Description |
| --- | --- |
| **[User Guide & Reference](<docs/user-guide.md>)** | Complete reference for the storage layout (`~/.dsh/tacit/`), YAML schemas (`DecisionPolicy`, `PerceptualLens`, `Candidate`, `Regression`, `config.yaml`), Agent Tools (`tacit_*`), Slash Commands, Web GUI Studio, and HTTP API. |
| **[Hands-On Tutorials](<docs/tutorials.md>)** | 7 step-by-step practical tutorials: browsing & simulating rules in the Web GUI, writing a Level 3 `PerceptualLens`, gating high-risk tools with `DecisionPolicy`, contrastive interviewing (`/tacit-interview`), live correction capture, project-scoped overrides, and running the Two-Stage Regression Suite. |
| **[Architecture & Design Specification](<docs/dsh-tacit-knowledge-plugin-design.md>)** | Full architectural specification, Cordis hook wiring, design rationale from the 19-question `/grill-me` design interview, and seed catalog inventory. |
| **[Theoretical Foundation](<docs/chatgpt-share-transfer-tacit-knowledge.md>)** | Original reference notes on tacit knowledge categories, contrastive elicitation, preserving intentional ambiguity, negative knowledge, and preference integration. |

---

## Quick Start

### 1. Verify Plugin Installation & Status

In any DSH conversation, ask the agent or invoke `tacit_manage`:

```json
{
  "action": "status"
}
```

Or run the automated test suite from the terminal:

```bash
node --test plugin/test/locale-labels.test.mjs
```

### 2. Open the Tacit Knowledge Studio in DSH Web GUI

1. Open your DSH Web GUI (`http://127.0.0.1:3080`).
2. Click the **Tacit Knowledge** icon in the **left navigation rail** (or click the **`Tacit · 14 active`** pill in the top-right chat session header).
3. Explore the 5 tabs:
   - **5-Layer Explorer**: Inspect your `DecisionPolicy` and `PerceptualLens` entries, edit YAML live, or click **Promote to Regression Case**.
   - **Candidate Inbox**: Review pending candidates, edit if needed, and click **Approve & Promote**.
   - **Active Turn Inspector & Gate Simulator**: See which rules fired in your session and test hypothetical actions against the 4-rule Conflict Resolution Engine.
   - **Preference Regression Suite**: Click **Run Stage 1 (0-Token Fast)** or **Run Stage 2 (Full Rubric)** to verify all regression cases pass.
   - **Guide & Tutorials**: Read this README, the full User Guide, and the 7 hands-on Tutorials directly inside the Studio — switch the DSH appearance between light and dark and watch the docs restyle instantly.

### 3. Start a Contrastive Elicitation Interview

In any chat session, run:

```text
/tacit-interview contrast
```

Or focus on a diagnostic domain or operational boundary:

```text
/tacit-interview lens deployment-outages
/tacit-interview boundary release-branch-fix-strategy
```

---

## Repository Structure

```text
<repo>/
├── README.md                                    # Project overview & quickstart
├── docs/
│   ├── user-guide.md                            # Complete user & developer reference manual
│   ├── tutorials.md                             # 7 step-by-step hands-on tutorials
│   ├── dsh-tacit-knowledge-plugin-design.md     # Full architecture & design spec
│   └── chatgpt-share-transfer-tacit-knowledge.md# Background theory on tacit knowledge transfer
└── plugin/                                      # @local/dsh-tacit-knowledge DSH bundle
    ├── package.json                             # Bundle manifest (Host + Web Client + Locales + Icon)
    ├── cordis.patch.yml                         # Loader patch entry for dsh-tacit-knowledge
    ├── index.js                                 # Host plugin entry (SystemPrompt, PreStep, PreExecute, TurnStopping, Command, Preset)
    ├── client.js                                # Web GUI Client module (Studio + Session Header Pill)
    ├── icon.svg                                 # 36x36 vector plugin icon
    ├── locale/
    │   ├── en.json                              # English UI strings
    │   └── zh.json                              # Chinese UI strings
    ├── skills/
    │   └── tacit-elicitation/
    │       └── SKILL.md                         # Bundled tacit-elicitation skill
    ├── src/
    │   ├── store.js                             # Two-level YAML store & index.json manager
    │   ├── retriever.js                         # Tier 1 Constitution & Tier 2 multi-signal Retriever
    │   ├── evaluator.js                         # 4-rule Conflict Evaluator & Pre-Execute Gate
    │   ├── learner.js                           # Turn-stopping signal detector & 2-stage Regression Runner
    │   ├── tools.js                             # 4 agent tools (tacit_retrieve, tacit_evaluate, tacit_propose_candidate, tacit_manage)
    │   └── http-api.js                          # 8 authenticated /api/tacit/* HTTP endpoints
    └── test/
        └── locale-labels.test.mjs               # Web client label binding test
```
