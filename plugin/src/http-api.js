import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { runRegressionSuite } from './learner.js'
import { evaluateTacitDecision } from './evaluator.js'
import { retrieveContextualKnowledge, formatAlwaysOnConstitution } from './retriever.js'
import { runDream } from './dream.js'

const MAX_BODY_BYTES = 256 * 1024
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const BUNDLED_DOCS_DIR = path.join(__dirname, '..', 'docs')

const DOC_TITLES = {
  'README.md': 'Overview & Quick Start',
  'user-guide.md': 'User Guide',
  'tutorials.md': 'Hands-on Tutorials',
}

function loadBundledDoc(file) {
  const safe = path.basename(file)
  const full = path.join(BUNDLED_DOCS_DIR, safe)
  if (!full.startsWith(BUNDLED_DOCS_DIR)) throw new Error('Invalid doc path')
  return fs.promises.readFile(full, 'utf8')
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let bytes = 0
    req.on('data', (chunk) => {
      bytes += chunk.length
      if (bytes > MAX_BODY_BYTES) {
        req.destroy()
        reject(new Error('Request body exceeds 256KB'))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch (err) {
        reject(new Error('Invalid JSON body'))
      }
    })
    req.on('error', reject)
  })
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(body)
}

export function registerTacitHttpApi(ctx, store) {
  ctx.inject(['webServer'], (webCtx) => {
    const registerExact = (routePath, handler, label) => {
      webCtx.effect(
        () =>
          webCtx.webServer.register({
            kind: 'exact',
            path: routePath,
            handler: async (req, res) => {
              try {
                await handler(req, res)
              } catch (err) {
                sendJson(res, 500, {
                  error: err instanceof Error ? err.message : String(err),
                })
              }
            },
          }),
        label
      )
    }

    // 1. GET /api/tacit/overview — returns full knowledge store, config, counts, and recent turn activity
    registerExact(
      '/api/tacit/overview',
      async (req, res) => {
        const url = new URL(req.url || '/api/tacit/overview', 'http://localhost')
        const workspaceDir = url.searchParams.get('workspace') || null
        const sessionId = url.searchParams.get('sessionId') || null
        const k = store.loadKnowledge(workspaceDir)
        const activity = store.getTurnActivity(sessionId)
        const durableActivity = store.readDurableActivity({ limit: 50 })
        sendJson(res, 200, {
          globalRoot: k.globalRoot,
          workspaceRoot: k.workspaceRoot,
          config: k.config,
          counts: {
            policies: k.policies.length,
            candidates: k.candidates.filter((c) => c.status === 'pending').length,
            regressions: k.regressions.length,
          },
          policies: k.policies,
          candidates: k.candidates,
          regressions: k.regressions,
          activity,
          durableActivity,
          constitutionPreview: formatAlwaysOnConstitution(store, workspaceDir),
        })
      },
      'dsh-tacit-knowledge:api-overview'
    )

    // 2. POST /api/tacit/item/save — create or update a policy, lens, candidate, or regression
    registerExact(
      '/api/tacit/item/save',
      async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'Method not allowed' })
          return
        }
        const body = await readJsonBody(req)
        const folder = body.folder || 'policies'
        if (!['policies', 'candidates', 'regressions'].includes(folder)) {
          sendJson(res, 400, { error: `Invalid folder: ${folder}` })
          return
        }
        if (!body.item || typeof body.item !== 'object') {
          sendJson(res, 400, { error: 'Missing item payload' })
          return
        }
        const saved = store.saveItem(folder, body.item, {
          scopeLevel: body.scopeLevel || body.item.scope?.level || 'global',
          workspaceDir: body.workspaceDir || null,
        })
        sendJson(res, 200, { ok: true, item: saved })
      },
      'dsh-tacit-knowledge:api-item-save'
    )

    // 3. POST /api/tacit/item/delete — delete an item
    registerExact(
      '/api/tacit/item/delete',
      async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'Method not allowed' })
          return
        }
        const body = await readJsonBody(req)
        if (!body.folder || !body.id) {
          sendJson(res, 400, { error: 'folder and id are required' })
          return
        }
        // The store validates the folder whitelist and the id shape (ids are
        // file basenames); surface those as 400 rather than a proxy 500.
        try {
          const deleted = store.deleteItem(body.folder, body.id, {
            workspaceDir: body.workspaceDir || null,
          })
          sendJson(res, 200, { ok: true, deleted })
        } catch (err) {
          const badRequest = err?.code === 'invalid_folder' || err?.code === 'invalid_id'
          sendJson(res, badRequest ? 400 : 500, { error: err.message || String(err) })
        }
      },
      'dsh-tacit-knowledge:api-item-delete'
    )

    // 4. POST /api/tacit/candidate/decide — approve, edit+approve, reject, or graduate_to_skill candidate
    registerExact(
      '/api/tacit/candidate/decide',
      async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'Method not allowed' })
          return
        }
        const body = await readJsonBody(req)
        if (!body.id || !['approve', 'reject', 'graduate_to_skill'].includes(body.action)) {
          sendJson(res, 400, { error: 'id and action (approve|reject|graduate_to_skill) are required' })
          return
        }
        const outcome = store.decideCandidate(body.id, body.action, body.edits || null, {
          scopeLevel: body.scopeLevel || 'global',
          workspaceDir: body.workspaceDir || null,
          skillName: body.skillName || null,
          targetSection: body.targetSection || null,
        })
        sendJson(res, 200, { ok: true, ...outcome })
      },
      'dsh-tacit-knowledge:api-candidate-decide'
    )

    // 4b. POST /api/tacit/item/graduate — graduate a candidate or policy into a skill
    registerExact(
      '/api/tacit/item/graduate',
      async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'Method not allowed' })
          return
        }
        const body = await readJsonBody(req)
        if (!body.id || !body.skillName) {
          sendJson(res, 400, { error: 'id and skillName are required' })
          return
        }
        const outcome = store.graduateToSkill(body.id, {
          skillName: body.skillName,
          targetSection: body.targetSection || null,
          workspaceDir: body.workspaceDir || null,
        })
        sendJson(res, 200, { ok: true, ...outcome })
      },
      'dsh-tacit-knowledge:api-item-graduate'
    )

    // 5. POST /api/tacit/regressions/run — execute Stage 1 or Stage 2 regression suite
    registerExact(
      '/api/tacit/regressions/run',
      async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'Method not allowed' })
          return
        }
        const body = await readJsonBody(req)
        const report = await runRegressionSuite(store, {
          workspaceDir: body.workspaceDir || null,
          regressionId: body.regressionId || null,
          mode: body.mode || 'stage1',
        })
        sendJson(res, 200, { ok: true, report })
      },
      'dsh-tacit-knowledge:api-regressions-run'
    )

    // 6. POST /api/tacit/regressions/promote — 1-click promote policy/lens to regression case
    registerExact(
      '/api/tacit/regressions/promote',
      async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'Method not allowed' })
          return
        }
        const body = await readJsonBody(req)
        if (!body.itemId) {
          sendJson(res, 400, { error: 'itemId is required' })
          return
        }
        const regression = store.promoteToRegressionCase(
          body.itemId,
          body.customScenario || {},
          { workspaceDir: body.workspaceDir || null }
        )
        sendJson(res, 200, { ok: true, regression })
      },
      'dsh-tacit-knowledge:api-regressions-promote'
    )

    // 7. POST /api/tacit/simulate — test Retriever & Evaluator against arbitrary prompt/signals from Active Turn Inspector
    registerExact(
      '/api/tacit/simulate',
      async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'Method not allowed' })
          return
        }
        const body = await readJsonBody(req)
        const retrieved = retrieveContextualKnowledge(
          store,
          {
            workspace: body.workspace || null,
            query: body.prompt || '',
            tools: body.tools || [],
            paths: body.paths || [],
            keywords: body.keywords || [],
          },
          {
            workspaceDir: body.workspace || null,
            maxItems: 6,
            maxTokens: 2400,
            dedupe: false,
          }
        )
        const evaluated = evaluateTacitDecision(
          store,
          {
            workspace: body.workspace || null,
            proposed_action: body.prompt || '',
            target_tool: body.tools?.[0] || '',
            context_signals: body.keywords || [],
            paths: body.paths || [],
          },
          {
            workspaceDir: body.workspace || null,
            sessionId: body.sessionId || 'inspector-sim',
          }
        )
        sendJson(res, 200, {
          ok: true,
          retrieved: {
            items: retrieved.items,
            usedTokens: retrieved.usedTokens,
            packetText: retrieved.packetText,
          },
          evaluated,
        })
      },
      'dsh-tacit-knowledge:api-simulate'
    )

    // 8. POST /api/tacit/config — update value_priority / retrieval / gate settings
    registerExact(
      '/api/tacit/config',
      async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'Method not allowed' })
          return
        }
        const body = await readJsonBody(req)
        const updated = store.saveConfig(body.config || {}, body.scopeLevel || 'global', body.workspaceDir || null)
        sendJson(res, 200, { ok: true, config: updated })
      },
      'dsh-tacit-knowledge:api-config'
    )

    // 9. POST /api/tacit/dream — run memory consolidation (dryRun default)
    registerExact(
      '/api/tacit/dream',
      async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'Method not allowed' })
          return
        }
        const body = await readJsonBody(req)
        try {
          const report = await runDream(store, {
            workspaceDir: body.workspaceDir || null,
            dryRun: body.dryRun !== false,
            force: body.force === true,
          })
          sendJson(res, 200, { ok: true, report })
        } catch (err) {
          sendJson(res, 500, { error: String(err?.message || err), code: err?.code })
        }
      },
      'dsh-tacit-knowledge:api-dream'
    )

    // 10. GET /api/tacit/docs[?id=<file>] — bundled guide & tutorials markdown
    //    Without `id`: list available docs. With `id`: return one doc's content.
    const docsCache = new Map()
    registerExact(
      '/api/tacit/docs',
      async (req, res) => {
        const url = new URL(req.url || '/api/tacit/docs', 'http://localhost')
        const id = url.searchParams.get('id')
        if (!id) {
          const docs = []
          for (const [file, title] of Object.entries(DOC_TITLES)) {
            try {
              const stat = await fs.promises.stat(path.join(BUNDLED_DOCS_DIR, file))
              docs.push({ id: file, title, size: stat.size })
            } catch {
              // bundled doc missing — skip
            }
          }
          sendJson(res, 200, { ok: true, docs })
          return
        }
        if (!Object.prototype.hasOwnProperty.call(DOC_TITLES, path.basename(id))) {
          sendJson(res, 404, { error: `Unknown doc: ${id}` })
          return
        }
        let content = docsCache.get(id)
        if (content === undefined) {
          content = await loadBundledDoc(id)
          docsCache.set(id, content)
        }
        sendJson(res, 200, {
          ok: true,
          doc: { id: path.basename(id), title: DOC_TITLES[path.basename(id)], content },
        })
      },
      'dsh-tacit-knowledge:api-docs'
    )
  })
}
