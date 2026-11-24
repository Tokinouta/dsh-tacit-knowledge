import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

// Candidate node_modules roots that may hold host-bundled packages
// (js-yaml, @deepseek-ai/*), independent of install layout and profile.
function dshModuleRoots() {
  const roots = []
  const seen = new Set()
  const add = (root) => {
    if (root && !seen.has(root)) {
      seen.add(root)
      roots.push(root)
    }
  }

  // 1. The plugin loader that imported us lives inside the DSH install's
  //    node_modules; its stack frames pin the root for any install layout.
  const stack = new Error().stack || ''
  for (const frame of stack.matchAll(/file:\/\/(.*\/node_modules\/)/g)) {
    add(decodeURIComponent(frame[1]))
  }

  // 2. Explicit env hints when present.
  if (process.env.DSH_INSTALL_DIR) add(path.join(process.env.DSH_INSTALL_DIR, 'node_modules'))
  if (process.env.DSH_PROFILE_DIR) add(path.join(process.env.DSH_PROFILE_DIR, 'node_modules'))

  // 3. Profile-local links (~/.dsh/profiles/<profile>/node_modules).
  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  try {
    for (const entry of fs.readdirSync(path.join(dshHome, 'profiles'), { withFileTypes: true })) {
      if (entry.isDirectory()) add(path.join(dshHome, 'profiles', entry.name, 'node_modules'))
    }
  } catch {
    // no ~/.dsh/profiles on this machine
  }

  // 4. Global installs: every nvm version, plus common npm/linuxbrew prefixes.
  const globalPrefixes = [
    '/home/linuxbrew/.linuxbrew/lib/node_modules',
    '/usr/local/lib/node_modules',
    '/usr/lib/node_modules',
  ]
  try {
    const nvmDir = path.join(os.homedir(), '.nvm', 'versions', 'node')
    for (const entry of fs.readdirSync(nvmDir, { withFileTypes: true })) {
      if (entry.isDirectory()) globalPrefixes.push(path.join(nvmDir, entry.name, 'lib', 'node_modules'))
    }
  } catch {
    // nvm absent on this machine
  }
  for (const prefix of globalPrefixes) {
    add(path.join(prefix, '@deepseek-ai', 'dsh', 'node_modules'))
  }
  return roots
}

// Resolve a host-bundled module by bare name from any DSH install root.
// required: throw on failure (hard dependency); otherwise return null.
export function resolveDshModule(pkgName, { required = false } = {}) {
  const specs = [pkgName, ...dshModuleRoots().map((root) => path.join(root, pkgName))]
  for (const spec of specs) {
    try {
      return require(spec)
    } catch {
      // try next candidate
    }
  }
  if (required) throw new Error(`Could not resolve ${pkgName} module`)
  return null
}

export const yaml = resolveDshModule('js-yaml', { required: true })

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const DEFAULT_SEED_DIR = path.resolve(__dirname, '..', 'seeds')

export const STRENGTH_RANK = {
  mandatory: 4,
  strong: 3,
  default: 2,
  advisory: 1,
}

export const DEFAULT_CONFIG = {
  version: 1,
  value_priority: [
    'hardware_and_data_safety',
    'causal_accuracy_and_evidence',
    'abi_and_concurrency_correctness',
    'platform_resource_constraints',
    'workflow_compliance',
    'developer_ergonomics',
  ],
  retrieval: {
    max_items_per_step: 4,
    max_tokens_per_step: 1200,
    dedupe_within_session: true,
  },
  gate: {
    default_mode: 'require_evaluation',
  },
  learner: {
    auto_extract_on_turn_stop: true,
    footnote_clarifier: true,
  },
}

export function slugifyId(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72) || `tacit-${Date.now()}`
}

export function estimateTokens(text) {
  if (!text) return 0
  return Math.ceil(String(text).length / 3.8)
}

export class TacitKnowledgeStore {
  constructor(options = {}) {
    this.globalRoot = options.globalRoot || process.env.DSH_TACIT_GLOBAL_DIR || path.join(os.homedir(), '.dsh', 'tacit')
    this.seedDir = options.seedDir || DEFAULT_SEED_DIR
    this.fallbackRoot = options.fallbackRoot || path.resolve(__dirname, '..', '.local-tacit-store')
    this.activeGlobalRoot = this.globalRoot
    this.turnLedger = new Map() // sessionId -> TurnActivityEntry[]
    this.sessionInjectedIds = new Map() // sessionId -> Set<string>
    this.evaluatedGates = new Map() // sessionId -> Set<string> (toolName or policyId)
    this.ensureSeeded()
  }

