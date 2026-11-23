# Transfer Tacit Knowledge

- **Source:** <https://chatgpt.com/share/6b03e31a-99f4-83ec-a724-cb014a7c7fd1>
- **Shared conversation ID:** `6b03e31a-99f4-83ec-a724-cb014a7c7fd1`
- **Share snapshot created:** 2026-11-23 14:54 +08:00
- **Share snapshot updated:** 2026-11-23 14:54 +08:00
- **Saved:** 2026-11-23 15:00 +08:00
- **Model:** GPT-6 (`gpt-6`)

> Saved from a public ChatGPT share link. Only the visible user/assistant messages are included; hidden system messages and UI widgets were omitted or flattened.

---

## User  
<sub>2026-11-23 14:35 +08:00</sub>

How can I tell my AI agent about the most subtle part of my work so that it can also help me handle that? They are hard to describe, often exist as non-verbal rules, personal senses, or taboos. They are often left unclear to leave the ambiguity at operation. But if I want my agent to handle them, I must make them clear.

---

## ChatGPT  
<sub>2026-11-23 14:35 +08:00</sub>

I think you're describing something deeper than simply teaching an AI agent your preferences or documenting your workflow.

You're trying to transfer **tacit knowledge**: the knowledge that influences how an experienced person acts, but which they might not be able to articulate, or might not even consciously recognize as knowledge.

And there's an interesting paradox in what you said:

> Some ambiguity is deliberately preserved in human work. But to delegate that work to an agent, you have to make the ambiguity explicit.

I think this is one of the most important problems in building genuinely useful personal AI agents.

Let's approach it from a few angles.

# 1. Understand what you're actually trying to transfer

Not all undocumented knowledge is the same. I would divide it into five categories.

| Type | What it looks like | Example |
|---|---|---|
| Intuition | A sense that something is wrong | "This patch doesn't feel right." |
| Heuristics | Rules of thumb acquired through experience | "When investigating a crash, check the lifetime of the object before suspecting concurrency." |
| Taboos | Things you instinctively avoid | "Don't change this interface, even if the alternative looks cleaner." |
| Social conventions | Unspoken expectations | "Don't challenge this decision directly in a review." |
| Operational ambiguity | Deliberately undefined boundaries | "Usually do X, but leave room for judgment." |

These categories require different methods of knowledge extraction.

For example, documenting a taboo is relatively easy:

- Never modify this interface without approval.

But extracting intuition is much harder:

- What makes a patch feel wrong?
- Which details do you notice first?
- What patterns have previously led you to reject similar patches?
- Can you recognize the problem before you can explain it?

You cannot simply ask yourself to write down all your intuition. You need a process that helps you discover it.

# 2. Use contrastive elicitation rather than direct questioning

This is probably the most important technique I would recommend.

Don't ask:

"What are your rules for reviewing code?"

Instead, give your agent examples and ask it to investigate your decisions.

Suppose you review two Android patches:

**Patch A**
- Introduces a new abstraction.
- Reduces duplicated code.
- Changes several existing interfaces.

**Patch B**
- Introduces a similar abstraction.
- Reduces duplicated code.
- Leaves existing interfaces untouched.

You accept B but reject A.

Your agent should ask:

1. What makes these two patches different in your eyes?
2. Is the interface change itself problematic?
3. Would you accept A if the interface change were isolated?
4. Is this a general rule or specific to this subsystem?
5. Can you recall a situation where you would accept such a change?

This process is called *contrastive elicitation*: discovering implicit decision criteria by comparing cases that look similar but produce different judgments.

It works particularly well because humans often struggle to describe an abstract principle but can recognize when a particular example violates it.

**The knowledge extraction loop**

**1. Observe a decision**

You accept, reject, modify, or hesitate about something.

**2. Ask why**

The agent asks about the specific judgment, not general principles.

**3. Compare counterexamples**

Find situations where the same apparent rule does not apply.

**4. Form a hypothesis**

The agent proposes an explanation of your implicit rule.

**5. Validate against future decisions**

Check whether the inferred rule predicts your actual behavior.

The critical detail is that the agent should propose hypotheses, not turn every observation into a permanent rule.

# 3. Preserve ambiguity instead of eliminating it

