/**
 * P3.1 — Dream: offline memory consolidation (report.md §3 analog).
 *
 * Gated on cadence (>= min_hours since last run AND >= min_sessions seen in the
 * durable activity log), throttled between scans. Phases:
 *   A orient     — load knowledge, count items
 *   B gather     — match statistics from the durable activity log; drift =
 *                  enabled items never injected and older than drift_min_age_days
 *   C consolidate— merge near-duplicate candidates (same kind+domain, title
 *                  token jaccard >= 0.6); report gated-tool overlaps between
 *                  enabled policies (review surface, no auto-change)
 *   D prune      — pending candidates older than prune_pending_days with no
 *                  injection matches are moved to .trash/ (reversible)
 *
 * dryRun (default) computes the full plan and touches nothing except
 * dream-state.json (scan throttle) and one activity entry.
 * The real run applies merges/prunes under the global write lock.
 */
import fs from 'node:fs'
import path from 'node:path'
import { runRegressionSuite } from './learner.js'

const DREAM_STATE_FILE = 'dream-state.json'

function tokenize(text) {
  return new Set(
    String(text || '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3)
  )
}

function jaccard(a, b) {
  if (a.size === 0 || b.size === 0) return 0
  let inter = 0
  for (const t of a) if (b.has(t)) inter++
  return inter / (a.size + b.size - inter)
}

export function loadDreamState(store) {
  try {
    const raw = fs.readFileSync(path.join(store.activeGlobalRoot, DREAM_STATE_FILE), 'utf8')
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object') return parsed
  } catch {}
  return { last_run_at: null, last_scan_at: null, sessions_at_last_run: 0, runs: 0 }
}

export function saveDreamState(store, state) {
  const file = path.join(store.activeGlobalRoot, DREAM_STATE_FILE)
  const tmp = `${file}.tmp.${process.pid}`
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8')
  fs.renameSync(tmp, file)
}

export async function runDream(store, options = {}) {
  const dryRun = options.dryRun !== false
  const force = options.force === true
  const now = options.now ? new Date(options.now) : new Date()
  const workspaceDir = options.workspaceDir || null
  const config = store.loadConfig(workspaceDir).dream
  const state = loadDreamState(store)

  const report = {
    dryRun,
    ranAt: now.toISOString(),
    skipped: null,
    stats: {},
    drift: [],
    merges: [],
    prunes: [],
    gatedToolOverlaps: [],
    regression: null,
    changes: [],
  }

  // --- gating & throttle ---
  const lastScan = state.last_scan_at ? new Date(state.last_scan_at).getTime() : 0
  if (!force && now.getTime() - lastScan < (config.scan_throttle_ms || 600000)) {
    report.skipped = 'throttled'
    return report
  }
  const sinceIso = state.last_run_at
  const sessionsSeen = store.distinctSessionsSince(sinceIso)
  if (!force) {
    const hoursSince = state.last_run_at
      ? (now.getTime() - new Date(state.last_run_at).getTime()) / 3600000
      : Infinity
    if (hoursSince < (config.min_hours ?? 24) || sessionsSeen < (config.min_sessions ?? 5)) {
      saveDreamState(store, { ...state, last_scan_at: now.toISOString() })
      report.skipped = 'gating'
      report.stats = { hoursSince, sessionsSeen, needHours: config.min_hours ?? 24, needSessions: config.min_sessions ?? 5 }
      return report
    }
  }

  // --- Phase A: orient ---
  const { policies, candidates } = store.loadKnowledge(workspaceDir)
  report.stats.items = {
    policies: policies.length,
    candidates: candidates.length,
    pending: candidates.filter((c) => c.status === 'pending').length,
  }

  // --- Phase B: gather (match statistics from the durable activity log) ---
  const injections = store.readDurableActivity({ since: sinceIso, types: ['pre_step_injection'], limit: 100000 })
  const matchedIds = new Set()
  for (const entry of injections) {
    for (const id of entry.matchedIds || []) matchedIds.add(id)
  }
  report.stats.activity = { injectionEvents: injections.length, distinctMatchedItems: matchedIds.size }

  const driftMinAgeDays = config.drift_min_age_days ?? 30
  const ageDays = (item) => {
    if (!item.created_at) return 0
    const ms = new Date(item.created_at).getTime()
    return Number.isFinite(ms) ? (now.getTime() - ms) / 86400000 : 0
  }
  const drifted = (item) =>
    (item.status ?? 'active') !== 'disabled' &&
    !matchedIds.has(item.id) &&
    !item.triggers?.always &&
    ageDays(item) >= driftMinAgeDays
  for (const p of policies) if (drifted(p)) report.drift.push({ id: p.id, kind: 'decision_policy', ageDays: Math.round(ageDays(p)) })

  // --- Phase C: consolidate ---
  const pending = candidates.filter((c) => (c.status ?? 'pending') === 'pending')
  const byKindDomain = new Map()
  for (const c of pending) {
    const key = `${c.proposed_kind || 'decision_policy'}|${String(c.domain || 'general').toLowerCase()}`
    if (!byKindDomain.has(key)) byKindDomain.set(key, [])
    byKindDomain.get(key).push(c)
  }
  const mergedAway = new Set()
  for (const group of byKindDomain.values()) {
    for (let i = 0; i < group.length; i++) {
      if (mergedAway.has(group[i].id)) continue
      for (let j = i + 1; j < group.length; j++) {
        if (mergedAway.has(group[j].id)) continue
        if (jaccard(tokenize(group[i].title), tokenize(group[j].title)) >= 0.6) {
          mergedAway.add(group[j].id)
          report.merges.push({ keep: group[i].id, drop: group[j].id, reason: 'near-duplicate title (jaccard>=0.6)' })
        }
      }
    }
  }

  // gated-tool overlap between enabled policies: review surface only (runtime
  // conflict resolution already exists; dream just surfaces the pairs)
  const active = policies.filter((p) => (p.status ?? 'active') !== 'disabled' && (p.gated_tools || []).length > 0)
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const toolsA = new Set((active[i].gated_tools || []).map((g) => g.tool))
      const sharedTools = Array.from(new Set((active[j].gated_tools || []).filter((g) => toolsA.has(g.tool)).map((g) => g.tool)))
      if (sharedTools.length > 0) {
        report.gatedToolOverlaps.push({ a: active[i].id, b: active[j].id, tools: sharedTools })
      }
    }
  }

  // --- Phase D: prune (pending candidates, stale + never matched) ---
  // Merge-keepers are exempt: they just absorbed evidence this run and must
  // survive for review; only dropped duplicates and independent stale
  // candidates go to .trash.
  const prunePendingDays = config.prune_pending_days ?? 60
  const keepIds = new Set(report.merges.map((m) => m.keep))
  for (const c of pending) {
    if (mergedAway.has(c.id) || keepIds.has(c.id)) continue
    if (ageDays(c) >= prunePendingDays && !matchedIds.has(c.id)) {
      report.prunes.push({ id: c.id, kind: 'candidate', ageDays: Math.round(ageDays(c)), destination: '.trash/candidates/' })
    }
  }

  // --- regression gate (Stage 1, deterministic, 0 tokens) ---
  if (options.regression !== false) {
    try {
      const suite = store.loadKnowledge(workspaceDir).regressions
      if (suite.length > 0) {
        const suiteReport = await runRegressionSuite(store, { mode: 'stage1', workspaceDir })
        const results = suiteReport?.results || []
        const failed = results.filter((r) => !r.passed).map((r) => r.id)
        report.regression = { stage1: { total: suiteReport?.total ?? results.length, failed } }
      }
    } catch (err) {
      report.regression = { stage1: { error: String(err?.message || err) } }
    }
  }

  if (dryRun) {
    saveDreamState(store, { ...state, last_scan_at: now.toISOString() })
    store.recordTurnActivity('dream', {
      type: 'dream_dry_run',
      dryRun: true,
      driftCount: report.drift.length,
      mergeCount: report.merges.length,
      pruneCount: report.prunes.length,
    })
    report.changes.push('dream-state.json (scan throttle stamp)')
    return report
  }

  // --- real run: apply under the global write lock ---
  store.withGlobalLock(() => {
    const roots = [store.activeGlobalRoot]
    const wsRoot = store.getWorkspaceRoot(workspaceDir)
    if (wsRoot) roots.push(wsRoot)
    const moveToTrash = (folder, id) => {
      for (const root of roots) {
        const target = path.join(root, '.trash', folder)
        for (const ext of ['.yaml', '.yml']) {
          const src = path.join(root, folder, `${id}${ext}`)
          if (fs.existsSync(src)) {
            fs.mkdirSync(target, { recursive: true })
            const dest = path.join(target, `${id}${new Date().toISOString().replace(/[:.]/g, '-')}${ext}`)
            try {
              fs.renameSync(src, dest)
            } catch {
              fs.copyFileSync(src, dest)
              fs.unlinkSync(src)
            }
            report.changes.push(`.trash/${folder}/${path.basename(dest)}`)
          }
        }
      }
    }

    // merges: keep the older candidate, fold evidence, trash the duplicate
    const byId = new Map(pending.map((c) => [c.id, c]))
    for (const merge of report.merges) {
      const keep = byId.get(merge.keep)
      const drop = byId.get(merge.drop)
      if (!keep || !drop) continue
      const summaryParts = [
        keep.evidence?.context_summary || '',
        keep.evidence?.user_quote || '',
        `merged-from: ${drop.id} ("${drop.title}", quote: ${drop.evidence?.user_quote || 'n/a'})`,
      ].filter(Boolean)
      store.saveItem(
        'candidates',
        {
          ...keep,
          merged_from: [...(keep.merged_from || []), drop.id],
          evidence: { ...keep.evidence, context_summary: summaryParts.join(' | ').slice(0, 2000) },
        },
        { workspaceDir, scopeLevel: keep._sourceScope || keep.scope?.level || 'global' }
      )
      moveToTrash('candidates', drop.id)
      report.changes.push(`candidates/${keep.id}.yaml (evidence merged)`)
    }

    for (const prune of report.prunes) {
      moveToTrash('candidates', prune.id)
    }

    for (const root of roots) {
      store.rebuildIndex(root)
    }
  })

  saveDreamState(store, {
    ...state,
    last_run_at: now.toISOString(),
    last_scan_at: now.toISOString(),
    sessions_at_last_run: sessionsSeen,
    runs: (state.runs || 0) + 1,
  })
  store.recordTurnActivity('dream', {
    type: 'dream_run',
    dryRun: false,
    driftCount: report.drift.length,
    mergeCount: report.merges.length,
    pruneCount: report.prunes.length,
    changes: report.changes.length,
  })
  report.changes.push('dream-state.json (consolidation stamp)')
  return report
}