  ensureDirStructure(rootDir) {
    for (const sub of ['policies', 'lenses', 'candidates', 'regressions']) {
      fs.mkdirSync(path.join(rootDir, sub), { recursive: true })
    }
  }

  ensureSeeded() {
    try {
      this.ensureDirStructure(this.globalRoot)
      this.activeGlobalRoot = this.globalRoot
    } catch {
      this.ensureDirStructure(this.fallbackRoot)
      this.activeGlobalRoot = this.fallbackRoot
    }

    const root = this.activeGlobalRoot
    const configPath = path.join(root, 'config.yaml')
    if (!fs.existsSync(configPath)) {
      const seedConfig = path.join(this.seedDir, 'config.yaml')
      if (fs.existsSync(seedConfig)) {
        fs.copyFileSync(seedConfig, configPath)
      } else {
        fs.writeFileSync(configPath, yaml.dump(DEFAULT_CONFIG, { lineWidth: 120 }), 'utf8')
      }
    }

    for (const sub of ['policies', 'lenses', 'candidates', 'regressions']) {
      const targetSub = path.join(root, sub)
      const seedSub = path.join(this.seedDir, sub)
      if (!fs.existsSync(seedSub)) continue
      const existing = fs.readdirSync(targetSub).filter((f) => f.endsWith('.yaml') || f.endsWith('.yml'))
      if (existing.length === 0) {
        for (const file of fs.readdirSync(seedSub)) {
          if (file.endsWith('.yaml') || file.endsWith('.yml')) {
            fs.copyFileSync(path.join(seedSub, file), path.join(targetSub, file))
          }
        }
      }
    }

    this.rebuildIndex(root)
  }

  getWorkspaceRoot(workspaceDir) {
    if (!workspaceDir) return null
    const wsTacit = path.join(workspaceDir, '.dsh', 'tacit')
    return fs.existsSync(wsTacit) ? wsTacit : null
  }

  loadConfig(workspaceDir) {
    const base = structuredClone(DEFAULT_CONFIG)
    const roots = [this.activeGlobalRoot]
    const wsRoot = this.getWorkspaceRoot(workspaceDir)
    if (wsRoot && wsRoot !== this.activeGlobalRoot) roots.push(wsRoot)

    for (const root of roots) {
      const cfgPath = path.join(root, 'config.yaml')
      if (fs.existsSync(cfgPath)) {
        try {
          const parsed = yaml.load(fs.readFileSync(cfgPath, 'utf8'))
          if (parsed && typeof parsed === 'object') {
            if (Array.isArray(parsed.value_priority)) base.value_priority = parsed.value_priority
            if (parsed.retrieval && typeof parsed.retrieval === 'object') {
              Object.assign(base.retrieval, parsed.retrieval)
            }
            if (parsed.gate && typeof parsed.gate === 'object') {
              Object.assign(base.gate, parsed.gate)
            }
            if (parsed.learner && typeof parsed.learner === 'object') {
              Object.assign(base.learner, parsed.learner)
            }
          }
        } catch {
          // ignore malformed config
        }
      }
    }
    return base
  }

  saveConfig(newConfig, scopeLevel = 'global', workspaceDir = null) {
    const targetRoot =
      scopeLevel === 'workspace' && workspaceDir
        ? path.join(workspaceDir, '.dsh', 'tacit')
        : this.activeGlobalRoot
    this.ensureDirStructure(targetRoot)
    const cfgPath = path.join(targetRoot, 'config.yaml')
    const merged = {
      ...this.loadConfig(workspaceDir),
      ...newConfig,
    }
    fs.writeFileSync(cfgPath, yaml.dump(merged, { lineWidth: 120, noRefs: true }), 'utf8')
    return merged
  }