This is where I think your question becomes particularly interesting.

You said:

> They are often left unclear to leave the ambiguity at operation.

I would distinguish between two kinds of ambiguity:

**Accidental ambiguity**

Nobody has properly defined the requirement. Different people interpret it differently, sometimes causing problems.

**Intentional ambiguity**

The ambiguity itself is useful. It allows someone to exercise judgment based on circumstances that cannot be fully anticipated.

Consider these examples:

| Instruction | Problem |
|---|---|
| Don't make unnecessary changes. | What counts as unnecessary? |
| Keep the implementation simple. | Simple according to which criteria? |
| Don't over-engineer. | Where is the boundary? |
| Be careful with existing behavior. | Which behavior must be preserved? |

You could spend hours trying to convert these into precise rules, but you might actually make them worse.

Instead, I suggest representing them as **decision policies with explicit uncertainty**.

For example:
```yaml
principle:
  name: avoid_unnecessary_abstraction

  intent: >
    Prefer straightforward implementations.
    Avoid abstractions that add conceptual overhead
    without providing meaningful benefits.

  heuristic:
    - Prefer existing project conventions.
    - Avoid introducing a new abstraction for a single use case.
    - Consider future extensibility when there is
      concrete evidence it will be needed.

  exceptions:
    - An abstraction may be justified by a clear
      architectural boundary.
    - Consistency with an existing framework
      may outweigh local simplicity.

  ambiguity:
    intentionally_undefined:
      - What constitutes sufficient future extensibility?
      - How much conceptual overhead is acceptable?

  escalation:
    - If the decision has architectural consequences,
      ask the user before proceeding.
```
Notice what happened here.

We didn't attempt to define simplicity mathematically. Instead, we documented:

- The intention.
- The usual behavior.
- Known exceptions.
- The boundaries that remain undefined.
- What the agent should do when it encounters uncertainty.

**Making ambiguity explicit doesn't mean eliminating ambiguity.**

It means teaching the agent which ambiguities it is allowed to resolve independently and which ones it must preserve.

# 4. Teach your agent through negative knowledge

I think this is another particularly underrated aspect.

Most agent instructions focus on positive knowledge:

- What should I do?
- What is the correct procedure?
- Which tools should I use?

But experienced professionals often possess much more negative knowledge:

- What should never be done?
- What looks correct but is actually dangerous?
- Which shortcuts are unacceptable?
- Which apparently reasonable solutions should be avoided?

For example, in Android system development:

- A solution that works on one device configuration might violate an implicit compatibility requirement.
- A framework change might solve a local problem but introduce an undesirable dependency.
- A cleanup might inadvertently alter observable behavior.
- A seemingly harmless refactoring might make debugging considerably harder.

These are not necessarily documented requirements. They are accumulated experiences.

I would maintain a separate collection of negative knowledge:
```yaml
anti_patterns:
  - id: unnecessary_framework_modification

    pattern: >
      Modifying framework behavior to solve
      a problem that can be handled within
      a narrower subsystem.

    why_avoid:
      - Increases maintenance surface.
      - Can affect unrelated applications.
      - Makes future upgrades harder.

    exceptions:
      - The problem is genuinely framework-wide.

    confidence: high
```
An important distinction: don't just tell the agent that something is forbidden. Explain *why*.

Otherwise, the agent might follow the prohibition in situations where the original reason no longer applies.

# 5. Let the agent learn from your corrections

You shouldn't have to manually document every subtle rule.

Instead, make your agent a participant in a continuous learning process.

For example:

**Example: Code review**
`Interactive learning`

AGENT
I suggest extracting this logic into a common utility class to avoid duplication.

YOU
Don't do that. This is better left local.

AGENT
Is this because the logic is unlikely to be reused, or because introducing a shared utility creates an undesirable dependency?

YOU
The latter. These components shouldn't know about each other.

---

**Extracted knowledge**

A shared abstraction is not automatically desirable. Avoid introducing dependencies between otherwise independent components merely to eliminate code duplication.
`Candidate rule`

The agent should then:

1. Recognize that a correction might contain reusable knowledge.
2. Ask whether the correction reflects a general principle or a local exception.
3. Formulate a candidate rule.
4. Present it to you for confirmation.
5. Store the confirmed rule with its scope and examples.

