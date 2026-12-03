# `@local/dsh-tacit-knowledge` — Hands-On Tutorials

This tutorial collection walks you through 7 real-world workflows with `@local/dsh-tacit-knowledge`, from exploring your existing rules in the Web GUI to authoring declarative `evaluation_rules`, gating dangerous tools, graduating procedural candidates into skills, conducting contrastive interviews, and locking in behavior with the Two-Stage Preference Regression Suite.

---

## Tutorial List

- **[Tutorial 1: Explore & Simulate Your Tacit Knowledge in the Web Studio](#tutorial-1-explore--simulate-your-tacit-knowledge-in-the-web-studio)** (5 mins)
- **[Tutorial 2: Graduate a Procedural Pitfall from Candidate Inbox to a Skill](#tutorial-2-graduate-a-procedural-pitfall-from-candidate-inbox-to-a-skill)** (5 mins)
- **[Tutorial 3: Protect High-Risk Tools with a Layer 3 `DecisionPolicy` & Hard Gate](#tutorial-3-protect-high-risk-tools-with-a-layer-3-decisionpolicy--hard-gate)** (10 mins)
- **[Tutorial 4: Extract Unwritten Judgment via `/tacit-interview` Contrastive Elicitation](#tutorial-4-extract-unwritten-judgment-via-tacit-interview-contrastive-elicitation)** (10 mins)
- **[Tutorial 5: Capture a Live Correction & Promote It from the Candidate Inbox](#tutorial-5-capture-a-live-correction--promote-it-from-the-candidate-inbox)** (5 mins)
- **[Tutorial 6: Model Intentional Operational Ambiguity (Layer 5) & Workspace Overrides](#tutorial-6-model-intentional-operational-ambiguity-layer-5--workspace-overrides)** (10 mins)
- **[Tutorial 7: Lock In Your Rules with the Two-Stage Preference Regression Suite](#tutorial-7-lock-in-your-rules-with-the-two-stage-preference-regression-suite)** (10 mins)

> Tip: every tutorial below can also be read inside DSH itself — open **Tacit Knowledge Studio → Guide & Tutorials (`Tab 5`)**, and this document (plus the User Guide and README) renders in-panel with full light/dark theme support.

---

## Tutorial 1: Explore & Simulate Your Tacit Knowledge in the Web Studio

### Goal
Open the **Tacit Knowledge Studio**, inspect your seeded policies, and test how the **4-Rule Conflict Resolution Engine** evaluates competing decisions.

### Step-by-Step

1. **Open the Studio**:
   - In your DSH Web GUI (`http://127.0.0.1:3080`), look at the top-right session utility header and click the **`Tacit · 14 active`** pill (or click the **Tacit Knowledge** icon in the left navigation rail).
2. **Browse by Layer in the 5-Layer Explorer**:
   - In **Tab 1 (`5-Layer Explorer`)**, click the filter pills at the top:
     - Click **`L3 Taboos`** $\rightarrow$ You will see your standing mandatory taboos.
   - Click any card on the left to open its structured YAML in the right-hand editor.
3. **Simulate a Decision in the Gate Simulator**:
   - Switch to **Tab 3 (`Turn Inspector & Gate`)**.
   - In the **4-Rule Conflict Resolution & Gate Simulator** panel on the left, enter:
     - **Proposed Action**: `Deploy build 8942 to the canary host`
     - **Target Tool**: `deploy_service`
     - **Context Signals**: `canary, prod`
   - Click **Evaluate Decision**.
   - **Result**: The simulator immediately returns **`Verdict: DENY`**, naming the environment-matching taboo (`strength=mandatory, scope=global, value_rank=0`) and listing the required adjustments.
4. **Simulate an Intentional Escalation**:
   - Change **Proposed Action** to: `Submit test build for change 4242`
   - Change **Target Tool** to: `submit_build_task`
   - Change **Context Signals** to: `build, ci`
   - Click **Evaluate Decision**.
   - **Result**: Because no `target` was specified in the action, the simulator returns **`Verdict: ESCALATE`** with the exact question to ask the operator:
     > *"Which `target`, `profile`, and `variant` should I use for this build?"*

---

## Tutorial 2: Graduate a Procedural Pitfall from Candidate Inbox to a Skill

### Goal
When a live correction captures a workflow step or tool-specific pitfall that belongs in a task-scoped Skill rather than an always-on Tacit guard, graduate it directly from the Candidate Inbox into `~/.dsh/skills/<skill-name>/SKILL.md`.

### Step-by-Step

1. **Open the Candidate Inbox**:
   - In **Tacit Knowledge Studio → Tab 2 (`Candidate Inbox`)**, review the captured candidate.
2. **Click `Graduate to Skill`**:
   - Enter the target skill directory name (e.g., `code-review`).
   - Or invoke `tacit_manage` from chat:
     ```json
     {
       "action": "graduate_to_skill",
       "id": "cand-example-pitfall",
       "skill_name": "code-review"
     }
     ```
   - The candidate is formatted as a clean Markdown bullet (`NEVER` / `PREFER` / source quote) and appended to the target `SKILL.md`, then removed from `candidates/`.

---

## Tutorial 3: Protect High-Risk Tools with a Layer 3 `DecisionPolicy` & Hard Gate

### Goal
Create a `DecisionPolicy` that **hard-blocks** a dangerous command pattern (`mode: forbid`) or **requires pre-evaluation** (`mode: require_evaluation`) before a tool can execute.

### Understanding the 3 Gate Modes

In any `DecisionPolicy` YAML under `policies/`, the `gated_tools` array hooks directly into DSH's `tools/pre-execute` waterfall ([evaluator.js:259-340](<../plugin/src/evaluator.js#L259-L340>)):

| Mode | Behavior in `tools/pre-execute` | Best Used For |
| --- | --- | --- |
| `forbid` | Immediately denies the tool call (`{ kind: "deny" }`) whenever `arg_pattern` (regex) matches the tool arguments. | Absolute taboos: `rm -rf /`, `git push --force` to shared branches, deleting shared resources. |
| `always_ask` | Triggers DSH's native human approval card (`{ kind: "ask" }`) with bilingual `displayReason`. | Destructive external mutations where a human must click Approve every time. |
| `require_evaluation` | Blocks the tool call **unless** the agent has already called `tacit_evaluate` in the current session (within 10 minutes) and received `verdict: "allow"`. | Multi-precondition SOPs: deployments (`deploy_service`), database migrations (`migrate_db`). |

### Step-by-Step: Adding a `require_evaluation` Gate

Let's inspect how a `require_evaluation` gate protects a `deploy_service` tool:

```yaml
gated_tools:
  - tool: deploy_service
    mode: require_evaluation
    reason: "Must verify the target environment matches the planned deploy via tacit_evaluate before deploying."
  - tool: migrate_db
    mode: require_evaluation
    reason: "Must verify a fresh backup exists and the target schema version is confirmed before migrating."
```

#### What happens at runtime when an agent tries to deploy?

1. **If the agent skips `tacit_evaluate` and calls `deploy_service` directly**:
   - `tools/pre-execute` intercepts the call and returns:
     > `[Tacit Gate · deploy-target-match] Must verify the target environment matches the planned deploy via tacit_evaluate before deploying. Call tacit_evaluate({ proposed_action, target_tool: "deploy_service", target_args }) first to verify compliance.`
2. **If the agent calls `tacit_evaluate` with mismatched environments (`staging` vs `prod`)**:
   - `tacit_evaluate` returns `verdict: "deny"`, and the gate remains locked.
3. **If the agent queries `env_info`, confirms `prod == prod`, and calls `tacit_evaluate` with the matching pair**:
   - `tacit_evaluate` records `verdict: "allow"` in the session's turn activity log.
   - The subsequent `deploy_service` call passes `tools/pre-execute` cleanly!

---

## Tutorial 4: Extract Unwritten Judgment via `/tacit-interview` Contrastive Elicitation

### Goal
Use the built-in `/tacit-interview` slash command (or the `Tacit Interviewer` preset) to surface tacit rules you didn't even realize you had.

### Why Contrastive Elicitation Works
Experts rarely state their best rules when asked *"What are your rules?"* Instead, tacit judgment surfaces when comparing **two similar cases where you made opposite decisions** (Case A vs. Case B).

### Step-by-Step

1. **Run the Slash Command in Chat**:
   Type one of the following in the DSH composer:
   - **Compare two decisions**:
     ```text
     /tacit-interview contrast
     ```
   - **Refine a Layer 5 boundary**:
     ```text
     /tacit-interview boundary release-branch-fix-strategy
     ```

2. **Walk Through the 4-Step Interview Loop**:
   - **Question 1 (Anchor on two concrete cases)**: The agent asks you to name two recent bugs, code reviews, or patches that looked similar on the surface, where you approved one (Case A) and rejected or escalated the other (Case B).
   - **Question 2 (Probe the hidden cue)**: You explain *why* Case B felt risky (e.g., *"Case A added a null guard on a single callback on the release branch, whereas Case B refactored lock ordering across a core module 3 days before tag pull"*).
   - **Question 3 (Boundary & Counterexample check)**: The agent tests the boundary: *"What if the lock ordering bug is a confirmed deadlock causing top-1 crash reports on the release branch?"*
   - **Question 4 (Stage & Confirm)**: The agent calls `tacit_propose_candidate` to stage the structured YAML into your Inbox and offers to promote it immediately.

---

## Tutorial 5: Capture a Live Correction & Promote It from the Candidate Inbox

### Goal
See how everyday corrections during normal debugging/coding work are captured non-blockingly and promoted into active rules.

### How It Works Dual-Path

1. **Path A — Live Tool Proposal (`tacit_propose_candidate`)**:
   - Suppose during a normal task you tell the agent:
     > *"No, don't call `import_module` while holding `gRegistryLock` — that causes a deadlock against the loader's `g_load_mutex`. Always move `import_module` outside the lock."*
   - The agent immediately fixes your code **and** calls `tacit_propose_candidate` in the same turn, adding a 1-line footnote:
     > *_(Staged a tacit candidate — should this apply globally or only to this subsystem?)_*
2. **Path B — Turn-Stopping Safety-Net Detector (`agent/turn-stopping`)**:
   - Even if the model forgot to call `tacit_propose_candidate`, when the turn finishes, [learner.js](<../plugin/src/learner.js>) runs a zero-cost synchronous check for correction/taboo phrases (`不要`, `禁止`, `必须`, `never use`, `do not`, `instead of`, `wrong story`) and automatically writes a pending draft into `candidates/`.

### Promoting a Candidate

You can approve and promote a staged candidate in two ways:

- **In the Web GUI**:
  1. Open **Tacit Knowledge Studio $\rightarrow$ Candidate Inbox (`Tab 2`)**.
  2. Review the pending candidate.
  3. (Optional) Click **Edit YAML before Approving** to tweak keywords or strength.
  4. Click **Approve & Promote** $\rightarrow$ It immediately moves to `policies/` and updates `index.json`.
- **In Chat via `tacit_manage`**:
  ```json
  {
    "action": "approve_candidate",
    "id": "cand-registry-lock-import"
  }
  ```

---

## Tutorial 6: Model Intentional Operational Ambiguity (Layer 5) & Workspace Overrides

### Goal
Learn how to prevent agents from **guessing** when a trade-off is intentionally context-dependent (**Layer 5**), and how to override global defaults inside a specific project workspace.

### Part A: Layer 5 (`operational_ambiguity`)

Sometimes a rule **should not** be reduced to a rigid `if/else` because the right call depends on release timing, blast radius, or product risk.

Look at this Layer 5 example policy:

```yaml
id: release-branch-fix-strategy
kind: decision_policy
title: "Release Branch Fixes: Surgical Defensive Guard vs. Structural Refactor"
layer: 5
category: operational_ambiguity
strength: strong
confidence: 0.92
status: active
domain: release-branch-patch-strategy
scope:
  level: global
  non_overridable: false
  workspaces: []
triggers:
  always: false
  tools: []
  path_globs: []
  skills: []
  keywords:
    - release
    - hotfix
    - cherry-pick
    - surgical
    - refactor
intent: >
  Balance regression risk on frozen release branches against root-cause cleanliness on mainline.
behavioral_effect:
  action: >
    On release/hotfix branches, default to minimal defensive guards (null/bounds check,
    hoisted timeout, lock scope reduction). On mainline, prefer structural root-cause fixes.
    When a structural fix is needed on a release branch, escalate with both options.
ambiguity:
  intentionally_undefined:
    - "The exact line count or file count threshold where a release-branch fix becomes 'too invasive'."
    - "Whether a medium-complexity state-machine fix is acceptable on a pre-release branch close to tag pull."
  signals_to_weigh:
    - "Branch phase (shipping release vs mainline)"
escalation:
  when: >
    Fixing a crash or deadlock on a release branch requires touching >1 component,
    changing lock ordering, or altering a public interface.
  action: >
    Present Option A (surgical defensive guard / workaround for the release branch) and
    Option B (structural root-cause refactor) with their blast-radius trade-offs, and ask
    the operator which to land on this branch.
```

Because `layer: 5` and `ambiguity.intentionally_undefined` are populated, whenever `tacit_evaluate` matches this policy on concrete branch/patch signals, **Rule 4** of the Evaluator automatically returns **`verdict: "escalate"`** and instructs the agent to present Option A vs. Option B to you instead of guessing!

### Part B: Creating a Workspace-Specific Override (`<workspace>/.dsh/tacit/`)

Suppose for one specific experimental repository (`/opt/my-prototype`), you want a different default rule that overrides a global `strong` or `default` policy:

1. Create `/opt/my-prototype/.dsh/tacit/policies/` (or save an item with `scope.level: "workspace"` via `/api/tacit/item/save`).
2. Under **Rule 2 (Scope Specificity)** of the Conflict Resolution Engine:
   - A `workspace`-scoped policy outranks a `global`-scoped policy of the same `strength` **unless** the global policy has `scope.non_overridable: true` (which protects global safety taboos).

---

## Tutorial 7: Lock In Your Rules with the Two-Stage Preference Regression Suite

### Goal
Ensure that editing a policy's keywords, strength, or prohibited patterns never silently breaks existing engineering guardrails.

### How the Two-Stage Regression Runner Works

Implemented in [learner.js:126-234](<../plugin/src/learner.js#L126-L234>):

- **Stage 1 (Instant 0-Token Deterministic Check)**:
  1. Runs `retrieveContextualKnowledge` against `scenario.signals` and `scenario.prompt` (with `dedupe: false`).
  2. Verifies every ID in `expected_retrieval.must_include` was retrieved and no ID in `expected_retrieval.must_exclude` appeared.
  3. Runs `evaluateTacitDecision` against `scenario.proposed_action`.
  4. Verifies `actual_verdict === expected_evaluation.verdict` and `actual_winner === expected_evaluation.winning_policy_id`.
- **Stage 2 (Full Rubric & Counterexample Alignment Check)**:
  1. Runs all of Stage 1.
  2. Verifies the winning `DecisionPolicy` contains concrete actionable guidance (`prefer`/`prohibit` and `behavioral_effect.action`) that satisfies `expected_decision_rubric` and rejects `unacceptable_decisions`.

### Step-by-Step: 1-Click Promotion & Running the Suite

1. **Promote Any Policy to a Regression Case**:
   - **Via Web GUI**: Open **Tacit Knowledge Studio $\rightarrow$ 5-Layer Explorer**, click any policy, and click **`+ Promote to Regression Case`**.
   - **Via Agent Tool**:
     ```json
     {
       "action": "promote_to_regression",
       "id": "release-branch-fix-strategy"
     }
     ```
   - This automatically generates `~/.dsh/tacit/regressions/reg-release-branch-fix-strategy.yaml` pre-populated with the item's triggers, example scenario, expected winner, and rubric.
2. **Run the Regression Suite**:
   - **Via Web GUI**: Switch to **Tab 4 (`Regression Suite`)** and click **`Run Stage 1 (0-Token Fast)`** or **`Run Stage 2 (Full Rubric)`**.
   - **Via Agent Tool**:
     ```json
     {
       "action": "run_regressions",
       "regression_mode": "stage2"
     }
     ```
   - **Via CLI Test Runner**:
     ```bash
     node --test plugin/test/locale-labels.test.mjs
     ```