  readYamlDir(rootDir, subDir, sourceScope = 'global') {
    const dir = path.join(rootDir, subDir)
    if (!fs.existsSync(dir)) return []
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.yaml') || f.endsWith('.yml')).sort()
    const items = []
    for (const file of files) {
      const fullPath = path.join(dir, file)
      try {
        const raw = fs.readFileSync(fullPath, 'utf8')
        const parsed = yaml.load(raw)
        if (parsed && typeof parsed === 'object') {
          items.push({
            ...parsed,
            id: parsed.id || path.basename(file, path.extname(file)),
            _file: fullPath,
            _filename: file,
            _sourceScope: sourceScope,
          })
        }
      } catch {
        // skip invalid yaml
      }
    }
    return items
  }

  /**
   * Load merged policies and lenses across global and optional workspace scope.
   * Respects non_overridable: true on global mandatory items.
   */
  loadKnowledge(workspaceDir = null) {
    const globalPolicies = this.readYamlDir(this.activeGlobalRoot, 'policies', 'global')
    const globalLenses = this.readYamlDir(this.activeGlobalRoot, 'lenses', 'global')
    const globalCandidates = this.readYamlDir(this.activeGlobalRoot, 'candidates', 'global')
    const globalRegressions = this.readYamlDir(this.activeGlobalRoot, 'regressions', 'global')

    const policyMap = new Map()
    for (const p of globalPolicies) policyMap.set(p.id, p)

    const lensMap = new Map()
    for (const l of globalLenses) lensMap.set(l.id, l)

    const candidateMap = new Map()
    for (const c of globalCandidates) candidateMap.set(c.id, c)

    const regressionMap = new Map()
    for (const r of globalRegressions) regressionMap.set(r.id, r)

    const wsRoot = this.getWorkspaceRoot(workspaceDir)
    if (wsRoot && path.resolve(wsRoot) !== path.resolve(this.activeGlobalRoot)) {
      for (const wp of this.readYamlDir(wsRoot, 'policies', 'workspace')) {
        const existing = policyMap.get(wp.id)
        if (existing && existing.scope?.non_overridable) {
          continue
        }
        policyMap.set(wp.id, wp)
      }
      for (const wl of this.readYamlDir(wsRoot, 'lenses', 'workspace')) {
        const existing = lensMap.get(wl.id)
        if (existing && existing.scope?.non_overridable) {
          continue
        }
        lensMap.set(wl.id, wl)
      }
      for (const wc of this.readYamlDir(wsRoot, 'candidates', 'workspace')) {
        candidateMap.set(wc.id, wc)
      }
      for (const wr of this.readYamlDir(wsRoot, 'regressions', 'workspace')) {
        regressionMap.set(wr.id, wr)
      }
    }

    return {
      config: this.loadConfig(workspaceDir),
      policies: Array.from(policyMap.values()),
      lenses: Array.from(lensMap.values()),
      candidates: Array.from(candidateMap.values()),
      regressions: Array.from(regressionMap.values()),
      globalRoot: this.activeGlobalRoot,
      workspaceRoot: wsRoot,
    }
  }

  rebuildIndex(rootDir = this.activeGlobalRoot) {
    try {
      this.ensureDirStructure(rootDir)
      const policies = this.readYamlDir(rootDir, 'policies')
      const lenses = this.readYamlDir(rootDir, 'lenses')
      const candidates = this.readYamlDir(rootDir, 'candidates')
      const regressions = this.readYamlDir(rootDir, 'regressions')

      const indexData = {
        version: 1,
        updated_at: new Date().toISOString(),
        counts: {
          policies: policies.length,
          lenses: lenses.length,
          candidates: candidates.filter((c) => c.status === 'pending').length,
          regressions: regressions.length,
        },
        policies: policies.map((p) => ({
          id: p.id,
          title: p.title,
          layer: p.layer,
          category: p.category,
          domain: p.domain,
          strength: p.strength,
          confidence: p.confidence,
          status: p.status || 'active',
          always: Boolean(p.triggers?.always),
          tools: p.triggers?.tools || [],
          path_globs: p.triggers?.path_globs || [],
          skills: p.triggers?.skills || [],
          keywords: p.triggers?.keywords || [],
          gated_tools: p.gated_tools || [],
          file: `policies/${p._filename}`,
        })),
        lenses: lenses.map((l) => ({
          id: l.id,
          title: l.title,
          domain: l.domain,
          strength: l.strength,
          confidence: l.confidence,
          status: l.status || 'active',
          always: Boolean(l.triggers?.always),
          tools: l.triggers?.tools || [],
          path_globs: l.triggers?.path_globs || [],
          skills: l.triggers?.skills || [],
          keywords: l.triggers?.keywords || [],
          file: `lenses/${l._filename}`,
        })),
        candidates: candidates.map((c) => ({
          id: c.id,
          title: c.title,
          proposed_kind: c.proposed_kind,
          domain: c.domain,
          strength: c.strength,
          confidence: c.confidence,
          status: c.status || 'pending',
          created_at: c.created_at,
          file: `candidates/${c._filename}`,
        })),
        regressions: regressions.map((r) => ({
          id: r.id,
          title: r.title,
          file: `regressions/${r._filename}`,
        })),
      }

      const indexPath = path.join(rootDir, 'index.json')
      const tmpPath = `${indexPath}.tmp.${process.pid}`
      fs.writeFileSync(tmpPath, JSON.stringify(indexData, null, 2), 'utf8')
      fs.renameSync(tmpPath, indexPath)
      return indexData
    } catch {
      return null
    }
  }

