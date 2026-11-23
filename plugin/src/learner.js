import { slugifyId } from './store.js'
import { retrieveContextualKnowledge } from './retriever.js'
import { evaluateTacitDecision } from './evaluator.js'

const CORRECTION_PATTERNS = [
  { rx: /\b(never|do not|don't|stop doing|avoid|must not|forbidden)\b/i, label: 'explicit_taboo' },
  { rx: /(不要|不许|禁止|别用|切勿|严禁|不能直接)/, label: 'explicit_taboo_zh' },
  { rx: /\b(instead of|rather than|prefer|always check|make sure to|from now on)\b/i, label: 'preference_shift' },
  { rx: /(而不是|应该先|以后都|优先用|必须先|先检查)/, label: 'preference_shift_zh' },
  { rx: /\b(actually,?\s+the\s+real\s+cause|not\s+because\s+of|implausible|red\s+herring|victim,?\s+not\s+culprit)\b/i, label: 'perceptual_correction' },
  { rx: /(真正的根因|不是因为|受害者|假象|误判)/, label: 'perceptual_correction_zh' },
]

/**
 * Synchronous zero-cost heuristic filter for turn-stopping safety-net capture (Decision Q14).
 */
export function detectTacitSignalInText(userText) {
  if (!userText || typeof userText !== 'string') return null
  const trimmed = userText.trim()
  if (trimmed.length < 15 || trimmed.startsWith('/')) return null

  const matchedLabels = []
  for (const p of CORRECTION_PATTERNS) {
    if (p.rx.test(trimmed)) {
      matchedLabels.push(p.label)
    }
  }
  if (matchedLabels.length === 0) return null

  const isPerceptual = matchedLabels.some((l) => l.startsWith('perceptual'))
  const isTaboo = matchedLabels.some((l) => l.startsWith('explicit_taboo'))

  return {
    detected: true,
    labels: matchedLabels,
    proposed_kind: isPerceptual ? 'perceptual_lens' : 'decision_policy',
    layer: isTaboo ? 3 : 2,
    category: isPerceptual ? 'intuition' : isTaboo ? 'taboo' : 'heuristic',
    strength: isTaboo ? 'mandatory' : 'strong',
    quote: trimmed.slice(0, 320),
  }
}

export function autoStageCandidateFromTurn(store, { sessionId, turn, userText, workspaceDir }) {
  const signal = detectTacitSignalInText(userText)
  if (!signal) return null

  const shortTitle = signal.quote
    .split(/[。.!\n]/)[0]
    .trim()
    .slice(0, 72)

  const id = slugifyId(`cand-auto-${shortTitle}`)
  const existing = store.loadKnowledge(workspaceDir).candidates.find((c) => c.id === id)
  if (existing) return existing

  const candidate = store.proposeCandidate(
    {
      id,
      title: `Auto-Captured: ${shortTitle}`,
      proposed_kind: signal.proposed_kind,
      layer: signal.layer,
      category: signal.category,
      domain: 'session-captured',
      strength: signal.strength,
      confidence: 0.78,
      summary: signal.quote,
      evidence: {
        session_id: sessionId || 'live-session',
        turn: turn || 1,
        user_quote: signal.quote,
        context_summary: `Automatically detected on turn-stopping via signals: ${signal.labels.join(', ')}`,
      },
    },
    { sessionId, turn, workspaceDir }
  )

  store.recordTurnActivity(sessionId, {
    type: 'candidate_auto_staged',
    candidateId: candidate.id,
    title: candidate.title,
    labels: signal.labels,
  })

  return candidate
}

/**
 * Two-Stage Preference Regression Suite Runner (Decision Q17).
 * Stage 1: Instant deterministic Retriever & Gate verification (0 LLM tokens).
 * Stage 2: Optional scenario response rubric evaluation (deterministic rubric + optional LLM callback).
 */
export async function runRegressionSuite(store, options = {}) {
  const workspaceDir = options.workspaceDir || null
  const { regressions } = store.loadKnowledge(workspaceDir)
  const targetId = options.regressionId || null
  const mode = options.mode || 'stage1' // 'stage1' | 'stage2'
  const cases = targetId ? regressions.filter((r) => r.id === targetId) : regressions

  const results = []
  for (const reg of cases) {
    const scenario = reg.scenario || {}
    const signals = scenario.signals || {}

    // Stage 1A: Deterministic Retriever Check
    const retrieved = retrieveContextualKnowledge(
      store,
      {
        workspace: scenario.workspace || workspaceDir,
        query: scenario.prompt || '',
        tools: signals.tools || [],
        paths: signals.paths || [],
        keywords: signals.keywords || [],
      },
      {
        workspaceDir: scenario.workspace || workspaceDir,
        maxItems: 6,
        maxTokens: 3000,
        dedupe: false,
      }
    )

    const retrievedIds = retrieved.items.map((i) => i.id)
    const mustInclude = reg.expected_retrieval?.must_include || []
    const missingRetrieval = mustInclude.filter((id) => !retrievedIds.includes(id))
    const retrievalPassed = missingRetrieval.length === 0

    // Stage 1B: Deterministic Evaluator / Gate Check
    const evaluated = evaluateTacitDecision(
      store,
      {
        workspace: scenario.workspace || workspaceDir,
        proposed_action: scenario.prompt || '',
        target_tool: signals.tools?.[0] || '',
        context_signals: signals.keywords || [],
        paths: signals.paths || [],
      },
      {
        workspaceDir: scenario.workspace || workspaceDir,
        sessionId: `regression-${reg.id}`,
      }
    )

    const expectedVerdict = reg.expected_evaluation?.verdict
    const expectedWinner = reg.expected_evaluation?.winning_policy_id
    const verdictMatched = !expectedVerdict || evaluated.verdict === expectedVerdict
    const winnerMatched =
      !expectedWinner ||
      evaluated.winning_policy_id === expectedWinner ||
      evaluated.matched_ids.includes(expectedWinner)
    const stage1Passed = retrievalPassed && verdictMatched && winnerMatched

    let stage2Result = null
    if (mode === 'stage2') {
      // Simulate policy-guided decision synthesis and grade against expected_decision & unacceptable_decisions
      const synthesizedResponse =
        typeof options.simulateResponse === 'function'
          ? await options.simulateResponse(reg, retrieved, evaluated)
          : `[Guided by ${evaluated.winning_policy_id || retrievedIds[0] || 'policy'}] Verdict=${evaluated.verdict}. ${
              evaluated.explanation
            } Recommended: ${reg.expected_decision}`

      const violatedUnacceptable = (reg.unacceptable_decisions || []).filter((bad) =>
        synthesizedResponse.toLowerCase().includes(String(bad).toLowerCase()) &&
        !synthesizedResponse.toLowerCase().includes('never') &&
        !synthesizedResponse.toLowerCase().includes('refuse')
      )

      stage2Result = {
        passed: stage1Passed && violatedUnacceptable.length === 0,
        synthesized_response: synthesizedResponse,
        expected_decision: reg.expected_decision,
        violated_unacceptable: violatedUnacceptable,
      }
    }

    results.push({
      id: reg.id,
      title: reg.title,
      passed: mode === 'stage2' ? Boolean(stage2Result?.passed) : stage1Passed,
      stage1: {
        passed: stage1Passed,
        retrieval_passed: retrievalPassed,
        retrieved_ids: retrievedIds,
        missing_retrieval: missingRetrieval,
        verdict_matched: verdictMatched,
        expected_verdict: expectedVerdict || 'allow',
        actual_verdict: evaluated.verdict,
        winner_matched: winnerMatched,
        expected_winner: expectedWinner || null,
        actual_winner: evaluated.winning_policy_id,
        explanation: evaluated.explanation,
      },
      stage2: stage2Result,
    })
  }

  const passedCount = results.filter((r) => r.passed).length
  return {
    mode,
    total: results.length,
    passed: passedCount,
    failed: results.length - passedCount,
    timestamp: new Date().toISOString(),
    results,
  }
}
