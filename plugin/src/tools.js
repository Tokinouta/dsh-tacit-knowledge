import { retrieveContextualKnowledge } from './retriever.js'
import { evaluateTacitDecision } from './evaluator.js'
import { runRegressionSuite } from './learner.js'
import { runDream } from './dream.js'

const TEXT_SUMMARY_OUTPUT = {
  schema: {
    type: 'object',
    properties: {
      summary: { type: 'string' },
    },
    required: ['summary'],
    additionalProperties: true,
  },
  render(_args, value) {
    return [{ type: 'text', text: value.summary }]
  },
}

export function registerTacitTools(ctx, store) {
  // 1. tacit_retrieve
  ctx.tools.register({
    name: 'tacit_retrieve',
    description:
      'Search and retrieve the operator\'s explicit Tacit Knowledge (DecisionPolicies across Layers 1–5). Call this when entering an unfamiliar domain, checking pre-action guardrails, or verifying operator conventions.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query (keywords, error strings, subsystem, or decision question).',
        },
        domain: {
          type: 'string',
          description: 'Optional domain filter (e.g., "android-native", "release-builds", "code-review").',
        },
        tools: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional tool names about to be invoked.',
        },
        paths: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional file paths being inspected or edited.',
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
    output: TEXT_SUMMARY_OUTPUT,
    async execute(args, exec) {
      const workspaceDir = exec?.agent?.session?.header?.cwd || null
      const sessionId = exec?.agent?.session?.id || 'global'
      const result = retrieveContextualKnowledge(
        store,
        {
          workspace: workspaceDir,
          query: args.query,
          domain: args.domain,
          kind: 'decision_policy',
          tools: args.tools || [],
          paths: args.paths || [],
        },
        {
          workspaceDir,
          sessionId,
          maxItems: 6,
          maxTokens: 2400,
          dedupe: false,
        }
      )

      store.recordTurnActivity(sessionId, {
        type: 'tool_retrieve',
        query: args.query,
        matchedIds: result.items.map((i) => i.id),
        usedTokens: result.usedTokens,
      })

      const summary =
        result.items.length > 0
          ? result.packetText
          : `No matching tacit knowledge entries found for query: "${args.query}".`

      return {
        summary,
        data: {
          matched_count: result.items.length,
          matched_ids: result.items.map((i) => i.id),
          used_tokens: result.usedTokens,
        },
      }
    },
  })

  // 2. tacit_evaluate
  ctx.tools.register({
    name: 'tacit_evaluate',
    description:
      'Evaluate a proposed engineering decision or high-risk tool call against the operator\'s Tacit Knowledge policies using the 4-rule conflict resolution hierarchy (Strength -> Scope Specificity -> Value Priority -> Escalation). Required before executing gated tools in `require_evaluation` mode.',
    parameters: {
      type: 'object',
      properties: {
        proposed_action: {
          type: 'string',
          description: 'Clear description of the action, patch strategy, or tool operation you plan to take.',
        },
        target_tool: {
          type: 'string',
          description: 'Optional name of the tool you intend to call next (e.g., "deploy_service", "submit_build_task").',
        },
        target_args: {
          type: 'string',
          description: 'Optional serialized summary of arguments for the target tool (including verified product codes, branch, etc.).',
        },
        context_signals: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional keywords, device codes, or signals verified so far.',
        },
      },
      required: ['proposed_action'],
      additionalProperties: false,
    },
    output: TEXT_SUMMARY_OUTPUT,
    async execute(args, exec) {
      const workspaceDir = exec?.agent?.session?.header?.cwd || null
      const sessionId = exec?.agent?.session?.id || 'global'
      const evalResult = evaluateTacitDecision(
        store,
        {
          workspace: workspaceDir,
          proposed_action: args.proposed_action,
          target_tool: args.target_tool,
          target_args: args.target_args,
          context_signals: args.context_signals || [],
        },
        {
          workspaceDir,
          sessionId,
        }
      )

      const summaryLines = [
        `### Tacit Policy Evaluation Verdict: \`${evalResult.verdict.toUpperCase()}\``,
        `- **Winning Policy**: ${evalResult.winning_policy_id ? `\`${evalResult.winning_policy_id}\` (${evalResult.winning_policy_title})` : 'None'}`,
        `- **Explanation**: ${evalResult.explanation}`,
      ]

      if (evalResult.required_adjustments.length > 0) {
        summaryLines.push(
          `- **Required Action / Adjustments**:\n${evalResult.required_adjustments.map((a) => `  - ${a}`).join('\n')}`
        )
      }

      if (evalResult.resolution_trace.length > 0) {
        summaryLines.push(
          `- **Conflict Resolution Trace**:\n${evalResult.resolution_trace
            .map(
              (r) =>
                `  ${r.rank}. \`${r.id}\` [${r.kind}, strength=${r.strength}, scope=${r.scope}, value_rank=${r.value_priority_rank}]`
            )
            .join('\n')}`
        )
      }

      return {
        summary: summaryLines.join('\n'),
        data: evalResult,
      }
    },
  })

  // 3. tacit_propose_candidate
  ctx.tools.register({
    name: 'tacit_propose_candidate',
    description:
      'Non-blockingly propose and stage a new Tacit Knowledge candidate (`DecisionPolicy`) into the Tacit Studio Candidate Inbox when the user corrects a judgment, reveals a taboo, or shares a pre-action heuristic during conversation.',
    parameters: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
          description: 'Concise title of the tacit decision policy.',
        },
        proposed_kind: {
          type: 'string',
          enum: ['decision_policy'],
          description: 'Archetype kind (`decision_policy`).',
        },
        domain: {
          type: 'string',
          description: 'Subsystem or workflow domain (e.g., "android-native", "service-stall-triage").',
        },
        layer: {
          type: 'integer',
          description: '5-Layer Knowledge Model layer: 1=Values, 2=Heuristics, 3=Taboos, 4=Contextual, 5=Unresolved Ambiguity.',
        },
        category: {
          type: 'string',
          enum: ['intuition', 'heuristic', 'taboo', 'social_convention', 'operational_ambiguity', 'value'],
          description: 'Tacit knowledge category.',
        },
        strength: {
          type: 'string',
          enum: ['mandatory', 'strong', 'default', 'advisory'],
          description: 'Rule enforcement strength.',
        },
        summary: {
          type: 'string',
          description: 'Core behavioral action or diagnostic cue summary.',
        },
        prohibit: {
          type: 'array',
          items: { type: 'string' },
          description: 'Patterns or actions to prohibit (for decision_policy).',
        },
        prefer: {
          type: 'array',
          items: { type: 'string' },
          description: 'Preferred alternatives (for decision_policy).',
        },
        keywords: {
          type: 'array',
          items: { type: 'string' },
          description: 'Trigger keywords for contextual retrieval.',
        },
        user_quote: {
          type: 'string',
          description: 'Brief quote or paraphrase of the user correction/insight that prompted this candidate.',
        },
      },
      required: ['title', 'domain', 'summary'],
      additionalProperties: false,
    },
    output: TEXT_SUMMARY_OUTPUT,
    async execute(args, exec) {
      const workspaceDir = exec?.agent?.session?.header?.cwd || null
      const sessionId = exec?.agent?.session?.id || 'global'
      const candidate = store.proposeCandidate(
        {
          title: args.title,
          proposed_kind: 'decision_policy',
          domain: args.domain,
          layer: args.layer || (args.category === 'taboo' ? 3 : 2),
          category: args.category || 'heuristic',
          strength: args.strength || 'strong',
          summary: args.summary,
          prohibit: args.prohibit || [],
          prefer: args.prefer || [],
          triggers: {
            keywords: args.keywords || [],
          },
          evidence: {
            session_id: sessionId,
            user_quote: args.user_quote || '',
            context_summary: 'Proposed live via tacit_propose_candidate tool',
          },
        },
        { workspaceDir, sessionId }
      )

      store.recordTurnActivity(sessionId, {
        type: 'candidate_proposed',
        candidateId: candidate.id,
        title: candidate.title,
        proposedKind: candidate.proposed_kind,
      })

      const summary = [
        `Staged Tacit Candidate \`${candidate.id}\` (${candidate.proposed_kind}, strength=${candidate.strength}) in the Tacit Studio Inbox.`,
        `Footnote suggestion (if scope is ambiguous): "_(Staged tacit candidate \`${candidate.id}\` — should this apply globally or only to this subsystem?)_"`,
      ].join('\n')

      return {
        summary,
        data: {
          id: candidate.id,
          title: candidate.title,
          proposed_kind: candidate.proposed_kind,
          status: candidate.status,
        },
      }
    },
  })

  // 4. tacit_manage
  ctx.tools.register({
    name: 'tacit_manage',
    description:
      'Inspect, approve/reject candidates, graduate procedural candidates/policies to a Skill, create/update/delete Tacit Knowledge entries, promote items to regression test cases, or run the Two-Stage Preference Regression Suite.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'status',
            'approve_candidate',
            'reject_candidate',
            'graduate_to_skill',
            'save_item',
            'delete_item',
            'promote_to_regression',
            'run_regressions',
            'dream',
          ],
          description: 'Management operation to execute.',
        },
        id: {
          type: 'string',
          description: 'Target candidate ID, policy ID, or regression ID.',
        },
        folder: {
          type: 'string',
          enum: ['policies', 'candidates', 'regressions'],
          description: 'Target folder for delete_item.',
        },
        skill_name: {
          type: 'string',
          description: 'Target skill name for graduate_to_skill (e.g., "code-review").',
        },
        target_section: {
          type: 'string',
          description: 'Optional target section heading inside the skill for graduate_to_skill.',
        },
        item: {
          type: 'object',
          description: 'Item object payload for save_item.',
        },
        scope_level: {
          type: 'string',
          enum: ['global', 'workspace'],
          description: 'Target scope for save_item or approve_candidate.',
        },
        regression_mode: {
          type: 'string',
          enum: ['stage1', 'stage2'],
          description: 'Regression runner mode ("stage1" deterministic 0-token or "stage2" full rubric).',
        },
        dry_run: {
          type: 'boolean',
          description: 'dream only: compute the consolidation plan without applying it (default true).',
        },
        force: {
          type: 'boolean',
          description: 'dream only: bypass cadence gating and the scan throttle.',
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: TEXT_SUMMARY_OUTPUT,
    async execute(args, exec) {
      const workspaceDir = exec?.agent?.session?.header?.cwd || null

      if (args.action === 'status') {
        const k = store.loadKnowledge(workspaceDir)
        const summary = [
          `### Tacit Knowledge Repository Status`,
          `- **Global Root**: \`${k.globalRoot}\``,
          `- **Workspace Root**: \`${k.workspaceRoot || '(none)'}\``,
          `- **Active Decision Policies**: ${k.policies.length}`,
          `- **Pending Candidates in Inbox**: ${k.candidates.filter((c) => c.status === 'pending').length}`,
          `- **Preference Regression Cases**: ${k.regressions.length}`,
        ].join('\n')
        return {
          summary,
          data: {
            policies: k.policies.length,
            candidates: k.candidates.length,
            regressions: k.regressions.length,
          },
        }
      }

      if (args.action === 'approve_candidate') {
        if (!args.id) throw new Error('id is required for approve_candidate')
        const res = store.decideCandidate(args.id, 'approve', null, { workspaceDir })
        return {
          summary: `Approved candidate \`${args.id}\` -> promoted to active \`${res.item.kind}\` (\`${res.item.id}\`).`,
          data: res,
        }
      }

      if (args.action === 'reject_candidate') {
        if (!args.id) throw new Error('id is required for reject_candidate')
        const res = store.decideCandidate(args.id, 'reject', null, { workspaceDir })
        return {
          summary: `Rejected and removed candidate \`${args.id}\`.`,
          data: res,
        }
      }

      if (args.action === 'graduate_to_skill') {
        if (!args.id) throw new Error('id is required for graduate_to_skill')
        const res = store.graduateToSkill(args.id, {
          skillName: args.skill_name,
          targetSection: args.target_section,
          workspaceDir,
        })
        return {
          summary: [
            `Graduated \`${args.id}\` from \`${res.sourceFolder}\` to skill \`${res.skillName}\` (${res.writtenTo ? `appended to \`${res.writtenTo}\`` : `prepared snippet for \`${res.skillFile}\``}).`,
            '',
            '```markdown',
            res.snippet.trimEnd(),
            '```',
          ].join('\n'),
          data: res,
        }
      }

      if (args.action === 'save_item') {
        if (!args.item || typeof args.item !== 'object') throw new Error('item object is required for save_item')
        const folder = args.folder || 'policies'
        const saved = store.saveItem(folder, args.item, {
          scopeLevel: args.scope_level || args.item.scope?.level || 'global',
          workspaceDir,
        })
        return {
          summary: `Saved \`${saved.id}\` in \`${folder}\` (${saved._sourceScope}).`,
          data: { item: saved },
        }
      }

      if (args.action === 'delete_item') {
        if (!args.id || !args.folder) throw new Error('id and folder are required for delete_item')
        const ok = store.deleteItem(args.folder, args.id, { workspaceDir })
        return {
          summary: ok ? `Deleted \`${args.id}\` from \`${args.folder}\`.` : `Item \`${args.id}\` not found.`,
          data: { deleted: ok },
        }
      }

      if (args.action === 'promote_to_regression') {
        if (!args.id) throw new Error('id is required for promote_to_regression')
        const reg = store.promoteToRegressionCase(args.id, {}, { workspaceDir })
        return {
          summary: `Promoted \`${args.id}\` to Preference Regression Case \`${reg.id}\` (${reg.title}).`,
          data: reg,
        }
      }

      if (args.action === 'run_regressions') {
        const report = await runRegressionSuite(store, {
          workspaceDir,
          regressionId: args.id || null,
          mode: args.regression_mode || 'stage1',
        })
        const lines = [
          `### Preference Regression Suite (${report.mode.toUpperCase()}): ${report.passed}/${report.total} Passed`,
          ...report.results.map(
            (r) =>
              `- **${r.passed ? 'PASS' : 'FAIL'}** \`${r.id}\`: ${r.title} (retrieved=[${r.stage1.retrieved_ids.join(
                ', '
              )}], verdict=${r.stage1.actual_verdict}, winner=${r.stage1.actual_winner})`
          ),
        ]
        return {
          summary: lines.join('\n'),
          data: report,
        }
      }

      if (args.action === 'dream') {
        const dreamReport = await runDream(store, {
          workspaceDir,
          dryRun: args.dry_run !== false,
          force: args.force === true,
        })
        if (dreamReport.skipped) {
          const need = dreamReport.stats?.needHours
            ? ` (need ${dreamReport.stats.needHours}h / ${dreamReport.stats.needSessions} sessions; have ${Math.floor(
                dreamReport.stats.hoursSince
              )}h / ${dreamReport.stats.sessionsSeen} sessions)`
            : ''
          return {
            summary: `Dream skipped: ${dreamReport.skipped}${need}. Call again with force=true to bypass.`,
            data: dreamReport,
          }
        }
        const lines = [
          `### Dream Report (${dreamReport.dryRun ? 'DRY RUN — nothing applied' : 'APPLIED'}) — ${dreamReport.ranAt}`,
          `- Items: ${dreamReport.stats.items.policies} policies, ${dreamReport.stats.items.pending} pending candidates`,
          `- Activity since last dream: ${dreamReport.stats.activity.injectionEvents} injections, ${dreamReport.stats.activity.distinctMatchedItems} distinct items matched`,
          `- Drift (enabled, never injected, aged ≥ threshold): ${dreamReport.drift.length}${
            dreamReport.drift.length ? `\n${dreamReport.drift.map((d) => `  - ${d.kind} \`${d.id}\` (${d.ageDays}d)`).join('\n')}` : ''
          }`,
          `- Near-duplicate candidate merges: ${dreamReport.merges.length}${
            dreamReport.merges.length
              ? `\n${dreamReport.merges.map((m) => `  - keep \`${m.keep}\`, drop \`${m.drop}\` (${m.reason})`).join('\n')}`
              : ''
          }`,
          `- Stale pending candidates to prune: ${dreamReport.prunes.length}${
            dreamReport.prunes.length ? `\n${dreamReport.prunes.map((p) => `  - \`${p.id}\` (${p.ageDays}d) -> ${p.destination}`).join('\n')}` : ''
          }`,
          `- Gated-tool overlaps (review surface): ${dreamReport.gatedToolOverlaps.length}`,
        ]
        if (dreamReport.regression?.stage1) {
          const s1 = dreamReport.regression.stage1
          lines.push(
            `- Regression Stage 1: ${
              s1.error ? `error: ${s1.error}` : `${(s1.total || 0) - (s1.failed || []).length}/${s1.total} passed${s1.failed?.length ? `, failed: ${s1.failed.join(', ')}` : ''}`
            }`
          )
        }
        if (dreamReport.changes.length) {
          lines.push(`- Files touched: ${dreamReport.changes.join('; ')}`)
        }
        return {
          summary: lines.join('\n'),
          data: dreamReport,
        }
      }

      throw new Error(`Unsupported action: ${args.action}`)
    },
  })
}