This last step matters. You don't want your agent learning an incorrect generalization from a single correction.

# 6. Build a personal knowledge model, not just an instruction file

I would go beyond a single `AGENTS.md`, `CLAUDE.md`, or system prompt.

Consider organizing your knowledge into several layers:

**Layer 1 — Values and principles**
What matters to you, and why?
Examples: maintainability, minimal changes, debuggability, architectural independence.

---

**Layer 2 — Heuristics and judgment**
How do you normally make decisions?
Examples: suspicious patterns, preferred trade-offs, warning signs.

---

**Layer 3 — Boundaries and taboos**
What should the agent avoid or never do independently?
Examples: compatibility-sensitive interfaces, risky framework modifications, irreversible operations.

---

**Layer 4 — Contextual knowledge**
What changes depending on the situation?
Examples: project-specific conventions, subsystem history, temporary compromises.

---

**Layer 5 — Unresolved knowledge**
What should remain uncertain?
Examples: unsettled architectural decisions, ambiguous ownership, areas requiring human judgment.

I would also attach metadata to each piece of knowledge:

- **Scope:** Which projects, modules, or situations does it apply to?
- **Confidence:** Is it a confirmed rule or an inferred preference?
- **Origin:** Was it explicitly stated, inferred from behavior, or learned from a correction?
- **Examples:** What situations demonstrate it?
- **Counterexamples:** When does it not apply?
- **Last validated:** Is it still relevant?

This helps prevent an agent from treating a temporary workaround as a permanent engineering principle.

# 7. An idea I particularly recommend: Make your agent interview you

Rather than treating knowledge extraction as a documentation task, create a dedicated *tacit knowledge interviewer*.

Its job isn't to solve your engineering problems. Its job is to discover how you think.

You could give it these instructions:

# Tacit Knowledge Interviewer

Your responsibility is to help me externalize the implicit knowledge I use when making decisions.

Do not assume that everything I know can be expressed as explicit rules. Some of my knowledge exists as intuition, experience, preferences, taboos, and contextual judgment.

## Interview principles

1. Ask about concrete decisions rather than abstract principles.
2. When I make a judgment, ask what distinguishes an acceptable case from an unacceptable one.
3. Look for counterexamples to every proposed general rule.
4. Distinguish explicit requirements from inferred preferences.
5. Identify negative knowledge: things I avoid, distrust, or consider dangerous.
6. Pay attention to hesitation, uncertainty, and corrections.
7. Do not force every ambiguity into a precise rule. Some ambiguity is intentional and should be preserved.

## Extraction procedure

For each discovered piece of knowledge:

- Describe the observed behavior.
- Propose the underlying principle.
- Identify its scope.
- Record examples and counterexamples.
- Identify exceptions.
- Estimate confidence.
- Identify situations where human intervention is required.

## Important restrictions

Never silently turn an inferred preference into a hard requirement.

Never generalize a local decision into a universal rule without validation.

When you cannot determine whether a situation falls within an established principle, ask me rather than inventing certainty.

Your ultimate goal is not to make me explain everything I know. It is to gradually develop a model of my judgment that can help me make decisions without losing the nuances of how I work.

---

# 8. One final thought: Your agent needs to learn how you perceive problems, not just how you solve them

I think this is the deepest part of your question.

Suppose you investigate an Android memory issue.

An inexperienced engineer might immediately look at the largest allocation or the most obvious memory leak.

You might instead notice something subtle:

- The timing of the memory pressure doesn't fit the apparent cause.
- The allocation pattern is unusual.
- A particular subsystem is behaving differently from what you would expect.
- The logs are technically consistent but collectively tell an implausible story.

You might not even know exactly why you suspect something. You just know where to look next.

If you teach an agent only your final conclusions, it learns your answers.

If you teach it the observations that attracted your attention, the hypotheses you considered, and the evidence that changed your mind, it begins learning your investigative process.

That's a much more valuable capability.

I would actually distinguish three levels of agent maturity:

`Level 1`
**Procedural imitation**

The agent knows what you normally do.

---

`Level 2`
**Judgment imitation**

The agent understands why you prefer one solution over another, including exceptions.

---

`Level 3`
**Perceptual alignment**

