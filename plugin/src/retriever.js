import { STRENGTH_RANK, estimateTokens } from './store.js'

/**
 * Tools that appear in almost every step of almost every session. Their name is
 * situational evidence of nothing, so a tool trigger naming one of them can
 * never fire alone — it needs corroboration from command text, a path, or a
 * skill. Without this, any policy that lists `bash` matches every step forever
 * (and, at mandatory strength, re-injects every step).
 */
const GENERIC_TOOLS = new Set([
  'bash',
  'shell',
  'write',
  'edit',
  'multi_edit',
  'apply_patch',
  'read',
  'grep',
  'glob',
  'list',
  'ls',
  'task',
])

export function isGenericTool(name) {
  const n = String(name || '')
    .toLowerCase()
    .split('__')
    .pop()
  return GENERIC_TOOLS.has(n)
}

function globToRegex(glob) {
  const escaped = String(glob || '')
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '___DOUBLE_STAR___')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/___DOUBLE_STAR___/g, '.*')
  return new RegExp(`^${escaped}$`, 'i')
}

export function matchPathGlob(pathStr, globs = []) {
  if (!pathStr || !Array.isArray(globs) || globs.length === 0) return null
  const normalized = String(pathStr).replace(/\\/g, '/')
  for (const g of globs) {
    try {
      const globStr = String(g || '').replace(/\\/g, '/')
      const rx = globToRegex(globStr)
      if (rx.test(normalized)) return g
      // Allow relative glob patterns without leading '**/' to match a path suffix
      if (!globStr.startsWith('/') && !globStr.startsWith('**/')) {
        const suffixRx = globToRegex(`**/${globStr}`)
        if (suffixRx.test(normalized)) return g
      }
    } catch {
      // ignore invalid glob
    }
  }
  return null
}

/**
 * Match a policy's `triggers.command_regex` against the command text actually
 * executed this turn. This is the signal that makes "run smaps_rollup on the
 * device" distinguishable from "ran a shell command" — the same shape the
 * existing `gated_tools[].arg_pattern` gate already uses.
 */
export function matchCommandRegexes(corpus, regexes = []) {
  if (!corpus || !Array.isArray(regexes) || regexes.length === 0) return null
  for (const rx of regexes) {
    try {
      if (new RegExp(String(rx), 'i').test(corpus)) return String(rx)
    } catch {
      // ignore invalid regex
    }
  }
  return null
}

/**
 * P1.2 — harvest @-mentioned paths from message text (the harness renders
 * user references like `@plugin/src/learner.js` or `@"dir with spaces"`).
 * Only path-shaped tokens are kept; resolution stays string-based because
 * the multi-signal matcher works on path globs, not the filesystem.
 */
export function extractPathMentions(messages = []) {
  const found = []
  const seen = new Set()
  for (const m of messages || []) {
    if (!m) continue
    const texts = []
    if (typeof m.content === 'string') texts.push(m.content)
    else if (Array.isArray(m.content)) {
      for (const part of m.content) {
        if (part?.type === 'text' && typeof part.text === 'string') texts.push(part.text)
      }
    }
    for (const text of texts) {
      // `@` must sit at a token boundary (start of string, after whitespace or
      // an opening paren/bracket/quote) so emails like user@example.com don't
      // leak their domain as a path mention.
      const rx = /(?<![^\s>(\[])@(?:"([^"\n]+)"|([\w~./:-]+[\w./~-]*))/g
      let match
      while ((match = rx.exec(text)) !== null) {
        const raw = (match[1] || match[2] || '').trim()
        if (!raw || seen.has(raw)) continue
        const looksLikePath = raw.includes('/') || raw.includes('.') || raw.startsWith('~')
        if (!looksLikePath) continue
        seen.add(raw)
        found.push(raw)
        if (found.length >= 8) return found
      }
    }
  }
  return found
}

/**
 * P1.2 — harvest invoked skill names from machine-injected skill wrappers.
 * (Retrieval may scan machine text; only the learner must avoid it.)
 */
export function extractSkillNames(messages = []) {
  const found = []
  const seen = new Set()
  for (const m of messages || []) {
    if (!m) continue
    const texts = []
    if (typeof m.content === 'string') texts.push(m.content)
    else if (Array.isArray(m.content)) {
      for (const part of m.content) {
        if (part?.type === 'text' && typeof part.text === 'string') texts.push(part.text)
      }
    }
    for (const text of texts) {
      const rx = /<skill_content\s+name="([^"]+)"/g
      let match
      while ((match = rx.exec(text)) !== null) {
        if (!seen.has(match[1])) {
          seen.add(match[1])
          found.push(match[1])
        }
      }
    }
  }
  return found
}