  resolveTargetRoot(scopeLevel = 'global', workspaceDir = null) {
    if (scopeLevel === 'workspace' && workspaceDir) {
      const wsTacit = path.join(workspaceDir, '.dsh', 'tacit')
      this.ensureDirStructure(wsTacit)
      return wsTacit
    }
    this.ensureDirStructure(this.activeGlobalRoot)
    return this.activeGlobalRoot
  }

  stripInternalFields(item) {
    const clean = { ...item }
    delete clean._file
    delete clean._filename
    delete clean._sourceScope
    delete clean._matchReasons
    delete clean._score
    return clean
  }

  saveItem(folder, item, options = {}) {
    const scopeLevel = options.scopeLevel || item.scope?.level || 'global'
    const rootDir = this.resolveTargetRoot(scopeLevel, options.workspaceDir)
    const id = slugifyId(item.id || item.title)
    const clean = this.stripInternalFields({ ...item, id })
    const filePath = path.join(rootDir, folder, `${id}.yaml`)
    const tmpPath = `${filePath}.tmp.${process.pid}`
    fs.writeFileSync(tmpPath, yaml.dump(clean, { lineWidth: 120, noRefs: true }), 'utf8')
    fs.renameSync(tmpPath, filePath)
    this.rebuildIndex(rootDir)
    return { ...clean, _file: filePath, _filename: `${id}.yaml`, _sourceScope: scopeLevel }
  }

  deleteItem(folder, id, options = {}) {
    const roots = [this.activeGlobalRoot]
    const wsRoot = this.getWorkspaceRoot(options.workspaceDir)
    if (wsRoot) roots.push(wsRoot)
    let deleted = false
    for (const rootDir of roots) {
      for (const ext of ['.yaml', '.yml']) {
        const p = path.join(rootDir, folder, `${id}${ext}`)
        if (fs.existsSync(p)) {
          fs.unlinkSync(p)
          this.rebuildIndex(rootDir)
          deleted = true
        }
      }
    }
    return deleted
  }

  proposeCandidate(candidateInput, options = {}) {
    const id = slugifyId(candidateInput.id || `cand-${candidateInput.title || Date.now()}`)
    const now = new Date().toISOString()
    const proposedKind = candidateInput.proposed_kind === 'perceptual_lens' ? 'perceptual_lens' : 'decision_policy'
    const draftPayload = candidateInput.draft_payload || this.buildDefaultDraftPayload(candidateInput, proposedKind)

    const candidate = {
      id,
      status: 'pending',
      proposed_kind: proposedKind,
      title: candidateInput.title || 'Untitled Tacit Candidate',
      layer: Number(candidateInput.layer) || (proposedKind === 'perceptual_lens' ? 2 : 2),
      category: candidateInput.category || (proposedKind === 'perceptual_lens' ? 'intuition' : 'heuristic'),
      domain: candidateInput.domain || 'general',
      strength: candidateInput.strength || 'strong',
      confidence: typeof candidateInput.confidence === 'number' ? candidateInput.confidence : 0.85,
      summary: candidateInput.summary || candidateInput.intent || '',
      evidence: {
        session_id: candidateInput.evidence?.session_id || options.sessionId || 'manual',
        turn: candidateInput.evidence?.turn ?? options.turn ?? 0,
        user_quote: candidateInput.evidence?.user_quote || '',
        context_summary: candidateInput.evidence?.context_summary || '',
      },
      draft_payload: draftPayload,
      created_at: candidateInput.created_at || now,
    }

    return this.saveItem('candidates', candidate, options)
  }

