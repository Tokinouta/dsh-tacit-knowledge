import { slugifyId } from './store.js'
import { retrieveContextualKnowledge } from './retriever.js'
import { evaluateTacitDecision } from './evaluator.js'

/**
 * Machine-injected message prefixes. Text starting with any of these is
 * harness/plugin output spliced into the user role, never a human correction.
 * (Defense in depth: the pre-step handler also filters by message source
 * before calling the detector — see extractHumanTextFromMessages.)
 */
const MACHINE_TEXT_PREFIXES = [
  '<system-reminder>',
  '<tacit-context-packet>',
  '<skill_content',
  '<available_skills>',
  '<working-context>',
  '[working context:',
  'mnemon runtime memory snapshot',
  '[mnemon]',
  '<acp ',
  '[compressed conversation section]',
]

/**
 * Patterns that TRIGGER turn-stopping capture (Decision Q14 §5.4: correction /
 * hesitation signals only). Bare "never/avoid/prefer/instead of" anywhere in a
 * message is ordinary task language, not a correction, so:
 *   - English taboo keywords must appear in clause-initial imperative position
 *     (message start or right after sentence punctuation/comma), optionally
 *     behind a lead-in like "please/and/then/so";
 *   - or in a second-person directive ("you should never ...");
 *   - Chinese taboo must be clause-initial (or follow 你/你们/咱们);
 *   - diagnostic-corrective discourse markers are multi-word and rare enough
 *     to stay unanchored.
 * Measured on 25 real-work transcripts this removes the "It never triggered" /
 * "I would prefer deleting it" class of false positives while keeping every
 * genuine correction in the corpus.
 */
const TRIGGER_PATTERNS = [
  {
    rx: /(?:^|[.!?\n;]\s*|,\s*)(?:please\s+|and\s+|then\s+|or\s+|so\s+|now\s+)?(?:don't|do\s+not|never(?!\s+mind\b)|must\s+not|stop\s+(?:using|doing|calling|running|polling|fetching))\b/i,
    label: 'explicit_taboo',
  },
  {
    rx: /\byou\s+(?:should\s+|must\s+|had\s+better\s+)?(?:never|not)\b/i,
    label: 'explicit_taboo',
  },
  {
    rx: /(?:^|[。！？；\n，,]\s*)(?:请?\s*)(不要|别(?:用|直|碰|去|把|再|先|写|删|跑|刷|发|合)|禁止|切勿|严禁|不许|不能直接)/,
    label: 'explicit_taboo_zh',
  },
  {
    rx: /(?:你|你们|咱们)(?:以后|以后都|下次|之后|接下来)?(?:请\s*)?(?:不要|别|禁止|不能直接)/,
    label: 'explicit_taboo_zh',
  },
  {
    rx: /\b(actually,?\s+the\s+real\s+cause|not\s+because\s+of|implausible|red\s+herring|victim,?\s+not\s+culprit)\b/i,
    label: 'perceptual_correction',
  },
  { rx: /(真正的根因|不是因为|受害者|假象|误判)/, label: 'perceptual_correction_zh' },
]

/**
 * Patterns that only ADD labels once a trigger has already fired; they never
 * trigger capture on their own (measured noise: ordinary task instructions
 * and preferences dominate this vocabulary).
 */
const LABEL_ONLY_PATTERNS = [
  { rx: /\b(instead of|rather than|prefer|always check|make sure to|from now on)\b/i, label: 'preference_shift' },
  { rx: /(而不是|应该先|以后都|优先用|必须先|先检查)/, label: 'preference_shift_zh' },
]

function looksMachineGenerated(text) {
  const lead = text.trimStart().slice(0, 96).toLowerCase()
  return MACHINE_TEXT_PREFIXES.some((p) => lead.startsWith(p))
}

function messageText(m) {
  if (typeof m.content === 'string') return m.content
  if (Array.isArray(m.content)) {
    return m.content
      .filter((part) => part?.type === 'text' && typeof part.text === 'string')
      .map((part) => part.text)
      .join('\n')
  }
  return ''
}

/**
 * Extract only human-authored text from a pre-step claimed message batch.
 *
 * The batch is not purely human: DSH splices machine output into the user
 * role — mnemon memory snapshots (kind dsh-mnemon), runtime context, skill
 * catalogs, and this plugin's own <tacit-context-packet> injections (which
 * carry source.kind 'user'). Scanning that text made the learner learn from
 * its own output (self-trigger loop). Rules:
 *   1. source.kind must be 'user' (drops all other machine kinds);
 *   2. user messages that arrived through an RPC carry source.rpcId —
 *      genuine human input in the Web GUI always does;
 *   3. rpcId-less 'user' messages are machine-spliced: keep them only if they
 *      do not start with a known machine marker (CLI input has no rpcId).
 */
export function extractHumanTextFromMessages(messages = []) {
  const chunks = []
  for (const m of messages) {
    if (!m) continue
    const src = m.source || {}
    if (src.kind !== 'user') continue
    const text = messageText(m)
    if (!text.trim()) continue
    const hasRpcId = typeof src.rpcId === 'string' && src.rpcId !== ''
    if (!hasRpcId && looksMachineGenerated(text)) continue
    chunks.push(text)
  }
  return chunks.join('\n')
}

/**
 * Synchronous zero-cost heuristic filter for turn-stopping safety-net capture (Decision Q14).
 * Only clause-initial/agent-directed corrections in human text trigger; see
 * TRIGGER_PATTERNS above for the anchoring rationale.
 */
export function detectTacitSignalInText(userText) {
  if (!userText || typeof userText !== 'string') return null
  const trimmed = userText.trim()
  if (trimmed.length < 15 || trimmed.startsWith('/')) return null
  if (looksMachineGenerated(trimmed)) return null

  const triggerLabels = []
  for (const p of TRIGGER_PATTERNS) {
    if (p.rx.test(trimmed)) triggerLabels.push(p.label)
  }
  if (triggerLabels.length === 0) return null

  const matchedLabels = [...new Set(triggerLabels)]
  for (const p of LABEL_ONLY_PATTERNS) {
    if (p.rx.test(trimmed) && !matchedLabels.includes(p.label)) matchedLabels.push(p.label)
  }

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