/**
 * Tier 1: Always-on Tacit Constitution (compact global mandatory values & taboos).
 */
export function formatAlwaysOnConstitution(store, workspaceDir = null) {
  const { policies } = store.loadKnowledge(workspaceDir)
  const mandatoryAlways = policies.filter(
    (p) => p.status !== 'disabled' && (p.triggers?.always || (p.strength === 'mandatory' && p.layer <= 3))
  )

  const lines = [
    '## TACIT KNOWLEDGE CONSTITUTION & DECISION PROTOCOL',
    'You are equipped with the operator\'s explicit Tacit Knowledge Repository (`DecisionPolicy` across Layers 1–5).',
    '',
    '### Standing Mandatory Taboos & Values (Tier 1)',
  ]

  for (const p of mandatoryAlways.slice(0, 8)) {
    const prohibitSummary = (p.behavioral_effect?.prohibit || []).slice(0, 2).join('; ')
    lines.push(
      `- **[${p.id}] (${p.strength.toUpperCase()} · L${p.layer} ${p.category})**: ${p.behavioral_effect?.action || p.intent}${
        prohibitSummary ? ` | NEVER: ${prohibitSummary}` : ''
      }`
    )
  }

  lines.push(
    '',
    '### Tacit Knowledge Protocol',
    '1. **Contextual Packet (`<tacit-context-packet>`)**: When turn/step signals match specific policies, a `<tacit-context-packet>` is injected before the step. Apply `DecisionPolicy` constraints directly.',
    '2. **High-Risk & Ambiguous Decisions (`tacit_evaluate`)**: Before executing gated/irreversible operations (deployments, build submissions, code-review label operations, or release-branch architectural trade-offs), call `tacit_evaluate` to verify compliance and conflict resolution. If `verdict === "escalate"`, stop and ask the user.',
    '3. **Explicit Search (`tacit_retrieve`)**: When entering an unfamiliar subsystem or debugging a subtle crash or stall trace, call `tacit_retrieve` with domain/signal keywords.',
    '4. **Live Correction Capture (`tacit_propose_candidate`)**: When the user corrects a judgment, states an engineering taboo, or explains why one diagnostic story/patch beats another, call `tacit_propose_candidate` to stage a structured candidate in the Tacit Studio Inbox (without blocking the main task).'
  )

  return lines.join('\n')
}

/**
 * Tier 2: Dynamic Multi-Signal Retriever.
 */
