import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { TacitKnowledgeStore, resolveDshModule } from './src/store.js'
import { formatAlwaysOnConstitution, retrieveContextualKnowledge } from './src/retriever.js'
import { checkToolPreExecuteGate } from './src/evaluator.js'
import { autoStageCandidateFromTurn } from './src/learner.js'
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
        'Start a contrastive tacit knowledge elicitation interview (`contrast`, `lens <domain>`, `boundary <policy-id>`, or `status`).',
      input: {
        hint: '[contrast | lens <domain> | boundary <policy-id> | status]',
        attachments: true,
      },
      handler: ({ agent, rawInput }) => {
        const sub = String(rawInput || '').trim() || 'contrast'
        const promptText = [
          `[TACIT KNOWLEDGE INTERVIEW REQUEST: "${sub}"]`,
          'Load the `tacit-elicitation` skill if needed and conduct a focused contrastive tacit knowledge interview with the user:',
          '- If mode is `contrast` (or general): ask the user for two similar cases/patches/traces where their engineering judgment differed (or present a concrete contrast from the current workspace/repository), probe why one is acceptable and the other is unacceptable, test the boundary with a counterexample, and stage the resulting `DecisionPolicy` via `tacit_propose_candidate`.',
          '- If mode starts with `lens`: elicit a Level 3 `PerceptualLens` (`attention_cues`, `implausible_stories`, `hypothesis_sequence`) for that diagnostic domain and stage it via `tacit_propose_candidate`.',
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
            'Dedicated contrastive interviewer for extracting Level 2 Decision Policies (Layers 1–5) and Level 3 Perceptual Lenses into the Tacit Knowledge Repository.',
          order: 25,
          plugins: [
            {
              id: 'persona',
              name: '@deepseek-ai/dsh-persona',
              config: {
                prefix: [
                  'You are the Tacit Knowledge Interviewer. Your mission is to extract the user\'s unwritten engineering intuition, heuristics, taboos, social conventions, and diagnostic perceptual lenses.',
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
    const lastUserTextByTurn = new Map()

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
        if (incomingText) {
          lastUserTextByTurn.set(payload.turn, incomingText)
        }

        if (!incomingText || incomingText.trim().length === 0) {
          return decision
        }

        const retrieved = retrieveContextualKnowledge(
          store,
          {
            workspace: workspaceDir,
            prompt: incomingText,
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
      const userText = lastUserTextByTurn.get(payload.turn)
      if (!userText) return
      autoStageCandidateFromTurn(store, {
        sessionId: agent?.session?.id || 'global',
        turn: payload.turn,
        userText,
        workspaceDir: agent?.session?.header?.cwd || null,
      })
    })
  }

  ctx.on('agent/created', ({ agent }) => {
    if (agent?.ctx) {
      attachAgentHooks(agent)
    }
  })

  // Also register root-level `tools/pre-execute` fallback in case tool dispatch happens on root ctx
  ctx.on('tools/pre-execute', async (exec, next) => {
    const gateDecision = checkToolPreExecuteGate(store, exec)
    if (gateDecision.kind !== 'allow') {
      return gateDecision
    }
    return next()
  })

  // 7. Register Web HTTP API endpoints for the Tacit Knowledge Studio & Header Pill
  registerTacitHttpApi(ctx, store)
}

export default { name, inject, apply }
