import { STRENGTH_RANK } from './store.js'
import { retrieveContextualKnowledge } from './retriever.js'

/**
 * Deterministic 4-Rule Conflict Resolution & Policy Gate Evaluator (Decision Q16 & Q13).
 *
 * Hierarchy:
 * 1. Strength: mandatory > strong > default > advisory
 * 2. Scope specificity: workspace/path > global (unless global policy sets non_overridable: true)
 * 3. Value priority order in config.yaml (value_priority)
 * 4. Escalation on unresolved high-strength tie, escalation trigger match, or Layer 5 operational_ambiguity
 */
export function evaluateTacitDecision(store, input = {}, options = {}) {
  const workspaceDir = input.workspace || options.workspaceDir || null
  const { config, policies } = store.loadKnowledge(workspaceDir)
  const valueOrder = config.value_priority || []

  const proposedAction = String(input.proposed_action || input.prompt || '')
  const targetTool = input.target_tool ? String(input.target_tool) : ''
  const targetArgsText =
    typeof input.target_args === 'string'
      ? input.target_args
      : JSON.stringify(input.target_args || {})
  const contextSignals = Array.isArray(input.context_signals) ? input.context_signals : []

  // Retrieve candidate items matching this decision
  const retrieved = retrieveContextualKnowledge(
    store,
    {
      workspace: workspaceDir,
      query: `${proposedAction} ${targetTool} ${targetArgsText} ${contextSignals.join(' ')}`,
      tools: targetTool ? [targetTool] : [],
      keywords: contextSignals,
      paths: input.paths || [],
    },
    {
      workspaceDir,
      maxItems: 8,
      maxTokens: 4000,
      dedupe: false,
    }
  )

  let matchedItems = retrieved.items
  if (Array.isArray(input.ExplicitPolicyIds) && input.ExplicitPolicyIds.length > 0) {
    const idSet = new Set(input.ExplicitPolicyIds)
    const explicit = policies
      .map((p) => ({ ...p, kind: 'decision_policy' }))
      .filter((it) => idSet.has(it.id))
    const seen = new Set(matchedItems.map((m) => m.id))
    for (const ex of explicit) {
      if (!seen.has(ex.id)) matchedItems.push(ex)
    }
  }

  const getValueRank = (item) => {
    const prioList = item.tradeoffs?.prioritize || []
    let best = 999
    for (const p of prioList) {
      const idx = valueOrder.indexOf(p)
      if (idx !== -1 && idx < best) best = idx
    }
    return best
  }

  const sorted = [...matchedItems].sort((a, b) => {
    // Rule 1: Strength
    const sa = STRENGTH_RANK[a.strength] || 2
    const sb = STRENGTH_RANK[b.strength] || 2
    if (sb !== sa) return sb - sa

    // Rule 2: Scope specificity (unless non_overridable global)
    const aNonOverridable = Boolean(a.scope?.non_overridable && a._sourceScope === 'global')
    const bNonOverridable = Boolean(b.scope?.non_overridable && b._sourceScope === 'global')
    if (aNonOverridable !== bNonOverridable) return aNonOverridable ? -1 : 1

    const aSpec = a._sourceScope === 'workspace' ? 2 : (a.triggers?.path_globs?.length ? 1.5 : 1)
    const bSpec = b._sourceScope === 'workspace' ? 2 : (b.triggers?.path_globs?.length ? 1.5 : 1)
    if (bSpec !== aSpec) return bSpec - aSpec

    // Rule 3: Value priority order
    const va = getValueRank(a)
    const vb = getValueRank(b)
    if (va !== vb) return va - vb

    return (b._score || 0) - (a._score || 0)
  })

  const combinedText = `${proposedAction}\n${targetTool}\n${targetArgsText}\n${contextSignals.join('\n')}`
  const violations = []
  const escalations = []

  for (const item of sorted) {
    if (item.kind !== 'decision_policy') continue

    // Check explicit gated_tools regex
    for (const gt of item.gated_tools || []) {
      if (gt.tool === targetTool || (!targetTool && combinedText.includes(gt.tool))) {
        if (gt.arg_pattern) {
          try {
            const rx = new RegExp(gt.arg_pattern, 'i')
            if (rx.test(combinedText)) {
              if (gt.mode === 'forbid') {
                violations.push({
                  policyId: item.id,
                  title: item.title,
                  reason: `Forbidden tool/arg pattern matched (${gt.arg_pattern}): ${item.intent}`,
                })
              } else if (gt.mode === 'always_ask') {
                escalations.push({
                  policyId: item.id,
                  title: item.title,
                  reason: `Policy requires explicit human confirmation (${gt.tool}): ${item.escalation?.action || item.intent}`,
                })
              }
            }
          } catch {
            // ignore bad regex
          }
        }
      }
    }

    // Declarative evaluation_rules in policy YAML
    for (const rule of item.evaluation_rules || []) {
      if (!rule || !rule.pattern) continue
      if (rule.tool && rule.tool !== targetTool && (targetTool || !combinedText.includes(rule.tool))) continue
      try {
        const rx = new RegExp(rule.pattern, rule.flags || 'i')
        if (rx.test(combinedText)) {
          const mode = rule.verdict || rule.mode || 'deny'
          const reason = rule.reason || `${item.title}: ${item.behavioral_effect?.action || item.intent}`
          if (mode === 'deny' || mode === 'forbid') {
            violations.push({
              policyId: item.id,
              title: item.title,
              reason,
            })
          } else if (mode === 'escalate' || mode === 'always_ask') {
            escalations.push({
              policyId: item.id,
              title: item.title,
              reason,
            })
          }
        }
      } catch {
        // ignore invalid regex
      }
    }

    // Layer 5 operational_ambiguity escalation check (only when the item matched on concrete trigger signals, not incidental query words)
    if (
      (item.layer === 5 || item.category === 'operational_ambiguity') &&
      (item._matchReasons || []).some((r) => !r.startsWith('query:'))
    ) {
      escalations.push({
        policyId: item.id,
        title: item.title,
        reason: `Intentional operational ambiguity (${item.title}): weigh [${(
          item.ambiguity?.signals_to_weigh || []
        ).join('; ')}] and ${item.escalation?.action || 'escalate options to user'}.`,
      })
    }
  }

  let verdict = 'allow'
  let winningPolicy = sorted[0] || null
  let explanation = 'Proposed action satisfies active tacit policies.'

  if (violations.length > 0) {
    verdict = 'deny'
    const firstViolation = violations[0]
    winningPolicy = sorted.find((s) => s.id === firstViolation.policyId) || winningPolicy
    explanation = firstViolation.reason
  } else if (escalations.length > 0) {
    verdict = 'escalate'
    const firstEsc = escalations[0]
    winningPolicy = sorted.find((s) => s.id === firstEsc.policyId) || winningPolicy
    explanation = firstEsc.reason
  } else if (winningPolicy) {
    explanation = `Authorized under Decision Policy [${winningPolicy.id}] (${winningPolicy.strength}): ${
      winningPolicy.behavioral_effect?.action || winningPolicy.intent
    }`
  }

  // Record evaluation in session gate state if allowed (scoped to targetTool and matched policies; never wildcard)
  const sessionId = options.sessionId || input.session_id || 'global'
  if (verdict === 'allow') {
    if (targetTool) store.markEvaluated(sessionId, targetTool)
    if (winningPolicy?.id) store.markEvaluated(sessionId, winningPolicy.id)
    for (const s of sorted) {
      if (s?.id) store.markEvaluated(sessionId, s.id)
    }
  }

  const result = {
    verdict,
    winning_policy_id: winningPolicy?.id || null,
    winning_policy_title: winningPolicy?.title || null,
    explanation,
    matched_ids: sorted.map((s) => s.id),
    resolution_trace: sorted.slice(0, 4).map((s, idx) => ({
      rank: idx + 1,
      id: s.id,
      kind: s.kind,
      strength: s.strength,
      scope: s._sourceScope || 'global',
      value_priority_rank: getValueRank(s),
      match_reasons: s._matchReasons || [],
    })),
    violations,
    escalations,
    required_adjustments:
      verdict === 'deny'
        ? winningPolicy?.behavioral_effect?.prefer || [winningPolicy?.behavioral_effect?.action].filter(Boolean)
        : verdict === 'escalate'
          ? [winningPolicy?.escalation?.action || 'Ask the user to confirm before proceeding.']
          : [],
  }

  store.recordTurnActivity(sessionId, {
    type: 'evaluation',
    verdict: result.verdict,
    winningPolicyId: result.winning_policy_id,
    targetTool: targetTool || null,
    proposedAction: proposedAction.slice(0, 180),
    explanation: result.explanation,
    matchedIds: result.matched_ids,
  })

  return result
}