export function retrieveContextualKnowledge(store, signals = {}, options = {}) {
  const workspaceDir = signals.workspace || options.workspaceDir || null
  const { config, policies } = store.loadKnowledge(workspaceDir)
  const allItems = policies
    .map((p) => ({ ...p, kind: 'decision_policy' }))
    .filter((item) => item.status !== 'disabled')

  const textCorpus = [
    signals.query || '',
    signals.prompt || '',
    ...(signals.messages || []),
    ...(signals.keywords || []),
    ...(signals.paths || []),
  ]
    .join('\n')
    .toLowerCase()

  const activeTools = new Set((signals.tools || []).map((t) => String(t)))
  const activeSkills = new Set((signals.skills || []).map((s) => String(s)))
  const activePaths = (signals.paths || []).map((p) => String(p))
  const commandCorpus = (signals.commands || []).map((c) => String(c)).join('\n')
  const domainFilter = signals.domain ? String(signals.domain).toLowerCase() : null
  const kindFilter = signals.kind && signals.kind !== 'all' ? signals.kind : null

  const matched = []

  for (const item of allItems) {
    if (kindFilter && item.kind !== kindFilter) continue
    const itemDomain = String(item.domain || item.scope?.domain || '').toLowerCase()
    if (domainFilter && !itemDomain.includes(domainFilter)) {
      // still allow if keyword/id matches strongly, otherwise skip when explicit domain filter requested
      if (!String(item.id).toLowerCase().includes(domainFilter) && !String(item.title).toLowerCase().includes(domainFilter)) {
        continue
      }
    }

    const reasons = []
    let triggerScore = 0

    // 1. Workspace scope constraint & boost
    const wsList = item.scope?.workspaces || []
    let matchedWorkspacePattern = null
    if (Array.isArray(wsList) && wsList.length > 0) {
      if (!workspaceDir) continue
      for (const wsPattern of wsList) {
        if (workspaceDir.includes(wsPattern) || matchPathGlob(workspaceDir, [wsPattern])) {
          matchedWorkspacePattern = wsPattern
          break
        }
      }
      if (!matchedWorkspacePattern) continue
    }

    // 2. Tool match — structured signals only (a prompt merely containing the
    // word "write" is not a write-tool execution, so the text corpus must
    // never fire a tool trigger).
    const toolGlobs = item.triggers?.path_globs || []
    const pathCorroborates = toolGlobs.length > 0 && activePaths.some((p) => matchPathGlob(p, toolGlobs))
    const commandHit = matchCommandRegexes(commandCorpus, item.triggers?.command_regex)
    const commandCorroborates = Boolean(commandHit)
    const skillCorroborates = (item.triggers?.skills || []).some((s) => activeSkills.has(s))

    for (const t of item.triggers?.tools || []) {
      if (!activeTools.has(t)) continue
      // AND-gate: when the policy also declares path_globs, a tool match only
      // counts when an active path corroborates it ("real C/C++ edits only"),
      // so a write tool call outside the policy's file scope does not fire.
      if (toolGlobs.length > 0 && !pathCorroborates && !commandCorroborates) {
        continue
      }
      // Generic tools (`bash`, `write`, `read`, …) are evidence of nothing on
      // their own: they run in nearly every step. Require corroboration from
      // command text, a path, or a skill before they may activate a policy.
      if (isGenericTool(t) && !pathCorroborates && !commandCorroborates && !skillCorroborates) {
        continue
      }
      reasons.push(`tool:${t}`)
      triggerScore += 4
    }

    // 2b. Command-text match — the precondition's actual content, independent of
    // which tool carried it. This is what makes `smaps_rollup` reachable at all.
    if (commandHit) {
      reasons.push(`command:${commandHit}`)
      triggerScore += 4
    }

    // 3. Skill match — structured signals only (same rationale as tools).
    for (const s of item.triggers?.skills || []) {
      if (activeSkills.has(s)) {
        reasons.push(`skill:${s}`)
        triggerScore += 4
      }
    }

    // 4. Path glob match
    for (const p of activePaths) {
      const hitGlob = matchPathGlob(p, item.triggers?.path_globs || [])
      if (hitGlob) {
        reasons.push(`path:${hitGlob}`)
        triggerScore += 3
        break
      }
    }

    // 5. Keyword / regex match
    for (const kw of item.triggers?.keywords || []) {
      const kwStr = String(kw).toLowerCase()
      if (kwStr && textCorpus.includes(kwStr)) {
        reasons.push(`keyword:${kw}`)
        triggerScore += 2.5
      }
    }

    // 6. Direct ID / domain token match (for explicit tool searches)
    if (signals.query && !signals.strictTriggersOnly) {
      const qLower = String(signals.query).toLowerCase()
      const qTokens = qLower.split(/[^a-z0-9]+/).filter((t) => t.length >= 5)
      const searchableTokens = new Set(
        `${item.id || ''} ${item.domain || item.scope?.domain || ''}`
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .filter(Boolean)
      )
      for (const tok of qTokens) {
        if (searchableTokens.has(tok)) {
          reasons.push(`query:${tok}`)
          triggerScore += 1.0
        }
      }
    }

    // Workspace scope adds a score boost once at least one trigger fired, or fires alone
    // only when the policy defines no specific triggers (tools/skills/path_globs/keywords).
    if (matchedWorkspacePattern) {
      const hasSpecificTriggers =
        (item.triggers?.tools?.length || 0) > 0 ||
        (item.triggers?.skills?.length || 0) > 0 ||
        (item.triggers?.path_globs?.length || 0) > 0 ||
        (item.triggers?.keywords?.length || 0) > 0
      if (reasons.length > 0 || !hasSpecificTriggers) {
        reasons.unshift(`workspace:${matchedWorkspacePattern}`)
        triggerScore += 3
      }
    }

    if (reasons.length === 0) continue

    const strengthWeight = STRENGTH_RANK[item.strength] || 2
    const scopeSpecificity = item._sourceScope === 'workspace' ? 1.5 : 1.0
    const confidence = typeof item.confidence === 'number' ? item.confidence : 0.85
    const score = Number((triggerScore * strengthWeight * scopeSpecificity * confidence).toFixed(3))

    matched.push({
      ...item,
      _matchReasons: Array.from(new Set(reasons)),
      _score: score,
    })
  }

  matched.sort((a, b) => {
    if (b._score !== a._score) return b._score - a._score
    const sa = STRENGTH_RANK[a.strength] || 2
    const sb = STRENGTH_RANK[b.strength] || 2
    if (sb !== sa) return sb - sa
    return (b.confidence || 0) - (a.confidence || 0)
  })

  // Apply session deduplication & token budget if requested
  const maxItems = options.maxItems || config.retrieval?.max_items_per_step || 4
  const maxTokens = options.maxTokens || config.retrieval?.max_tokens_per_step || 1200
  const sessionId = options.sessionId || null
  const dedupe = options.dedupe ?? false
  const injectedSet = sessionId ? store.sessionInjectedIds.get(sessionId) || new Set() : new Set()

  const selected = []
  let usedTokens = 0

  // A match is "structured" when it fired on runtime evidence (tool / skill /
  // path signals) rather than a text hit (keyword / workspace / query).
  const hasStructuredReason = (item) =>
    (item._matchReasons || []).some(
      (r) =>
        r.startsWith('tool:') ||
        r.startsWith('skill:') ||
        r.startsWith('path:') ||
        r.startsWith('command:')
    )

  for (const item of matched) {
    if (selected.length >= maxItems) break
    // Session dedupe applies to every strength (fix: mandatory items no
    // longer bypass it). A mandatory item re-injects only when fresh
    // structured evidence matched this step; otherwise it follows the same
    // once-per-session rule as everything else.
    if (dedupe && injectedSet.has(item.id)) {
      // Re-injection is an explicit opt-in (`injection: every_step`), never a
      // side effect of strength: `mandatory` means "blocking if violated", not
      // "repeat this block every step". Default is once per session.
      if (item.injection !== 'every_step' || !hasStructuredReason(item)) {
        continue
      }
    }
    const formatted = formatSingleItemBlock(item)
    const tokens = estimateTokens(formatted)
    if (selected.length > 0 && usedTokens + tokens > maxTokens) {
      continue
    }
    selected.push({
      ...item,
      _formatted: formatted,
      _tokens: tokens,
    })
    usedTokens += tokens
    if (sessionId && dedupe) {
      injectedSet.add(item.id)
    }
  }

  if (sessionId && dedupe) {
    store.sessionInjectedIds.set(sessionId, injectedSet)
  }

  return {
    items: selected,
    allMatchedCount: matched.length,
    usedTokens,
    packetText: selected.length > 0 ? formatTacitContextPacket(selected) : '',
  }
}

