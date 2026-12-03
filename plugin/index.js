import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { TacitKnowledgeStore, resolveDshModule } from './src/store.js'
import {
  formatAlwaysOnConstitution,
  retrieveContextualKnowledge,
  extractPathMentions,
  extractSkillNames,
} from './src/retriever.js'
import { checkToolPreExecuteGate } from './src/evaluator.js'
import { autoStageCandidateFromTurn, extractHumanTextFromMessages } from './src/learner.js'
import { registerTacitTools } from './src/tools.js'
import { registerTacitHttpApi } from './src/http-api.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const bundledSkillDir = path.join(__dirname, 'skills')

const dshLlm = resolveDshModule('@deepseek-ai/dsh-llm')
const dshSkillFs = resolveDshModule('@deepseek-ai/dsh-skill-filesystem')

export function makeUserMessage(text, { createUserMessage } = {}) {
  const content = [{ type: 'text', text }]
  const source = { kind: 'user' }
  const factory = createUserMessage === undefined ? dshLlm?.createUserMessage : createUserMessage
  const base =
    (typeof factory === 'function' ? factory({ content, source }) : null) || {
      role: 'user',
      content,
      source,
      timestamp: Date.now(),
    }
  // Every spliced message must be an "identified message": DSH's session loader
  // fails closed on load ("session event at seq N lacks an identified message"
  // -> SessionPersistenceCorruptionError) when a user/message event lacks a
  // non-empty string id, so a single id-less message corrupts the whole log.
  const id = typeof base.id === 'string' && base.id !== '' ? base.id : randomUUID()
  return { ...base, id }
}

function extractTextFromMessages(messages = []) {
  const chunks = []
  for (const m of messages) {
    if (!m) continue
    if (typeof m.content === 'string') {
      chunks.push(m.content)
    } else if (Array.isArray(m.content)) {
      for (const part of m.content) {
        if (part?.type === 'text' && typeof part.text === 'string') {
          chunks.push(part.text)
        }
      }
    }
  }
  return chunks.join('\n')
}

// File-path-ish argument keys commonly used by editor/filesystem tools. Used
// to corroborate `triggers.path_globs` for tool matches (AND-gate): a
// write/edit tool call only matters to a scoped policy when its target path
// actually matches the policy's globs.
function extractToolArgPaths(exec) {
  const args = exec?.args || exec?.input || exec?.parameters || null
  if (!args || typeof args !== 'object') return []
  const out = []
  for (const key of ['file_path', 'path', 'notebook_path', 'directory', 'cwd', 'workdir']) {
    const v = args[key]
    if (typeof v === 'string' && v.trim()) out.push(v)
  }
  if (Array.isArray(args.paths)) {
    for (const v of args.paths) {
      if (typeof v === 'string' && v.trim()) out.push(v)
    }
  }
  return out
}

/**
 * Harvest the command text a tool call is about to run. This is the structured
 * signal that separates "ran a shell command" from "ran smaps_rollup on the
 * device", so `triggers.command_regex` has real evidence to match.
 */
function extractToolCommandText(exec) {
  const args = exec?.args || exec?.input || exec?.parameters || null
  if (!args || typeof args !== 'object') return []
  const out = []
  for (const key of ['command', 'cmd', 'script']) {
    const v = args[key]
    if (typeof v === 'string' && v.trim()) out.push(v.slice(0, 2000))
  }
  if (Array.isArray(args.argv)) {
    const joined = args.argv.filter((v) => typeof v === 'string').join(' ')
    if (joined.trim()) out.push(joined.slice(0, 2000))
  }
  return out.slice(0, 4)
}

export const name = 'dsh-tacit-knowledge'
export const inject = ['tools', 'systemPrompt']