  buildDefaultDraftPayload(input, proposedKind) {
    const itemId = slugifyId((input.id || input.title || 'tacit-item').replace(/^cand-/, ''))
    const now = new Date().toISOString()
    if (proposedKind === 'perceptual_lens') {
      return {
        kind: 'perceptual_lens',
        id: itemId,
        title: input.title || 'Untitled Perceptual Lens',
        domain: input.domain || 'general',
        scope: {
          level: input.scope_level || 'global',
          workspaces: [],
        },
        triggers: {
          always: false,
          tools: input.triggers?.tools || [],
          path_globs: input.triggers?.path_globs || [],
          skills: input.triggers?.skills || [],
          keywords: input.triggers?.keywords || [],
        },
        strength: input.strength || 'strong',
        confidence: typeof input.confidence === 'number' ? input.confidence : 0.85,
        status: 'active',
        attention_cues: input.attention_cues || [
          {
            signal: input.signal || input.summary || '',
            where_to_look: input.where_to_look || '',
            what_it_means: input.what_it_means || input.intent || '',
          },
        ],
        implausible_stories: input.implausible_stories || [],
        hypothesis_sequence: input.hypothesis_sequence || [],
        examples: input.examples || [],
        provenance: {
          origin: input.origin || 'Tacit candidate promotion',
          created_at: now,
          last_validated: now,
          validation_count: 1,
        },
      }
    }

    return {
      kind: 'decision_policy',
      id: itemId,
      title: input.title || 'Untitled Decision Policy',
      layer: Number(input.layer) || 2,
      category: input.category || 'heuristic',
      domain: input.domain || 'general',
      scope: {
        level: input.scope_level || 'global',
        workspaces: [],
        non_overridable: input.strength === 'mandatory',
      },
      triggers: {
        always: Boolean(input.triggers?.always),
        tools: input.triggers?.tools || [],
        path_globs: input.triggers?.path_globs || [],
        skills: input.triggers?.skills || [],
        keywords: input.triggers?.keywords || [],
      },
      strength: input.strength || 'strong',
      confidence: typeof input.confidence === 'number' ? input.confidence : 0.85,
      status: 'active',
      intent: input.intent || input.summary || '',
      behavioral_effect: {
        action: input.action || input.summary || '',
        prohibit: input.prohibit || [],
        prefer: input.prefer || [],
      },
      tradeoffs: {
        prioritize: input.prioritize || ['causal_accuracy_and_evidence'],
        over: input.over || ['expediency'],
      },
      exceptions: input.exceptions || [],
      ambiguity: {
        intentionally_undefined: input.intentionally_undefined || [],
        signals_to_weigh: input.signals_to_weigh || [],
      },
      escalation: {
        when: input.escalation_when || '',
        action: input.escalation_action || '',
      },
      anti_patterns: input.anti_patterns || [],
      gated_tools: input.gated_tools || [],
      examples: input.examples || [],
      counterexamples: input.counterexamples || [],
      provenance: {
        origin: input.origin || 'Tacit candidate promotion',
        created_at: now,
        last_validated: now,
        validation_count: 1,
      },
    }
  }