export function formatSingleItemBlock(item) {
  const prohibits = (item.behavioral_effect?.prohibit || []).map((p) => `  - NEVER: ${p}`).join('\n')
  const prefers = (item.behavioral_effect?.prefer || []).map((p) => `  - PREFER: ${p}`).join('\n')
  const ambiguity =
    item.ambiguity?.intentionally_undefined?.length > 0
      ? `Intentionally Undefined (Weigh Context): ${item.ambiguity.intentionally_undefined.join('; ')} | Signals: ${(
          item.ambiguity.signals_to_weigh || []
        ).join('; ')}`
      : ''
  const escalation = item.escalation?.when
    ? `Escalation Trigger: WHEN ${item.escalation.when} -> ${item.escalation.action}`
    : ''

  const actionText = item.behavioral_effect?.action || ''
  const showAction = actionText && actionText.trim() !== String(item.intent || '').trim()
  return [
    `[DECISION POLICY: ${item.id}] (${(item.strength || 'strong').toUpperCase()} · L${item.layer} ${item.category} · confidence=${item.confidence})`,
    `Title: ${item.title}`,
    `Matched on: ${(item._matchReasons || []).join(', ')}`,
    `Intent: ${item.intent}`,
    showAction ? `Action: ${actionText}` : '',
    prohibits,
    prefers,
    ambiguity,
    escalation,
  ]
    .filter(Boolean)
    .join('\n')
}

export function formatTacitContextPacket(items) {
  if (!items || items.length === 0) return ''
  return [
    '<tacit-context-packet>',
    'The following operator tacit knowledge policies matched the current turn signals. Apply them before deciding or calling gated tools:',
    '',
    ...items.map((it) => it._formatted || formatSingleItemBlock(it)),
    '</tacit-context-packet>',
  ].join('\n\n')
}