export function apply(ctx) {
  const store = new TacitKnowledgeStore()

  // 1. Register the 4 Tacit Knowledge Tools
  registerTacitTools(ctx, store)

  // 2. Register Tier 1 Always-On Tacit Constitution in System Prompt (order: 155, right after Mnemon 148-150)
  ctx.systemPrompt.section({
    name: 'tacit:constitution',
    order: 155,
    text: (assembleCtx) => {
      const workspaceDir = assembleCtx?.agent?.session?.header?.cwd || null
      return formatAlwaysOnConstitution(store, workspaceDir)
    },
  })

  // 3. Register Bundled Skill (`tacit-elicitation`) when skills service is present
  ctx.inject(['skills'], (skillCtx) => {
    if (dshSkillFs?.FileSystemSkillProvider) {
      skillCtx.skills.registerProvider(
        (control) =>
          new dshSkillFs.FileSystemSkillProvider(skillCtx, control, {
            providerName: 'tacit-knowledge',
            includeDefaultRoots: false,
            bundledSkillDir,
            watch: true,
          })
      )
    }
  })

  // 4. Register `/tacit-interview` Slash Command when commands service is present
  ctx.inject(['commands'], (commandCtx) => {
    commandCtx.commands.register({
      name: 'tacit-interview',
      description:
        'Start a contrastive tacit knowledge elicitation interview (`contrast`, `boundary <policy-id>`, or `status`).',
      input: {
        hint: '[contrast | boundary <policy-id> | status]',
        attachments: true,
      },
      handler: ({ agent, rawInput }) => {
        const sub = String(rawInput || '').trim() || 'contrast'
        const promptText = [
          `[TACIT KNOWLEDGE INTERVIEW REQUEST: "${sub}"]`,
          'Load the `tacit-elicitation` skill if needed and conduct a focused contrastive tacit knowledge interview with the user:',
          '- If mode is `contrast` (or general): ask the user for two similar cases/patches/traces where their engineering judgment differed (or present a concrete contrast from the current workspace/repository), probe why one is acceptable and the other is unacceptable, test the boundary with a counterexample, and stage the resulting `DecisionPolicy` via `tacit_propose_candidate`.',
          '- If mode starts with `boundary`: retrieve the named policy via `tacit_retrieve`, probe its `ambiguity.intentionally_undefined` and `exceptions` with a borderline case, and update/propose refinements.',
          '- If mode is `status`: call `tacit_manage` with `action: "status"` and summarize the repository and pending Inbox candidates.',
        ].join('\n')

        agent.steer(makeUserMessage(promptText))
        return {
          kind: 'success',
          text: `Started tacit knowledge elicitation (${sub}).`,
        }
      },
    })
  })

  // 5. Register Tacit Interviewer Agent Preset when agentPresets service is present
  ctx.inject(['agentPresets'], (presetCtx) => {
    presetCtx.effect(async () => {
      try {
        await presetCtx.agentPresets.register({
          id: 'tacit-interviewer',
          name: 'Tacit Interviewer',
          description:
            'Dedicated contrastive interviewer for extracting Decision Policies (Layers 1–5) into the Tacit Knowledge Repository.',
          order: 25,
          plugins: [
            {
              id: 'persona',
              name: '@deepseek-ai/dsh-persona',
              config: {
                prefix: [
                  'You are the Tacit Knowledge Interviewer. Your mission is to extract the user\'s unwritten engineering intuition, heuristics, taboos, and social conventions.',
                  'Use contrastive elicitation: compare concrete Case A vs Case B, ask what subtle signal or risk separates them, probe exceptions and intentional ambiguity (Layer 5), and stage structured YAML candidates via `tacit_propose_candidate`.',
                ].join('\n\n'),
              },
            },
          ],
        })
      } catch {
        // ignore if already registered via patch
      }
    }, 'dsh-tacit-knowledge:preset')
  })

  // 6. Attach Per-Agent Runtime Hooks (Tier 2 Contextual Retriever, Pre-Execute Policy Gate, and Turn-Stopping Learner)
  const attachAgentHooks = (agent) => {
    // Per-turn learner state, keyed by turn number, insertion-ordered.
    const lastUserTextByTurn = new Map()
    // Turns in which the agent already called `tacit_propose_candidate`
    // explicitly: the safety net must stay silent there (design Q14 §5.4).
    const turnsWithExplicitProposal = new Set()
    // P1.2 — per-turn tool-name set: tools already executed this turn feed
    // later steps' retrieval as structured signals (triggers.tools).
    const toolsByTurn = new Map()
    // Per-turn set of file-path arguments seen in tool calls this turn; feeds
    // triggers.path_globs so a tools match can be AND-gated on the actual
    // edit target ("real C/C++ edits only").
    const pathsByTurn = new Map()
    // Per-turn set of command strings seen in tool calls this turn; feeds
    // triggers.command_regex so activation keys on what actually ran.
    const commandsByTurn = new Map()
    let currentTurn = null
    const MAX_TRACKED_TURNS = 60

    const pruneTurnState = () => {
      while (lastUserTextByTurn.size > MAX_TRACKED_TURNS) {
        lastUserTextByTurn.delete(lastUserTextByTurn.keys().next().value)
      }
      while (turnsWithExplicitProposal.size > MAX_TRACKED_TURNS) {
        turnsWithExplicitProposal.delete(turnsWithExplicitProposal.values().next().value)
      }
      while (toolsByTurn.size > MAX_TRACKED_TURNS) {
        toolsByTurn.delete(toolsByTurn.keys().next().value)
      }
    while (pathsByTurn.size > MAX_TRACKED_TURNS) {
      pathsByTurn.delete(pathsByTurn.keys().next().value)
    }
    while (commandsByTurn.size > MAX_TRACKED_TURNS) {
      commandsByTurn.delete(commandsByTurn.keys().next().value)
    }
  }

    const releaseTurnState = (turn) => {
      lastUserTextByTurn.delete(turn)
      turnsWithExplicitProposal.delete(turn)
    toolsByTurn.delete(turn)
    pathsByTurn.delete(turn)
    commandsByTurn.delete(turn)
  }

    // 6a. Tier 2 Contextual Injection on `agent/pre-step`
    agent.ctx.on(
      'agent/pre-step',
      async (payload, next) => {
        const decision = await next()
        if (!decision || decision.kind === 'reject' || payload.signal?.aborted) {
          return decision
        }

        const sessionId = agent?.session?.id || 'global'
        const workspaceDir = agent?.session?.header?.cwd || null
        const incomingText = extractTextFromMessages(payload.messages || [])
        currentTurn = payload.turn ?? currentTurn

        // The learner only ever sees human-authored text: machine injections
        // (mnemon snapshots, runtime context, skill catalogs, this plugin's
        // own packets) must not be re-learned as user corrections.
        const humanText = extractHumanTextFromMessages(payload.messages || [])
        if (humanText && humanText.trim()) {
          lastUserTextByTurn.set(payload.turn, humanText)
        } else {
          lastUserTextByTurn.delete(payload.turn)
        }
        pruneTurnState()

        // P1.2 — structured signals: @-mentioned paths and invoked skills from
        // the batch, plus tools (and their path arguments) already executed
        // this turn. A step whose batch carries no text at all (pure
        // tool-result batches) still runs retrieval when structured signals
        // exist, so a path-scoped policy fires after a real
        // C/C++ edit starts — never from the word "write" in a prompt (tool
        // triggers are structured-signal-only in retriever.js, AND-gated on
        // path_globs).
        const turnTools = toolsByTurn.get(payload.turn) || new Set()
        const turnPaths = pathsByTurn.get(payload.turn) || new Set()
        const turnCommands = commandsByTurn.get(payload.turn) || new Set()
        const hasStructuredSignals =
          turnTools.size > 0 || turnPaths.size > 0 || turnCommands.size > 0
        if ((!incomingText || incomingText.trim().length === 0) && !hasStructuredSignals) {
          return decision
        }

        const retrieved = retrieveContextualKnowledge(
          store,
          {
            workspace: workspaceDir,
            prompt: incomingText,
            paths: [...extractPathMentions(payload.messages || []), ...Array.from(turnPaths)],
            skills: extractSkillNames(payload.messages || []),
            tools: Array.from(turnTools),
            commands: Array.from(turnCommands),
          },
          {
            workspaceDir,
            sessionId,
            dedupe: true,
          }
        )

        if (retrieved.items.length === 0 || !retrieved.packetText) {
          return decision
        }

        store.recordTurnActivity(sessionId, {
          type: 'pre_step_injection',
          turn: payload.turn,
          step: payload.step,
          matchedIds: retrieved.items.map((i) => i.id),
          matchReasons: retrieved.items.map((i) => ({
            id: i.id,
            kind: i.kind,
            strength: i.strength,
            reasons: i._matchReasons,
          })),
          usedTokens: retrieved.usedTokens,
        })

        const packetMsg = makeUserMessage(retrieved.packetText)
        return {
          ...decision,
          messages: [...(decision.messages || []), packetMsg],
        }
      },
      { prepend: true }
    )

    // 6b. Hard Policy Gate on `tools/pre-execute`
    agent.ctx.on('tools/pre-execute', async (exec, next) => {
      const toolName = exec?.name || exec?.toolName || ''
      // Track explicit elicitation so the turn-stopping safety net can stay
      // silent for the same turn (fallback-only semantics, design Q14 §5.4).
      if (toolName === 'tacit_propose_candidate' && currentTurn != null) {
        turnsWithExplicitProposal.add(currentTurn)
      }
      // P1.2 — record executed tools (and their file-path arguments) as
      // structured retrieval signals for the remaining steps of this turn.
      if (currentTurn != null) {
        if (toolName) {
          const set = toolsByTurn.get(currentTurn) || new Set()
          set.add(toolName)
          toolsByTurn.set(currentTurn, set)
        }
        for (const p of extractToolArgPaths(exec)) {
          const pset = pathsByTurn.get(currentTurn) || new Set()
          pset.add(p)
          pathsByTurn.set(currentTurn, pset)
        }
        for (const c of extractToolCommandText(exec)) {
          const cset = commandsByTurn.get(currentTurn) || new Set()
          cset.add(c)
          commandsByTurn.set(currentTurn, cset)
        }
      }
      const gateDecision = checkToolPreExecuteGate(store, exec, {
        sessionId: agent?.session?.id || 'global',
        workspaceDir: agent?.session?.header?.cwd || null,
      })
      if (gateDecision.kind !== 'allow') {
        return gateDecision
      }
      return next()
    })

    // 6c. Turn-Stopping Safety-Net Learner on `agent/turn-stopping`
    agent.ctx.on('agent/turn-stopping', async (payload) => {
      const config = store.loadConfig(agent?.session?.header?.cwd || null)
      if (!config.learner?.auto_extract_on_turn_stop) return
      // Fallback only: if the agent already captured knowledge explicitly this
      // turn, do not also auto-stage the same turn's text (design Q14 §5.4).
      if (turnsWithExplicitProposal.has(payload.turn)) {
        releaseTurnState(payload.turn)
        return
      }
      const userText = lastUserTextByTurn.get(payload.turn)
      releaseTurnState(payload.turn)
      if (!userText) return
      try {
        autoStageCandidateFromTurn(store, {
          sessionId: agent?.session?.id || 'global',
          turn: payload.turn,
          userText,
          workspaceDir: agent?.session?.header?.cwd || null,
        })
      } catch (err) {
        // Store validation (content_secret / content_too_large) or write
        // failures must never break the host session's turn lifecycle.
        store.recordTurnActivity(agent?.session?.id || 'global', {
          type: 'learner_error',
          stage: 'auto_stage',
          error: String(err?.message || err).slice(0, 200),
        })
      }
    })
  }

  ctx.on('agent/created', ({ agent }) => {
    if (agent?.ctx) {
      attachAgentHooks(agent)
    }
  })

  // Also register root-level `tools/pre-execute` fallback in case tool dispatch happens on root ctx
  ctx.on('tools/pre-execute', async (exec, next) => {
    const gateDecision = checkToolPreExecuteGate(store, exec, {
      sessionId: exec?.agent?.session?.id || exec?.sessionId || 'global',
      workspaceDir: exec?.agent?.session?.header?.cwd || exec?.workspaceDir || null,
    })
    if (gateDecision.kind !== 'allow') {
      return gateDecision
    }
    return next()
  })

  // 7. Register Web HTTP API endpoints for the Tacit Knowledge Studio & Header Pill
  registerTacitHttpApi(ctx, store)
}

export default { name, inject, apply }