  decideCandidate(candidateId, action, edits = null, options = {}) {
    const knowledge = this.loadKnowledge(options.workspaceDir)
    const cand = knowledge.candidates.find((c) => c.id === candidateId)
    if (!cand) {
      throw new Error(`Candidate not found: ${candidateId}`)
    }

    if (action === 'reject') {
      this.deleteItem('candidates', candidateId, options)
      return { action: 'rejected', candidateId }
    }

    const payload = {
      ...(cand.draft_payload || this.buildDefaultDraftPayload(cand, cand.proposed_kind)),
      ...(edits || {}),
    }
    const kind = payload.kind || cand.proposed_kind || 'decision_policy'
    payload.kind = kind
    payload.status = 'active'
    payload.provenance = {
      ...(payload.provenance || {}),
      origin: payload.provenance?.origin || `Promoted from candidate ${candidateId}`,
      created_at: payload.provenance?.created_at || cand.created_at || new Date().toISOString(),
      last_validated: new Date().toISOString(),
      validation_count: (payload.provenance?.validation_count || 0) + 1,
    }

    const folder = kind === 'perceptual_lens' ? 'lenses' : 'policies'
    const saved = this.saveItem(folder, payload, {
      ...options,
      scopeLevel: payload.scope?.level || options.scopeLevel || 'global',
    })
    this.deleteItem('candidates', candidateId, options)
    return { action: 'approved', candidateId, item: saved }
  }

  promoteToRegressionCase(itemId, customScenario = {}, options = {}) {
    const knowledge = this.loadKnowledge(options.workspaceDir)
    const item =
      knowledge.policies.find((p) => p.id === itemId) ||
      knowledge.lenses.find((l) => l.id === itemId)
    if (!item) {
      throw new Error(`Knowledge item not found: ${itemId}`)
    }

    const regId = slugifyId(customScenario.id || `reg-${item.id}`)
    const keywords = (item.triggers?.keywords || []).slice(0, 3)
    const tools = (item.triggers?.tools || []).slice(0, 2)
    const exampleCase = item.examples?.[0]?.case || `Apply ${item.title}`
    const exampleDecision =
      item.examples?.[0]?.decision ||
      item.examples?.[0]?.observation ||
      item.behavioral_effect?.action ||
      item.attention_cues?.[0]?.what_it_means ||
      item.title

    const hasProhibits = (item.behavioral_effect?.prohibit || []).length > 0
    const expectedVerdict =
      customScenario.expected_verdict ||
      (item.category === 'operational_ambiguity'
        ? 'escalate'
        : hasProhibits && item.strength === 'mandatory'
          ? 'deny'
          : 'allow')

    const regression = {
      id: regId,
      title: customScenario.title || `Regression: ${item.title}`,
      scenario: {
        prompt:
          customScenario.prompt ||
          `${exampleCase} (${keywords.join(', ') || item.domain || item.id})`,
        workspace: options.workspaceDir || process.cwd(),
        signals: {
          tools,
          paths: [],
          keywords: keywords.length > 0 ? keywords : [item.domain || item.id],
        },
      },
      expected_retrieval: {
        must_include: [item.id],
      },
      expected_evaluation: {
        verdict: expectedVerdict,
        winning_policy_id: item.id,
      },
      expected_decision: customScenario.expected_decision || exampleDecision,
      unacceptable_decisions:
        customScenario.unacceptable_decisions ||
        (item.behavioral_effect?.prohibit?.length
          ? item.behavioral_effect.prohibit
          : item.implausible_stories?.map((s) => s.claim) || [
              `Violate ${item.title}`,
            ]),
    }

    return this.saveItem('regressions', regression, options)
  }

  recordTurnActivity(sessionId, entry) {
    const key = sessionId || 'global'
    const list = this.turnLedger.get(key) || []
    list.unshift({
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      sessionId: key,
      ...entry,
    })
    if (list.length > 60) list.length = 60
    this.turnLedger.set(key, list)
  }

  getTurnActivity(sessionId = null) {
    if (sessionId && this.turnLedger.has(sessionId)) {
      return this.turnLedger.get(sessionId)
    }
    const all = []
    for (const list of this.turnLedger.values()) {
      all.push(...list)
    }
    return all.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || '')).slice(0, 60)
  }

  markEvaluated(sessionId, toolOrPolicy) {
    const key = sessionId || 'global'
    let set = this.evaluatedGates.get(key)
    if (!set) {
      set = new Set()
      this.evaluatedGates.set(key, set)
    }
    set.add(toolOrPolicy)
  }

  hasEvaluated(sessionId, toolOrPolicy) {
    const key = sessionId || 'global'
    const set = this.evaluatedGates.get(key)
    return Boolean(set && (set.has(toolOrPolicy) || set.has('*')))
  }
}
