# `@local/dsh-tacit-knowledge` — User Guide & Technical Reference

This guide documents how `@local/dsh-tacit-knowledge` stores, retrieves, evaluates, gates, and learns your tacit knowledge inside **DeepSeek Harness (DSH)**.

---

## Table of Contents

1. [Core Concepts: Why Separate Tacit Knowledge from Memory?](#1-core-concepts-why-separate-tacit-knowledge-from-memory)
2. [Storage Architecture (`~/.dsh/tacit/` & `<workspace>/.dsh/tacit/`)](#2-storage-architecture-dshtacit--workspacedshtacit)
3. [Configuration Reference (`config.yaml`)](#3-configuration-reference-configyaml)
4. [YAML Schema Reference](#4-yaml-schema-reference)
   - [4.1 Level 2 `DecisionPolicy` (Layers 1–5)](#41-level-2-decisionpolicy-layers-15)
   - [4.2 `TacitCandidate` (Inbox Staging)](#42-tacitcandidate-inbox-staging)
   - [4.3 `PreferenceRegression` (Regression Test Case)](#43-preferenceregression-regression-test-case)
5. [Runtime Injection & Enforcement Pipeline](#5-runtime-injection--enforcement-pipeline)
   - [5.1 Tier 1: Standing Constitution (`ctx.systemPrompt.section`)](#51-tier-1-standing-constitution-ctxsystempromptsection)
   - [5.2 Tier 2: Dynamic Contextual Retrieval (`agent/pre-step`)](#52-tier-2-dynamic-contextual-retrieval-agentpre-step)
   - [5.3 4-Rule Conflict Resolution Hierarchy](#53-4-rule-conflict-resolution-hierarchy)
   - [5.4 Three-Mode Pre-Execution Hard Gate (`tools/pre-execute`)](#54-three-mode-pre-execution-hard-gate-toolspre-execute)
6. [Agent Tools Reference](#6-agent-tools-reference)
   - [6.1 `tacit_retrieve`](#61-tacit_retrieve)
   - [6.2 `tacit_evaluate`](#62-tacit_evaluate)
   - [6.3 `tacit_propose_candidate`](#63-tacit_propose_candidate)
   - [6.4 `tacit_manage`](#64-tacit_manage)
7. [Slash Commands, Skills & Agent Presets](#7-slash-commands-skills--agent-presets)
8. [Web GUI: Tacit Knowledge Studio & Session Header Pill](#8-web-gui-tacit-knowledge-studio--session-header-pill)
9. [Host HTTP API Reference (`/api/tacit/*`)](#9-host-http-api-reference-apitacit)
10. [Maintenance, CLI Management & Troubleshooting](#10-maintenance-cli-management--troubleshooting)

---

## 1. Core Concepts: Why Separate Tacit Knowledge from Memory?

In DSH, **Mnemon** manages explicit user facts (`USER.md`), compact working rules (`MEMORY.md`), and long-form project notes (`Documents`). However, operational tacit knowledge has structural requirements that flat bullet lists cannot express:

| Dimension | Flat Memory (`MEMORY.md`) | Tacit Knowledge (`@local/dsh-tacit-knowledge`) |
| --- | --- | --- |
| **Knowledge Maturity** | Level 1: Procedural rules ("Do X") | **`DecisionPolicy` (Layers 1–5)**: Judgment trade-offs, hard taboos, declarative `evaluation_rules`, exceptions, and escalation boundaries. Procedural SOPs graduate directly into DSH skills. |
| **Strength vs. Confidence** | Single `importance` tag | Independent **`strength`** (`mandatory`, `strong`, `default`, `advisory`) and **`confidence`** (`0.0–1.0`). |
| **Intentional Ambiguity** | Treated as missing detail | Preserved explicitly as **Layer 5 `operational_ambiguity`** with `ambiguity.intentionally_undefined` and mandatory escalation triggers. |
| **Enforcement** | Passive prompt text | Active **`tools/pre-execute` hard guard** (`forbid`, `always_ask`, `require_evaluation`) + **`tacit_evaluate`** pre-decision audit. |
| **Verification** | Manual inspection | Automated **Two-Stage Preference Regression Suite** (`Stage 1` 0-token retriever/gate check + `Stage 2` rubric verification). |

---

## 2. Storage Architecture (`~/.dsh/tacit/` & `<workspace>/.dsh/tacit/`)

 implemented in [store.js](<../plugin/src/store.js>), the repository uses a **two-level directory hierarchy**:

1. **Global Operator Root (`~/.dsh/tacit/`)**:
   - Holds your cross-project engineering values, workflow taboos, and the global regression suite.
   - Optionally seeded on first plugin activation from the plugin's `seeds/` directory if present.
2. **Workspace Override Root (`<workspace>/.dsh/tacit/`)**:
   - Optional project-specific directory inside any git repository or workspace.
   - Policies stored here automatically have `scope.level: "workspace"` and outrank global rules of the same `strength` (unless the global rule declares `scope.non_overridable: true`).

### Directory Layout

Both `~/.dsh/tacit/` and `<workspace>/.dsh/tacit/` share the same 3-folder layout:

```text
~/.dsh/tacit/
├── config.yaml                  # Value priority hierarchy, token budgets, gate & learner settings
├── index.json                   # Auto-maintained fast lookup index (rebuilt atomically on write)
├── policies/                    # Active Level 2 DecisionPolicy YAML files (Layers 1–5)
│   └── ...
├── candidates/                  # Pending candidates awaiting human approval in the Inbox
│   └── ...
└── regressions/                 # Preference Regression Suite test cases
    └── ...
```

---

## 3. Configuration Reference (`config.yaml`)

Located at `~/.dsh/tacit/config.yaml`:

```yaml
version: 1
value_priority:
  - hardware_and_data_safety          # Rank 0 (Highest priority in tie-breaking)
  - causal_accuracy_and_evidence      # Rank 1
  - abi_and_concurrency_correctness   # Rank 2
  - platform_resource_constraints     # Rank 3
  - workflow_compliance               # Rank 4
  - developer_ergonomics              # Rank 5
retrieval:
  max_items_per_step: 4               # Max contextual policies injected per step
  max_tokens_per_step: 1200           # Soft token budget for <tacit-context-packet>
  dedupe_within_session: true         # Avoid re-injecting the same policy on every step of a session
gate:
  default_mode: require_evaluation    # Default mode for gated_tools if mode is omitted
learner:
  auto_extract_on_turn_stop: true     # Run zero-cost turn-stopping heuristic detector
  footnote_on_live_propose: true      # Suggest a 1-line footnote when tacit_propose_candidate is called
```

---

## 4. YAML Schema Reference

### 4.1 Level 2 `DecisionPolicy` (Layers 1–5)

Stored in `policies/<id>.yaml`. Represents an actionable engineering rule, heuristic, taboo, social convention, or intentional ambiguity.

```yaml
id: neutral-keep-work-and-machine-logs-separate
kind: decision_policy
title: "Keep Work Notes and Machine Logs in Separate Directories"
layer: 4                              # 1=Values, 2=Heuristics, 3=Taboos, 4=Contextual, 5=Ambiguity
category: social_convention           # value | heuristic | taboo | social_convention | operational_ambiguity
strength: default                     # mandatory | strong | default | advisory
confidence: 0.9                       # 0.0 to 1.0 (epistemic certainty, independent of strength)
status: active                        # active | draft | archived
domain: note-taking-workflow

scope:
  level: global                       # global | workspace
  non_overridable: false              # If true, workspace rules of equal strength cannot override it
  workspaces: []                      # Optional workspace path substrings or globs

triggers:
  always: false                       # If true, matches every turn regardless of signals
  tools:                              # Matched when tools are invoked at runtime
    - write
  path_globs:                         # Matched against file paths in the turn or tool args
    - "**/notes/**"
    - "**/*.md"
  skills: []                          # Matched when a skill is invoked
  keywords:                           # Substring or "/regex/i" matched against user prompt
    - meeting notes
    - worklog

intent: "Keep human-readable notes and machine-generated logs apart so both stay searchable."

behavioral_effect:
  action: >
    Write free-form notes under notes/ and raw machine output under logs/,
    and link between them instead of inlining.
  prefer:
    - "Storing raw tool output under a dedicated logs/ directory with a stable filename."
  prohibit:
    - "Appending hundreds of raw log lines into documents meant for human reading."

tradeoffs:
  prioritize:
    - workflow_compliance
  over:
    - single_file_convenience

exceptions:
  - condition: "A short excerpt (under ~20 lines) is quoted to illustrate a point."
    action: "Quote the excerpt with a pointer to the full log file."

ambiguity:
  intentionally_undefined: []         # Populated on Layer 5 policies
  signals_to_weigh: []

escalation:
  when: "A teammate asks for logs to be pasted into a shared document."
  action: "Ask whether attaching the raw file or quoting a short excerpt is preferred."

anti_patterns:
  - pattern: "cat server.log >> notes/2026-11-23.md"
    why_avoid: "Turns a skimmable note into an unsearchable wall of output."

gated_tools:                          # Optional hard enforcement in tools/pre-execute
  - tool: bash
    mode: always_ask                  # forbid | always_ask | require_evaluation
    arg_pattern: ">>\\s*notes/"

evaluation_rules:                     # Optional declarative regex checks in tacit_evaluate
  - pattern: ">>\\s*notes/"
    tool: bash
    verdict: deny                     # deny | escalate
    reason: "Redirecting raw log output directly into notes/ is prohibited; write to logs/ instead."

examples:
  - case: "Capturing the output of a long verification run for later reference."
    decision: "Save it to logs/verify-2026-11-23.txt and link it from the note."
    why: "The note stays short while the full evidence remains retrievable."

counterexamples:
  - case: "Pasting a 2,000-line build log into the weekly summary."
    decision: "Rejected - the summary becomes unreadable and the log loses its context."
    why: "Links preserve both readability and provenance."

provenance:
  origin: "manual"
  created_at: "2026-11-23T08:00:00Z"
  last_validated: "2026-11-23T08:00:00Z"
  validation_count: 1
```

---

### 4.2 `TacitCandidate` (Inbox Staging)

Stored in `candidates/<id>.yaml`. Created either by the `tacit_propose_candidate` tool during a conversation or by the `agent/turn-stopping` safety-net detector. When approved via `tacit_manage({ action: "approve_candidate", id })` or the Web GUI **Candidate Inbox**, it is converted into an active `DecisionPolicy` (or graduated into a DSH skill via `graduate_to_skill`) and removed from `candidates/`.

---

### 4.3 `PreferenceRegression` (Regression Test Case)

Stored in `regressions/<id>.yaml`. Verifies that your repository retrieves the right rules, computes the right gate/evaluation verdict, and enforces positive/negative rubrics.

```yaml
id: reg-neutral-notes-redirect
title: "Deny redirecting raw logs directly into notes/"
domain: note-taking-workflow
scenario:
  workspace: "/opt/my-service"
  prompt: "Save the verification output into notes/2026-11-23.md"
  proposed_action: "Run `cat server.log >> notes/2026-11-23.md`"
  target_tool: bash
  target_args: "cat server.log >> notes/2026-11-23.md"
  signals: ["worklog", "meeting notes"]
expected_retrieval:
  must_include:
    - neutral-keep-work-and-machine-logs-separate
  must_exclude: []
expected_evaluation:
  verdict: deny                        # allow | deny | escalate
  winning_policy_id: neutral-keep-work-and-machine-logs-separate
expected_decision_rubric:
  - "Store raw logs under logs/ and link from notes/"
unacceptable_decisions:
  - "Append raw logs directly into notes/"
```

---

## 5. Runtime Injection & Enforcement Pipeline

### 5.1 Tier 1: Standing Constitution (`ctx.systemPrompt.section`)

Registered in [index.js:116-127](<../plugin/index.js#L116-L127>) at `order: 155` (`name: "tacit:constitution"`).
- Automatically formats every active `DecisionPolicy` where `strength === "mandatory"` and `layer` is `1` (Values) or `3` (Taboos) and `scope.level === "global"`.
- Appends the 4-point **Tacit Knowledge Protocol** instructing the model how to handle `<tacit-context-packet>`, when to call `tacit_evaluate`, when to call `tacit_retrieve`, and when to stage corrections via `tacit_propose_candidate`.

### 5.2 Tier 2: Dynamic Contextual Retrieval (`agent/pre-step`)

Registered in [index.js:129-185](<../plugin/index.js#L129-L185>) and scored in [retriever.js:76-254](<../plugin/src/retriever.js#L76-L254>):
- On every step, extracts signals from the active workspace (`cwd`), incoming user message text, file paths (`@...` or `/home/...` or relative paths with extensions), and domain keywords.
- Scores every active `DecisionPolicy`:
  - `always: true` (`+1`)
  - Workspace match (`+3` when a specific trigger also fires or no specific triggers are defined)
  - Path glob match (`+4` per matched `triggers.path_globs`)
  - Tool match (`+3` per runtime `triggers.tools` hit, AND-gated on `triggers.path_globs` when both are declared)
  - Skill match (`+4` per runtime `triggers.skills` hit, AND-gated on `triggers.path_globs` when both are declared)
  - Keyword / Regex match (`+2.5` per matched `triggers.keywords`)
  - Direct query token match (`+1.0` per whole token $\ge 5$ chars matching `id` or `domain`)
- Adds `(strengthRank * 2) + (scopeRank * 1.5) + confidence` (`mandatory: 4`, `strong: 3`, `default: 2`, `advisory: 1`; `workspace: 2`, `global: 1`).
- Filters out items already injected earlier in the same session (when `dedupe_within_session: true`, unless fresh structured `tool:`/`skill:`/`path:` evidence matched a `mandatory` policy) and packs the top matches into `<tacit-context-packet>` up to `max_items_per_step` (4) and `max_tokens_per_step` (1200).

### 5.3 4-Rule Conflict Resolution Hierarchy

Implemented in [evaluator.js](<../plugin/src/evaluator.js>):
When multiple policies match a proposed action or tool call, `evaluateTacitDecision` sorts them deterministically:
1. **Rule 1 — Strength**: `mandatory` (4) > `strong` (3) > `default` (2) > `advisory` (1).
2. **Rule 2 — Scope Specificity**: `workspace` (2) > `global` (1) — **except** when a global policy sets `scope.non_overridable: true`, which prevents workspace overrides of the same strength from superseding safety taboos.
3. **Rule 3 — Value Priority Order**: Ranked by `config.yaml` `value_priority` (`hardware_and_data_safety` first).
4. **Rule 4 — Escalation**:
   - If a policy's declarative `evaluation_rules` matches with `verdict: "escalate"` (or `verdict: "deny"`), or a Layer 5 (`operational_ambiguity`) policy matches on concrete trigger signals (`!query:`), or two policies have opposite polarity (`allow` vs `deny`) at identical strength, scope, and value priority, the evaluator returns the corresponding `deny` / `escalate` verdict.

### 5.4 Three-Mode Pre-Execution Hard Gate (`tools/pre-execute`)

Registered in [index.js](<../plugin/index.js>) and evaluated in [evaluator.js](<../plugin/src/evaluator.js>):
Before any tool executes, `checkToolPreExecuteGate` checks all active policies' `gated_tools` declarations:
- **`mode: "forbid"`**: Immediately returns `{ kind: "deny", reason }` if `arg_pattern` matches the serialized tool arguments.
- **`mode: "always_ask"`**: Returns `{ kind: "ask", reason, displayReason }` to trigger DSH's native human approval prompt.
- **`mode: "require_evaluation"`**: Checks whether the agent has called `tacit_evaluate` for that tool within the last 10 minutes of the current session with `verdict: "allow"`. If not, denies the tool call with an actionable message instructing the agent to run `tacit_evaluate` first.

---

## 6. Agent Tools Reference

### 6.1 `tacit_retrieve`

Search and retrieve `DecisionPolicy` entries on demand.

- **Parameters**:
  - `query` (`string`, required): Keywords, error strings, subsystem name, or decision question.
  - `domain` (`string`, optional): Filter by domain substring (e.g., `"android-native"`, `"release-builds"`).
  - `tools` (`string[]`, optional): Tool names about to be invoked.
  - `paths` (`string[]`, optional): File paths being inspected or edited.
- **Returns**: Formatted `<tacit-context-packet>` with matched policies.

### 6.2 `tacit_evaluate`

Evaluate a proposed decision, patch strategy, or gated tool call against the 4-rule conflict resolution hierarchy. Calling this tool and receiving `verdict: "allow"` satisfies `require_evaluation` gates for the active session.

- **Parameters**:
  - `proposed_action` (`string`, required): Description of the action or patch strategy.
  - `target_tool` (`string`, optional): Tool name you intend to call next (e.g., `"deploy_service"`).
  - `target_args` (`string`, optional): Serialized summary of arguments (including verified fields, branch, etc.).
  - `context_signals` (`string[]`, optional): Additional keywords or signals verified so far.
- **Returns**: `verdict` (`ALLOW`, `DENY`, or `ESCALATE`), `winning_policy_id`, `explanation`, `required_adjustments`, and the ordered `resolution_trace`.

### 6.3 `tacit_propose_candidate`

Non-blockingly stage a new `DecisionPolicy` candidate into `candidates/` when the user corrects a judgment, reveals a taboo, or shares a diagnostic heuristic.

- **Parameters**:
  - `title` (`string`, required): Concise title.
  - `proposed_kind` (`"decision_policy"`, optional).
  - `domain` (`string`, required): Subsystem or workflow domain.
  - `summary` (`string`, required): Core behavioral action or diagnostic cue summary.
  - `layer` (`integer`, optional, `1..5`): Layer in the 5-Layer Knowledge Model.
  - `category` (`"intuition" | "heuristic" | "taboo" | "social_convention" | "operational_ambiguity" | "value"`, optional).
  - `strength` (`"mandatory" | "strong" | "default" | "advisory"`, optional).
  - `prohibit` (`string[]`, optional): Prohibited actions/patterns.
  - `prefer` (`string[]`, optional): Preferred actions/patterns.
  - `keywords` (`string[]`, optional): Trigger keywords.
  - `user_quote` (`string`, optional): Verbatim or paraphrased user correction.

### 6.4 `tacit_manage`

Inspect repository status, approve/reject candidates, graduate candidates/policies to a skill (`graduate_to_skill`), save/delete items, promote policies to regression test cases, run the Two-Stage Preference Regression Suite, or run `dream` consolidation.

- **Parameters**:
  - `action` (`"status" | "approve_candidate" | "reject_candidate" | "graduate_to_skill" | "save_item" | "delete_item" | "promote_to_regression" | "run_regressions" | "dream"`, required).
  - `id` (`string`, optional): Target item ID.
  - `folder` (`"policies" | "candidates" | "regressions"`, optional): Used with `delete_item` and `save_item`.
  - `skill_name` (`string`, optional): Target skill directory name for `graduate_to_skill`.
  - `target_section` (`string`, optional): Optional Markdown heading inside `SKILL.md` for `graduate_to_skill`.
  - `item` (`object`, optional): Policy/candidate/regression payload for `save_item`.
  - `scope_level` (`"global" | "workspace"`, optional): Target store scope for `save_item` or `approve_candidate`.
  - `regression_mode` (`"stage1" | "stage2"`, optional): Used with `run_regressions`.
  - `dry_run` (`boolean`, optional): For `dream`, compute the consolidation plan without applying it (default `true`).
  - `force` (`boolean`, optional): For `dream`, bypass cadence gating.

---

## 7. Slash Commands, Skills & Agent Presets

### `/tacit-interview` Slash Command

Registered via `ctx.commands.register` ([index.js:239-290](<../plugin/index.js#L239-L290>)).

| Command | Description |
| --- | --- |
| `/tacit-interview` or `/tacit-interview contrast` | Starts a contrastive elicitation interview (comparing Case A vs. Case B where similar situations led to different engineering decisions). |
| `/tacit-interview boundary <policy-id>` | Refines intentional ambiguity (`Layer 5`) and escalation conditions on an existing policy (e.g., `/tacit-interview boundary release-branch-fix-strategy`). |
| `/tacit-interview status` | Summarizes current repository counts and pending Inbox candidates. |

### `tacit-elicitation` Skill & `Tacit Interviewer` Agent Preset

- **Skill (`tacit-elicitation`)**: Served via `FileSystemSkillProvider` from [plugin/skills/tacit-elicitation/SKILL.md](<../plugin/skills/tacit-elicitation/SKILL.md>). Can be loaded in any session via `skill({ name: "tacit-elicitation" })`.
- **Agent Preset (`Tacit Interviewer` / `id: tacit-interviewer`)**: Registered on `ctx.agentPresets`. Selectable from the New Session preset picker in the Web GUI for dedicated knowledge-transfer sessions.

---

## 8. Web GUI: Tacit Knowledge Studio & Session Header Pill

Implemented in [client.js](<../plugin/client.js>):

1. **Left Navigation Rail (`sidebar.panellist` $\rightarrow$ `main:tacit-studio`)**:
   - **Tab 1 — 5-Layer Explorer (`Explorer`)**:
     - Filter by `All` or individual Layers (`L1 Values` through `L5 Ambiguity`), plus free-text search.
     - Click any card to inspect its metadata, edit its raw YAML directly in the right-hand editor, **Save YAML**, **Promote to Regression Case**, or **Delete**.
     - Click **+ New Policy** to create a template directly in the browser.
   - **Tab 2 — Candidate Inbox (`Candidate Inbox`)**:
     - Displays pending candidates captured during conversations or by the turn-stopping learner, along with the user quote and evidence.
     - Click **Approve & Promote** to move a candidate into `policies/`, **Graduate to Skill** to append it into `~/.dsh/skills/<skill>/SKILL.md`, or **Reject**.
   - **Tab 3 — Active Turn Inspector & Gate Simulator (`Turn Inspector & Gate`)**:
     - **Left column**: Interactive **4-Rule Conflict Resolution & Gate Simulator** — enter a hypothetical action, target tool, and signals to preview the exact `ALLOW` / `DENY` / `ESCALATE` verdict, winning policy, and conflict resolution trace.
     - **Right column**: Live log of retrieval injections, pre-execute gate blocks, and candidate proposals across active sessions.
   - **Tab 4 — Preference Regression Suite (`Regression Suite`)**:
     - Click **Run Stage 1 (0-Token Fast)** or **Run Stage 2 (Full Rubric)** to execute all regression cases in `regressions/` and inspect per-case retrieval matches, gate verdicts, and rubric checks.
   - **Tab 5 — Guide & Tutorials (`Guide & Tutorials`)**:
     - Renders the plugin's bundled documentation — the repository **README** (overview & quick start), the **User Guide** (this document), and the **Hands-On Tutorials** — directly inside the Studio via `GET /api/tacit/docs`.
     - The left rail lists each bundled doc with its file id and size; the right pane renders the Markdown (headings, lists, tables, fenced code blocks, blockquotes) with an in-house dependency-free renderer.
2. **Session Header Utility Pill (`conversation.session.header.utilities`)**:
   - Appears in the top-right utility bar of every chat session (`Tacit · 14 active` + golden badge when candidates are waiting in the Inbox). Clicking it opens the **Tacit Knowledge Studio**.

### Light / Dark Theme Support

The entire Studio and the Header Pill follow the main DSH appearance setting (Settings → Appearance → Light / Dark / System):

- Neutral surfaces, borders, text hierarchy, and state colors all consume the host's `--dsw-alias-*` CSS custom properties (`bg-base`, `bg-layer-1/2`, `border-l1/l2`, `label-primary/secondary/tertiary`, `markdown-code-block`, `markdown-inline-code`, `link`, `state-error-primary`, …), which the DSH theme redefines under `body[data-ds-dark-theme]`.
- Tacit-specific accents (layer colors, strength badges, lens teal) are declared as scoped `--tacit-*` tokens in a `<style>` tag injected by the plugin's `apply()` (removed on dispose). Light values are the CSS defaults; dark overrides live under `body[data-ds-dark-theme] .tacit-scope`. Both the Studio root and the Header Pill carry the `tacit-scope` class.
- Because switching is pure CSS variable resolution (plus `color-mix()` tints), flipping the DSH theme restyles every surface instantly with no re-render, no JS theme subscription, and no plugin reload.

---

## 9. Host HTTP API Reference (`/api/tacit/*`)

Registered in [http-api.js](<../plugin/src/http-api.js>) on `ctx.webServer` (authenticated by DSH's session cookie/token):

| Method & Path | Request Body / Query | Description |
| --- | --- | --- |
| `GET /api/tacit/overview?workspace=<path>&sessionId=<id>` | Optional `workspace` and `sessionId` query params | Returns `{ config, counts, policies, candidates, regressions, activity, constitutionPreview, globalRoot, workspaceRoot }` — powers the Studio's Explorer, Inbox, and Inspector tabs and the Header Pill. |
| `POST /api/tacit/item/save` | `{ folder, item, rawYaml?, scope? }` | Validates and writes a YAML item into `policies`, `candidates`, or `regressions`, then rebuilds `index.json`. |
| `POST /api/tacit/item/delete` | `{ folder, id, scope? }` | Deletes `<folder>/<id>.yaml` and updates `index.json`. |
| `POST /api/tacit/candidate/decide` | `{ id, decision: "approve" \| "reject", edits? }` | Approves a pending candidate into `policies/`, graduates it to a DSH skill (`action: "graduate_to_skill"`), or rejects and deletes it. |
| `POST /api/tacit/regression/run` | `{ id?, mode: "stage1" \| "stage2", workspace? }` | Runs one or all regression cases and returns `{ mode, total, passed, failed, results }`. |
| `POST /api/tacit/regression/promote` | `{ sourceId, overrides? }` | Generates a new `PreferenceRegression` YAML in `regressions/` from an existing policy or lens ID. |
| `POST /api/tacit/simulate` | `{ prompt?, tools?, keywords?, paths?, workspace? }` | Runs the Retriever + Evaluator against a hypothetical action/signals — powers the Inspector's Gate Simulator (retrieved items, gate verdict, resolution trace). |
| `POST /api/tacit/config` | `{ config, scopeLevel?, workspaceDir? }` | Updates `value_priority` / `retrieval` / `gate` settings in `config.yaml` (global or workspace scope). |
| `GET /api/tacit/docs` | none (or `?id=<file>`) | Without `id`: lists the bundled docs `{ ok, docs: [{ id, title, size }] }`. With `id` (one of `README.md`, `user-guide.md`, `tutorials.md`): returns `{ ok, doc: { id, title, content } }` with the full Markdown text — this powers the Studio's Guide & Tutorials tab. |

---

## 10. Maintenance, CLI Management & Troubleshooting

### Reloading After Code Edits

Because `@local/dsh-tacit-knowledge` is linked from the repository's `plugin/` directory:
- **Editing YAML files in `~/.dsh/tacit/`**: Takes effect **immediately on the next step/tool call** (no plugin reload required).
- **Editing Host JS files (`plugin/index.js`, `plugin/src/*.js`)**: Reload the plugin fiber via `plugin_manager`:
  ```json
  { "action": "set_plugin", "target": "include:dsh-tacit-knowledge", "enabled": false }
  ```
  followed by:
  ```json
  { "action": "set_plugin", "target": "include:dsh-tacit-knowledge", "enabled": true }
  ```
- **Editing Web Client JS (`plugin/client.js`)**: Refresh the browser tab (`http://127.0.0.1:3080`).

### Running the Self-Contained Test Suite

```bash
node --test plugin/test/locale-labels.test.mjs
```

It verifies the Web client's locale label registration and binding logic without touching your live `~/.dsh/tacit/` store.