The agent notices the same kinds of anomalies, risks, and opportunities that you tend to notice, even in unfamiliar situations.

Level 3 is much harder, but it is where an agent starts becoming a genuine collaborator rather than an automated executor.

## Where I would start

I wouldn't start by writing a massive personal knowledge base.

Instead, I'd start with a small experiment:

For one week, whenever your agent makes a suggestion that you reject, modify, or feel uncomfortable with, have it interview you about that particular decision.

At the end of the week, review the extracted knowledge. Look for recurring patterns.

You might discover that ten seemingly unrelated corrections actually originate from two or three underlying principles.

**One question I'd particularly like to explore with you:**

Do you think the hardest part of transferring your tacit knowledge is that you *already know what you want, but cannot articulate it*, or that you *don't even consciously know what you want until you encounter a particular situation*?

These are two quite different problems. The first calls for better knowledge extraction. The second calls for an agent that can learn your judgment through observation, interaction, and feedback.

---

## User  
<sub>2026-11-23 14:50 +08:00</sub>

Suppose I already have a handful of my preferences recorded as explicit tacit knowledge. How should I make them the agent's preference?

---

## ChatGPT  
<sub>2026-11-23 14:50 +08:00</sub>

I would treat this as a problem of **preference integration**, rather than simply injecting more instructions into the agent's context.

There is an important distinction:

- **Knowledge storage:** The agent can retrieve a document saying you prefer minimal changes.
- **Preference adoption:** The agent actually uses that preference when evaluating possible actions.
- **Preference enforcement:** The agent recognizes when its proposed action conflicts with your preference and adjusts its behavior.

You want the second and third, not merely the first.

Here's how I would approach it.

## 1. Convert recorded knowledge into actionable preferences

Suppose you have this piece of tacit knowledge:
```yaml
name: minimal_changes
description: >
  I prefer minimal changes when modifying existing code.
reason: >
  Large changes increase review complexity and make
  regressions harder to identify.
```
This is useful documentation, but it doesn't tell the agent exactly how to use it.

I'd transform it into a preference specification:
```yaml
preference:
  id: minimal_changes
  category: engineering

  principle: >
    Prefer the smallest change that correctly
    solves the problem.

  decision_policy:
    - Prefer modifying existing code over introducing
      new abstractions.
    - Avoid unrelated refactoring.
    - Preserve existing behavior unless changing it
      is necessary.

  tradeoffs:
    prioritize:
      - correctness
      - maintainability
      - minimal_diff

  exceptions:
    - A larger change is acceptable when it substantially
      improves correctness or maintainability.

  behavioral_effect:
    - Consider this preference when generating solutions.
    - Explain when a proposed solution violates it.
    - Do not sacrifice correctness merely to minimize changes.

  strength: strong
  confidence: confirmed
```
The important addition is `behavioral_effect`.

A preference should change the agent's decision-making, not just its knowledge.

## 2. Integrate preferences into the agent's decision loop

I would avoid putting all preferences directly into the system prompt.

Instead, make preference evaluation an explicit stage of the agent's reasoning process.

**Preference-aware agent workflow**

**User request**

Understand the task and constraints

**Generate candidate solutions**

Explore technically valid alternatives

**Preference evaluation**

Evaluate candidates against relevant personal preferences, priorities, and taboos.

**Select and execute**

Choose a solution that balances requirements and preferences

**Observe feedback**

Update preference confidence and discover exceptions

This architecture has an important advantage: preferences become part of the agent's operating procedure.

For example, the agent doesn't just remember that you dislike unnecessary abstractions. Before introducing one, it actively evaluates whether the abstraction is justified.

## 3. Give preferences different strengths

Not every preference should have the same authority.

I'd use four levels:

| Level | Meaning | Agent behavior |
|---|---|---|
| Mandatory | Hard constraint or taboo | Must not violate without authorization |
| Strong | Important personal preference | Should follow unless there's a compelling reason |
| Default | Normal preference | Follow unless context suggests otherwise |
| Advisory | Weak tendency | Consider, but freely exercise judgment |