/**
 * Synchronous/async check for DSH `tools/pre-execute` hook (Decision Q13).
 */
export function checkToolPreExecuteGate(store, exec, options = {}) {
  const toolName = exec?.name || exec?.toolName || ''
  const args = exec?.args || exec?.input || {}
  const argsText = typeof args === 'string' ? args : JSON.stringify(args || {})
  const sessionId = options.sessionId || exec?.agent?.session?.id || 'global'
  const workspaceDir = options.workspaceDir || exec?.agent?.session?.header?.cwd || null

  const { policies } = store.loadKnowledge(workspaceDir)

  for (const policy of policies) {
    if (policy.status === 'disabled') continue
    for (const gt of policy.gated_tools || []) {
      if (gt.tool !== toolName) continue
      if (gt.arg_pattern) {
        try {
          const rx = new RegExp(gt.arg_pattern, 'i')
          if (!rx.test(argsText)) continue
        } catch {
          continue
        }
      }

      if (gt.mode === 'forbid') {
        const reason = `[Tacit Policy Gate: ${policy.id}] Blocked forbidden operation on ${toolName}: ${
          policy.behavioral_effect?.action || policy.intent
        }`
        store.recordTurnActivity(sessionId, {
          type: 'gate_block',
          mode: 'forbid',
          policyId: policy.id,
          toolName,
          reason,
        })
        return {
          kind: 'deny',
          reason,
        }
      }

      if (gt.mode === 'always_ask') {
        const reason = `[Tacit Policy Gate: ${policy.id}] ${
          policy.escalation?.action || policy.intent
        }`
        store.recordTurnActivity(sessionId, {
          type: 'gate_ask',
          mode: 'always_ask',
          policyId: policy.id,
          toolName,
          reason,
        })
        return {
          kind: 'ask',
          reason,
          displayReason: {
            en: reason,
            zh: reason,
          },
        }
      }

      if (gt.mode === 'require_evaluation') {
        if (!store.hasEvaluated(sessionId, toolName) && !store.hasEvaluated(sessionId, policy.id)) {
          const reason = `[Tacit Policy Gate: ${policy.id}] High-risk tool "${toolName}" requires calling \`tacit_evaluate\` first to verify: ${policy.title}. Call \`tacit_evaluate\` with your proposed action and target_tool="${toolName}", then retry if verdict === "allow".`
          store.recordTurnActivity(sessionId, {
            type: 'gate_require_eval',
            mode: 'require_evaluation',
            policyId: policy.id,
            toolName,
            reason,
          })
          return {
            kind: 'deny',
            reason,
          }
        }
      }
    }
  }

  return { kind: 'allow' }
}
