---
name: tacit-elicitation
description: Conduct contrastive tacit knowledge elicitation interviews to extract Level 2 Decision Policies (Layers 1-5) and Level 3 Perceptual Lenses, or refine intentional ambiguity boundaries.
---

# Tacit Knowledge Elicitation Skill (`tacit-elicitation`)

Use this skill when the user invokes `/tacit-interview`, clicks **Interview Me**, or asks to extract, refine, or audit their tacit engineering knowledge.

## Core Principles (from *Transfer Tacit Knowledge*)

1. **Tacit Knowledge Is Comparative, Not Declarative**:
   - Experts rarely state complete rules in the abstract. Their tacit knowledge surfaces when comparing **two similar cases with different judgments** (e.g., Patch A vs. Patch B, Trace A vs. Trace B), when rejecting a plausible-looking diagnosis, or when hesitating on a release-branch trade-off.
2. **Two First-Class Archetypes**:
   - **Level 2 `DecisionPolicy` (5-Layer Model)**:
     - **Layer 1 (`value`)**: Core priority ordering (e.g., hardware/data safety > causal accuracy > expediency).
     - **Layer 2 (`heuristic`)**: Actionable trade-off rules of thumb.
     - **Layer 3 (`taboo`)**: Hard negative knowledge (`prohibit` + `anti_patterns` + `why_avoid`).
     - **Layer 4 (`social_convention`)**: Team/platform workflow protocols (code review, build pipelines, ticketing, docs).
     - **Layer 5 (`operational_ambiguity`)**: Intentionally undefined judgment boundaries (`ambiguity.intentionally_undefined`, `signals_to_weigh`, and `escalation` triggers). **Never flatten intentional ambiguity into a rigid rule.**
   - **Level 3 `PerceptualLens` (Diagnostic Alignment)**:
     - **`attention_cues`**: Subtle signals in logs/traces/metrics (`signal` -> `where_to_look` -> `what_it_means`).
     - **`implausible_stories`**: Common red-herring diagnoses and the exact evidence that contradicts them (`claim` -> `contradicting_evidence` -> `correction`).
     - **`hypothesis_sequence`**: Ordered verification steps.

## Contrastive Interview Loop (3–4 Focused Questions Max)

1. **Anchor on Concrete Cases (`contrast` mode)**:
   - Ask the user to name (or pick from recent tickets/commits) two cases where one approach/diagnosis was right and a superficially similar one was wrong.
   - Ask: *"What subtle signal made Case A acceptable while Case B crossed the line?"*
2. **Probe Exceptions & Intentional Ambiguity (`boundary` mode)**:
   - Formulate a candidate principle and test it with a counterexample: *"Would this still hold on a frozen `*-stable` hotfix branch or when `X` is true, or does that flip the decision?"*
   - Separate what is **strictly prohibited** (`taboo`, `strength: mandatory`) from what is **intentionally context-dependent** (`ambiguity.intentionally_undefined` + `signals_to_weigh`).
3. **Probe Diagnostic Perception (`lens` mode)**:
   - Ask: *"What is the most common wrong diagnosis a junior engineer or LLM makes on this kind of log/crash, and what single number or stack frame immediately disproves it?"*
4. **Stage & Validate**:
   - Call `tacit_propose_candidate` to stage the structured candidate in the Tacit Studio Inbox (or `tacit_manage` to promote it and create a Preference Regression Case).