For example:
```yaml
preferences:
  - id: preserve_existing_interfaces
    strength: mandatory

  - id: minimal_changes
    strength: strong

  - id: prefer_rust_over_java
    strength: default

  - id: prefer_short_explanations
    strength: advisory
```
One subtlety: strength and confidence should be independent.

You might have a strong preference that the agent has only weak evidence for. In that case, it should ask you rather than confidently applying an inferred rule.

## 4. Retrieve preferences contextually

This is particularly important if you eventually accumulate dozens or hundreds of preferences.

Don't inject everything into every conversation.

Instead, give each preference some metadata:
```yaml
id: avoid_unnecessary_framework_changes

scope:
  - android
  - aosp
  - framework_development

tags:
  - architecture
  - maintainability
  - compatibility

strength: strong
```
When the agent receives an AOSP framework task, it retrieves relevant preferences.

When it receives a Python scripting task, this particular preference might not apply.

I'd actually recommend two levels of preference loading:

- **Global preferences:** Always available, such as your general engineering philosophy.
- **Contextual preferences:** Retrieved according to the project, task, subsystem, and operation.

This avoids both context pollution and accidental overgeneralization.

## 5. Make preference conflicts explicit

Preferences will sometimes contradict each other.

For example:

- Minimize code changes.
- Improve maintainability.
- Avoid introducing technical debt.
- Preserve existing behavior.

Imagine the smallest possible patch introduces another special case into an already complicated subsystem.

Which preference wins?

Don't leave this entirely to the LLM's intuition. Give the agent a conflict-resolution policy.

For example:
```yaml
conflict_resolution:
  - Correctness and explicit user requirements take priority.
  - Mandatory constraints cannot be overridden by ordinary preferences.
  - Strong preferences should be balanced against each other.
  - When a significant tradeoff remains, explain it to the user.
  - Never silently discard a relevant preference.
```
I would avoid creating a universal numerical scoring system too early. Human preferences are often contextual, and pretending that every tradeoff can be represented by a fixed weight can produce misleading decisions.

## 6. Evaluate whether the agent has actually adopted your preferences

This is something I would definitely implement.

Create a small collection of historical decisions:

| Scenario | Your preferred behavior | Agent's behavior |
|---|---|---|
| Small bug fix | Minimal patch | ? |
| Duplicated code | Keep local | ? |
| Existing interface | Preserve it | ? |
| Architectural cleanup | Consider broader changes | ? |

Use these as a preference regression test.

Whenever you change the agent's instructions, memory retrieval, or model, evaluate whether it still makes decisions consistent with your preferences.

You can even measure:

- Preference adherence rate.
- Unjustified preference violations.
- Incorrect preference application.
- Cases where the agent should have asked but acted independently.

This is much more meaningful than asking the agent whether it understands your preferences.

---

## 7. My recommended architecture

Given your interest in agent systems and plugin-based workflows, I'd separate the system into four components.

**Preference Repository**

Stores explicit preferences, examples, exceptions, confidence, and provenance. Prefer structured, version-controlled files.

---

**Preference Retriever**

Selects relevant preferences based on task, project, operation, and context.

---

**Preference Evaluator**

Evaluates proposed actions, identifies conflicts, and determines whether clarification is needed.

---

**Preference Learner**

Observes corrections, proposes updates, and asks for confirmation before changing established preferences.

The key architectural decision is that the Preference Evaluator should be invoked before important decisions, not merely when the agent starts a conversation.

## One distinction I'd like to emphasize

There are actually two different things you might want:

**A. Make the agent behave according to your preferences.**

This is an instruction-following problem. Structured preferences, contextual retrieval, and evaluation are appropriate.

**B. Make the agent develop your taste and judgment.**

This is a learning problem. It requires observing your decisions, comparing alternatives, collecting corrections, and refining an internal model of your preferences.

I would build A first, but design the architecture so that B can gradually improve the preference repository.

In fact, I would give the entire system one guiding principle:

**Your preferences should be treated as a decision-making policy, not as a collection of facts about you.**

That changes how the agent uses them: it doesn't simply recall what you like; it anticipates what you would consider an acceptable decision, recognizes when it might be wrong, and knows when to ask you.

---

If you want, I can:

- Ask for steps to encode tacit knowledge as agent preferences
- Request examples of agent preference integration
- Explore how to handle conflicting preferences in agents
