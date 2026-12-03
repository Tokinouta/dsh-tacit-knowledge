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

// Folders under a tacit root that hold one YAML file per item. Mutating
// operations validate against this list so a request can never address a path
// outside the repository.
export const ITEM_FOLDERS = ['policies', 'candidates', 'regressions']

// Item ids are file basenames (saveItem enforces the same shape via slugifyId).
export const SAFE_ITEM_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/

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
  activity: {
    persist: true,
    max_file_mb: 2,
    keep_files: 5,
  },
  dream: {
    enabled: true,
    min_hours: 24,
    min_sessions: 5,
    scan_throttle_ms: 600000,
    prune_pending_days: 60,
    drift_min_age_days: 30,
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

/**
 * P4.1 — write validation limits (report.md §5 analogs).
 */
export const MAX_ITEM_BYTES = 102400

export const CREDENTIAL_PATTERNS = [
  { name: 'private_key', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  {
    name: 'bearer_token',
    pattern: /\bBearer\s+[A-Za-z0-9._+/-]{20,}/,
  },
  {
    name: 'known_token_shape',
    pattern: /\b(sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{30,}|gho_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,})\b/,
  },
  {
    name: 'secret_assignment',
    pattern: /\b(api[_-]?key|apikey|secret|passwd|password|access[_-]?token|auth[_-]?token)\b["']?\s*[:=]\s*["']?[A-Za-z0-9+/_-]{16,}/i,
  },
]

export function validateSerializedItem(serialized) {
  const bytes = Buffer.byteLength(serialized, 'utf8')
  if (bytes > MAX_ITEM_BYTES) {
    throw Object.assign(
      new Error(
        `content_too_large: serialized item is ${bytes} bytes (limit ${MAX_ITEM_BYTES}); demote detail into a linked topic file or shorten the body`
      ),
      { code: 'content_too_large', bytes }
    )
  }
  for (const { name, pattern } of CREDENTIAL_PATTERNS) {
    const m = pattern.exec(serialized)
    if (m) {
      throw Object.assign(
        new Error(
          `content_secret: item appears to contain a credential or API key (matched ${name} near "${m[0].slice(0, 24)}…"); remove it before writing. If the credential is real, rotate it.`
        ),
        { code: 'content_secret', patternName: name }
      )
    }
  }
  return true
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
    for (const sub of ITEM_FOLDERS) {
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
    const indexPath = path.join(root, 'index.json')
    const isInitialized = fs.existsSync(configPath) || fs.existsSync(indexPath)

    try {
      if (!fs.existsSync(configPath)) {
        const seedConfig = path.join(this.seedDir, 'config.yaml')
        if (fs.existsSync(seedConfig)) {
          fs.copyFileSync(seedConfig, configPath)
        } else {
          fs.writeFileSync(configPath, yaml.dump(DEFAULT_CONFIG, { lineWidth: 120 }), 'utf8')
        }
      }

      if (!isInitialized) {
        for (const sub of ITEM_FOLDERS) {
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
      }

      this.rebuildIndex(root)
    } catch (err) {
      if (err && (err.code === 'EROFS' || err.code === 'EACCES' || err.code === 'EPERM')) {
        // Read-only sandbox: allow read operations against the existing store without crashing
        return
      }
      throw err
    }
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
            if (parsed.activity && typeof parsed.activity === 'object') {
              Object.assign(base.activity, parsed.activity)
            }
            if (parsed.dream && typeof parsed.dream === 'object') {
              Object.assign(base.dream, parsed.dream)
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
   * Load merged policies across global and optional workspace scope.
   * Respects non_overridable: true on global mandatory items.
   */
  loadKnowledge(workspaceDir = null) {
    const globalPolicies = this.readYamlDir(this.activeGlobalRoot, 'policies', 'global')
    const globalCandidates = this.readYamlDir(this.activeGlobalRoot, 'candidates', 'global')
    const globalRegressions = this.readYamlDir(this.activeGlobalRoot, 'regressions', 'global')

    const policyMap = new Map()
    for (const p of globalPolicies) policyMap.set(p.id, p)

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
      const candidates = this.readYamlDir(rootDir, 'candidates')
      const regressions = this.readYamlDir(rootDir, 'regressions')

      const indexData = {
        version: 1,
        updated_at: new Date().toISOString(),
        counts: {
          policies: policies.length,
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
          evaluation_rules: p.evaluation_rules || [],
          file: `policies/${p._filename}`,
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
    const normalizedScope = scopeLevel === 'project' ? 'workspace' : scopeLevel
    if (normalizedScope === 'workspace' && workspaceDir) {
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
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
      throw Object.assign(new Error(`invalid_id: slugified id "${id}" contains unsafe characters`), {
        code: 'invalid_id',
      })
    }
    const clean = this.stripInternalFields({ ...item, id })
    const serialized = yaml.dump(clean, { lineWidth: 120, noRefs: true })
    validateSerializedItem(serialized)
    const filePath = path.join(rootDir, folder, `${id}.yaml`)
    const tmpPath = `${filePath}.tmp.${process.pid}`
    fs.writeFileSync(tmpPath, serialized, 'utf8')
    fs.renameSync(tmpPath, filePath)
    this.rebuildIndex(rootDir)
    return { ...clean, _file: filePath, _filename: `${id}.yaml`, _sourceScope: scopeLevel }
  }

  deleteItem(folder, id, options = {}) {
    if (!ITEM_FOLDERS.includes(folder)) {
      throw Object.assign(new Error(`invalid_folder: "${folder}" is not a deletable folder`), {
        code: 'invalid_folder',
      })
    }
    const itemId = String(id ?? '')
    if (!SAFE_ITEM_ID_PATTERN.test(itemId)) {
      throw Object.assign(new Error(`invalid_id: "${itemId}" is not a safe item id`), {
        code: 'invalid_id',
      })
    }
    const roots = [this.activeGlobalRoot]
    const wsRoot = this.getWorkspaceRoot(options.workspaceDir)
    if (wsRoot) roots.push(wsRoot)
    let deleted = false
    for (const rootDir of roots) {
      for (const ext of ['.yaml', '.yml']) {
        const p = path.join(rootDir, folder, `${itemId}${ext}`)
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
    const draftPayload = candidateInput.draft_payload || this.buildDefaultDraftPayload(candidateInput)

    const candidate = {
      id,
      status: 'pending',
      proposed_kind: 'decision_policy',
      title: candidateInput.title || 'Untitled Tacit Candidate',
      layer: Number(candidateInput.layer) || 2,
      category: candidateInput.category || 'heuristic',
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

  buildDefaultDraftPayload(input) {
    const itemId = slugifyId((input.id || input.title || 'tacit-item').replace(/^cand-/, ''))
    const now = new Date().toISOString()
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
      evaluation_rules: input.evaluation_rules || [],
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
    if (action === 'graduate_to_skill' && !cand) {
      return this.graduateToSkill(candidateId, { ...(edits || {}), ...options })
    }
    if (!cand) {
      throw new Error(`Candidate not found: ${candidateId}`)
    }

    if (action === 'reject') {
      this.deleteItem('candidates', candidateId, options)
      return { action: 'rejected', candidateId }
    }

    if (action === 'graduate_to_skill') {
      return this.graduateToSkill(candidateId, { ...(edits || {}), ...options })
    }

    const baseDraft = cand.draft_payload || this.buildDefaultDraftPayload(cand)
    const payload = {
      ...baseDraft,
      title: cand.title || baseDraft.title,
      layer: cand.layer ?? baseDraft.layer,
      category: cand.category || baseDraft.category,
      domain: cand.domain || baseDraft.domain,
      strength: cand.strength || baseDraft.strength,
      confidence: cand.confidence ?? baseDraft.confidence,
      intent: cand.summary || baseDraft.intent,
      ...(edits || {}),
    }
    payload.kind = 'decision_policy'
    payload.status = 'active'
    payload.provenance = {
      ...(payload.provenance || {}),
      origin: payload.provenance?.origin || `Promoted from candidate ${candidateId}`,
      created_at: payload.provenance?.created_at || cand.created_at || new Date().toISOString(),
      last_validated: new Date().toISOString(),
      validation_count: (payload.provenance?.validation_count || 0) + 1,
    }

    const saved = this.saveItem('policies', payload, {
      ...options,
      scopeLevel: payload.scope?.level || options.scopeLevel || 'global',
    })
    this.deleteItem('candidates', candidateId, options)
    return { action: 'approved', candidateId, item: saved }
  }

  graduateToSkill(itemId, options = {}) {
    const knowledge = this.loadKnowledge(options.workspaceDir)
    const cand = knowledge.candidates.find((c) => c.id === itemId)
    const policy = knowledge.policies.find((p) => p.id === itemId)
    const item = cand || policy
    if (!item) {
      throw Object.assign(new Error(`Knowledge item or candidate not found: ${itemId}`), {
        code: 'not_found',
      })
    }
    const draft = item.draft_payload || item
    const skillName = slugifyId(options.skillName || options.skill_name || draft.triggers?.skills?.[0] || item.domain || 'unnamed-skill')
    const targetSection = options.targetSection || options.target_section || null
    const skillsRoot = options.skillsRoot || process.env.DSH_SKILLS_DIR || path.join(os.homedir(), '.dsh', 'skills')
    const skillFile = path.join(skillsRoot, skillName, 'SKILL.md')

    const title = draft.title || item.title || itemId
    const intent = draft.intent || item.summary || ''
    const actionText = draft.behavioral_effect?.action || item.summary || ''
    const prohibitList = draft.behavioral_effect?.prohibit || []
    const preferList = draft.behavioral_effect?.prefer || []
    const antiPatterns = draft.anti_patterns || []

    const lines = [
      `### ${title}${targetSection ? ` (${targetSection})` : ''}`,
      intent ? `- **When / Why**: ${intent}` : null,
      actionText && actionText !== intent ? `- **Rule**: ${actionText}` : null,
      ...prohibitList.map((p) => `- **NEVER**: ${p}`),
      ...preferList.map((p) => `- **PREFER**: ${p}`),
      ...antiPatterns.map((ap) => `- **Pitfall**: \`${ap.pattern}\` — ${ap.why_avoid}`),
      item.evidence?.user_quote ? `- **Origin**: "${item.evidence.user_quote}"` : null,
    ].filter(Boolean)
    const snippet = lines.join('\n') + '\n'

    let writtenTo = null
    let writeError = null
    if (fs.existsSync(skillFile)) {
      try {
        const existing = fs.readFileSync(skillFile, 'utf8')
        const sep = existing.endsWith('\n\n') ? '' : existing.endsWith('\n') ? '\n' : '\n\n'
        fs.writeFileSync(skillFile, `${existing}${sep}${snippet}`, 'utf8')
        writtenTo = skillFile
      } catch (err) {
        writtenTo = null
        writeError = err
      }
    }

    if (!writtenTo && !options.allowMissingSkill && options.deleteSource === true) {
      throw Object.assign(
        new Error(
          writeError
            ? `skill_write_failed: could not write to ${skillFile}: ${writeError.message}`
            : `skill_not_found: target skill file does not exist: ${skillFile}`
        ),
        { code: writeError ? 'skill_write_failed' : 'skill_not_found', skillFile, snippet }
      )
    }

    const sourceFolder = cand ? 'candidates' : 'policies'
    const shouldDelete = options.deleteSource !== false && (Boolean(writtenTo) || options.allowMissingSkill === true || !options.skillsRoot)
    if (shouldDelete) {
      this.deleteItem(sourceFolder, itemId, options)
    }
    this.recordTurnActivity(options.sessionId || 'studio', {
      type: 'graduate_to_skill',
      id: itemId,
      skillName,
      writtenTo,
      skillFile,
    })
    return {
      action: 'graduated_to_skill',
      id: itemId,
      sourceFolder,
      skillName,
      skillFile,
      writtenTo,
      snippet,
    }
  }

  promoteToRegressionCase(itemId, customScenario = {}, options = {}) {
    const knowledge = this.loadKnowledge(options.workspaceDir)
    const item = knowledge.policies.find((p) => p.id === itemId)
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
          : [`Violate ${item.title}`]),
    }

    return this.saveItem('regressions', regression, options)
  }

  recordTurnActivity(sessionId, entry) {
    const key = sessionId || 'global'
    const stamped = {
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      sessionId: key,
      ...entry,
    }
    const list = this.turnLedger.get(key) || []
    list.unshift(stamped)
    if (list.length > 60) list.length = 60
    this.turnLedger.set(key, list)
    this.appendDurableActivity(stamped)
    return stamped
  }

  /**
   * P1.3 — durable append-only activity log at the global root.
   * Rotation: activity.jsonl -> activity.1.jsonl -> … (keep_files total).
   * Persistence failures are swallowed: the log must never break a host session.
   */
  activityConfig() {
    if (!this._activityCfg) {
      let cfg = DEFAULT_CONFIG.activity
      try {
        const parsed = yaml.load(
          fs.readFileSync(path.join(this.activeGlobalRoot, 'config.yaml'), 'utf8')
        )
        if (parsed?.activity && typeof parsed.activity === 'object') {
          cfg = { ...DEFAULT_CONFIG.activity, ...parsed.activity }
        }
      } catch {
        // fall back to defaults
      }
      this._activityCfg = cfg
    }
    return this._activityCfg
  }

  activityFiles() {
    const keep = Math.max(1, Number(this.activityConfig().keep_files) || 5)
    const files = []
    for (let i = keep - 1; i >= 1; i--) files.push(path.join(this.activeGlobalRoot, `activity.${i}.jsonl`))
    files.push(path.join(this.activeGlobalRoot, 'activity.jsonl'))
    return files
  }

  appendDurableActivity(entry) {
    try {
      if (this.activityConfig().persist === false) return
      const compact = {}
      for (const [key, value] of Object.entries(entry)) {
        if (typeof value === 'string' && value.length > 300) {
          compact[key] = value.slice(0, 300) + '…'
        } else {
          compact[key] = value
        }
      }
      const { max_file_mb } = this.activityConfig()
      const main = path.join(this.activeGlobalRoot, 'activity.jsonl')
      try {
        const st = fs.statSync(main)
        if (st.size > Math.max(0.1, Number(max_file_mb) || 2) * 1024 * 1024) {
          const keep = Math.max(1, Number(this.activityConfig().keep_files) || 5)
          const oldest = path.join(this.activeGlobalRoot, `activity.${keep - 1}.jsonl`)
          if (fs.existsSync(oldest)) fs.unlinkSync(oldest)
          for (let i = keep - 2; i >= 1; i--) {
            const from = path.join(this.activeGlobalRoot, `activity.${i}.jsonl`)
            if (fs.existsSync(from)) fs.renameSync(from, path.join(this.activeGlobalRoot, `activity.${i + 1}.jsonl`))
          }
          fs.renameSync(main, path.join(this.activeGlobalRoot, 'activity.1.jsonl'))
        }
      } catch {
        // main file may not exist yet
      }
      fs.appendFileSync(main, JSON.stringify(compact) + '\n', 'utf8')
    } catch {
      // never let telemetry break the session
    }
  }

  readDurableActivity({ since = null, types = null, limit = 1000 } = {}) {
    const out = []
    for (const file of this.activityFiles()) {
      let text
      try {
        text = fs.readFileSync(file, 'utf8')
      } catch {
        continue
      }
      for (const line of text.split('\n')) {
        const trimmed = line.trim()
        if (!trimmed) continue
        let entry
        try {
          entry = JSON.parse(trimmed)
        } catch {
          continue
        }
        if (since && String(entry.timestamp || '') < String(since)) continue
        if (types && types.length > 0 && !types.includes(entry.type)) continue
        out.push(entry)
      }
    }
    return out.slice(-Math.max(1, Number(limit) || 1000))
  }

  distinctSessionsSince(sinceIso = null) {
    const sessions = new Set()
    for (const entry of this.readDurableActivity({ since: sinceIso, limit: 100000 })) {
      if (entry.sessionId) sessions.add(entry.sessionId)
    }
    return sessions.size
  }

  /**
   * P4.2 — cross-process write lock for multi-file operations (dream, bulk edits).
   * Single-file saves keep atomic tmp+rename; this guards compound sequences
   * against last-writer-wins between Studio HTTP, agent tools, and dream.
   */
  withGlobalLock(fn) {
    const lockPath = path.join(this.activeGlobalRoot, '.write.lock')
    const STALE_MS = 5 * 60 * 1000
    const deadline = Date.now() + 2000
    let fd = null
    for (;;) {
      try {
        fd = fs.openSync(lockPath, 'wx')
        break
      } catch {
        try {
          const st = fs.statSync(lockPath)
          if (Date.now() - st.mtimeMs > STALE_MS) fs.unlinkSync(lockPath)
        } catch {
          // lock vanished between open and stat — retry immediately
        }
        if (Date.now() > deadline) {
          throw Object.assign(new Error('lock_timeout: tacit store write lock busy'), {
            code: 'lock_timeout',
          })
        }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
      }
    }
    try {
      fs.writeSync(fd, `${process.pid} ${new Date().toISOString()}`)
      return fn()
    } finally {
      try {
        fs.closeSync(fd)
      } catch {}
      try {
        fs.unlinkSync(lockPath)
      } catch {}
    }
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
    if (!toolOrPolicy || toolOrPolicy === '*') return
    const key = sessionId || 'global'
    let map = this.evaluatedGates.get(key)
    if (!(map instanceof Map)) {
      map = new Map()
      this.evaluatedGates.set(key, map)
    }
    map.set(toolOrPolicy, Date.now())
  }

  hasEvaluated(sessionId, toolOrPolicy, ttlMs = 10 * 60 * 1000) {
    const key = sessionId || 'global'
    const map = this.evaluatedGates.get(key)
    if (!map) return false
    if (map instanceof Set) return map.has(toolOrPolicy)
    const ts = map.get(toolOrPolicy)
    if (typeof ts !== 'number') return false
    if (Date.now() - ts > ttlMs) {
      map.delete(toolOrPolicy)
      return false
    }
    return true
  }
}
