---
name: tacit-elicitation
description: Conduct contrastive tacit knowledge elicitation interviews to extract Level 2 Decision Policies (Layers 1-5), audit store placement (Recall Arena vs Skill Graduation), or refine intentional ambiguity boundaries.
---

# Tacit Knowledge Elicitation Skill (`tacit-elicitation`)

Use this skill when the user invokes `/tacit-interview`, clicks **Interview Me**, or asks to extract, refine, or audit their tacit engineering knowledge.

## Core Principles (from *Transfer Tacit Knowledge*)

1. **Tacit Knowledge Is Comparative, Not Declarative**:
   - Experts rarely state complete rules in the abstract. Their tacit knowledge surfaces when comparing **two similar cases with different judgments** (e.g., Patch A vs. Patch B, Strategy A vs. Strategy B), when rejecting a plausible-looking shortcut, or when hesitating on a release-branch trade-off.
2. **Single First-Class Archetype — `DecisionPolicy` (5-Layer Model)**:
   - **Layer 1 (`value`)**: Core priority ordering (e.g., hardware/data safety > causal accuracy > expediency).
   - **Layer 2 (`heuristic`)**: Actionable trade-off rules of thumb.
   - **Layer 3 (`taboo`)**: Hard negative knowledge (`prohibit` + `anti_patterns` + `why_avoid`).
   - **Layer 4 (`social_convention`)**: Team/platform workflow guardrails (code review, build pipelines, branching).
   - **Layer 5 (`operational_ambiguity`)**: Intentionally undefined judgment boundaries (`ambiguity.intentionally_undefined`, `signals_to_weigh`, and `escalation` triggers). **Never flatten intentional ambiguity into a rigid rule.**

## Tacit Policy vs. Skill Routing (Litmus Test)

Before staging or promoting any candidate, decide whether it belongs in the **Tacit Knowledge Store** or in an **Agent Skill** (`SKILL.md` / `references/`):

- **Keep in Tacit (`DecisionPolicy`)** ONLY when:
  1. It is a **cross-cutting pre-action guard or taboo** whose trigger is a code path (`triggers.path_globs`), a raw tool call (`triggers.tools` / `gated_tools`), or a repo workspace — where **no specific skill is guaranteed to be loaded**.
  2. It encodes **Layer 1 / Layer 2 / Layer 5 judgment under ambiguity** (trade-off hierarchy, Option A vs. Option B escalation).
  3. It requires **deterministic runtime enforcement** (`gated_tools` with `forbid` / `require_evaluation` or declarative `evaluation_rules`).
- **Graduate to a Skill (`graduate_to_skill`)** when:
  1. The knowledge is a **multi-step SOP, CLI/API payload recipe, or domain diagnostic pattern** whose recall arena already loads a dedicated skill (e.g., your team's domain-triage, vote-and-submit, or doc-publishing skills).
  2. Diagnostic cues, red herrings, and log-triage checklists belong inside the owning skill's `SKILL.md` or `references/` rather than consuming the per-turn tacit context budget.

## Store Placement Rule (Recall Arena Decides)

When a `DecisionPolicy` belongs in the Tacit store, choose between the **Workspace Store** (`<workspace>/.dsh/tacit/policies/`, `scope.level: workspace`) and the **Global Store** (`~/.dsh/tacit/policies/`, `scope.level: global`) by its **Recall Arena** — where the knowledge must be recalled from, *not* where it was learned and *not* by category alone:

1. **Workspace-First Default (`scope.level: workspace`)**:
   - Knowledge recalled only inside a specific repository's working directory (e.g., repo branching rules, repo-specific build conventions) goes to that repo's `.dsh/tacit/policies/` (`scope.level: workspace`).
   - When the recall arena is ambiguous, default to **Workspace** level (`scope.level: workspace`): a wrong-scope global policy pollutes every session's context packet, whereas a wrong-scope workspace policy is harmlessly local and recoverable by promotion.
2. **Global Placement (`scope.level: global`)**:
   - Use Global directly when the knowledge will be recalled from **transient issue workspaces** (per-ticket scratch directories, which have no persistent `.dsh/tacit` store) or across **multiple repositories / platform-wide workflows** (e.g., C/C++ toolchain taboos that apply across trees, or platform-wide clone/vote rules).
3. **Two-Arena Promotion Rule**:
   - Promote a workspace-level policy to the global store only after it has proven relevant in a **second independent arena at least twice** (two cross-arena needs). Never promote on a single one-off miss.

## Contrastive Interview Loop (3–4 Focused Questions Max)

1. **Anchor on Concrete Cases (`contrast` mode)**:
   - Ask the user to name (or pick from recent tickets/commits) two cases where one approach was right and a superficially similar one was wrong.
   - Ask: *"What subtle signal made Case A acceptable while Case B crossed the line?"*
2. **Probe Exceptions & Intentional Ambiguity (`boundary` mode)**:
   - Formulate a candidate principle and test it with a counterexample: *"Would this still hold on a frozen `*-stable` hotfix branch or when `X` is true, or does that flip the decision?"*
   - Separate what is **strictly prohibited** (`taboo`, `strength: mandatory`) from what is **intentionally context-dependent** (`ambiguity.intentionally_undefined` + `signals_to_weigh`).
3. **Route & Validate (`stage` mode)**:
   - Apply the **Tacit Policy vs. Skill Litmus Test** and the **Recall Arena Placement Rule** above.
   - Call `tacit_propose_candidate` to stage the structured `decision_policy` candidate in the Tacit Studio Inbox, or `tacit_manage` (`approve_candidate` / `graduate_to_skill` / `promote_to_regression`) to finalize it.
