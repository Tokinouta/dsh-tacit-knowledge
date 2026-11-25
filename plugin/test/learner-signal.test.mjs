/**
 * Synthetic repro for the turn-stopping auto-candidate noise bug.
 *
 * Pure-function tests (no store, no seeds): the detector must fire only on
 * clause-initial/agent-directed corrections in HUMAN text, never on
 * machine-injected messages or ordinary task language.
 *
 * Run: node test/learner-signal.test.mjs
 */
import assert from 'node:assert/strict'
import { detectTacitSignalInText, extractHumanTextFromMessages } from '../src/learner.js'
import { extractPathMentions, extractSkillNames } from '../src/retriever.js'

// --- positives: genuine corrections must still trigger ---
const pos = detectTacitSignalInText(
  "Wait, don't do that! Never call the probe helper on an already-exited thread."
)
assert.ok(pos.detected, 'imperative correction detected')
assert.ok(pos.labels.some((l) => l.startsWith('explicit_taboo')), 'taboo label present')

const posZh = detectTacitSignalInText('不要直接用这个接口去探测已经退出的线程')
assert.ok(posZh.detected, 'zh clause-initial taboo detected')

const posYou = detectTacitSignalInText(
  'For this operation, you should never trust the label without comparing codes first.'
)
assert.ok(posYou?.detected, 'second-person prohibition detected')

// --- negatives: machine text + ordinary language must not trigger ---
const negatives = [
  ['world statement, not directive', 'It never triggered after the last upgrade, so I think the fix worked.'],
  ['first-person hesitation', "I still don't quite understand the semantics, please use analogies."],
  ['ordinary preference', 'I would prefer deleting it over keeping the script around.'],
  ['ordinary instruction', 'Modify the listening to be event triggered instead of polling.'],
  ['self-trigger packet', '<tacit-context-packet>\n\nNEVER push to main. PREFER the scrub workflow.'],
  ['system reminder', '<system-reminder>\nDo not request sandbox escalation in this session.'],
  ['memory snapshot', 'MNEMON RUNTIME MEMORY SNAPSHOT\n不要 git clone 内网仓库。'],
  ['skill content', '<skill_content name="writing-skills">\n禁止直接修改生成的文件。'],
  ['short text', "don't touch it"],
  ['slash command', '/tacit-interview contrast two patch strategies'],
]
for (const [name, text] of negatives) {
  assert.equal(detectTacitSignalInText(text), null, `no signal for: ${name}`)
}

// --- human-text extraction from a claimed pre-step batch ---
const batch = [
  { source: { kind: 'user', rpcId: 'rpc-42' }, content: [{ type: 'text', text: "Don't touch unrelated rows while migrating." }] },
  { source: { kind: 'dsh-mnemon' }, content: [{ type: 'text', text: '不要 git clone 内网仓库，切记。' }] },
  { source: { kind: 'runtime-context' }, content: [{ type: 'text', text: 'Approval prompts are disabled: do not request sandbox escalation.' }] },
  { source: { kind: 'user' }, content: [{ type: 'text', text: '<tacit-context-packet> NEVER auto-push main.</tacit-context-packet>' }] },
  { source: { kind: 'skill-invocation' }, content: [{ type: 'text', text: '禁止编造日志行。' }] },
]
const humanOnly = extractHumanTextFromMessages(batch)
assert.equal(humanOnly, "Don't touch unrelated rows while migrating.", 'only human rpc message survives')
assert.ok(detectTacitSignalInText(humanOnly)?.detected, 'genuine correction still detected after extraction')

console.log(`learner-signal: all assertions passed (${negatives.length} noise cases rejected)`)

// --- P1.2 signal extraction: @-mentioned paths ---
const mentionBatch = [
  {
    source: { kind: 'user', rpcId: 'rpc-7' },
    content: [{ type: 'text', text: 'Read @plugin/src/store.js and @docs/improvement-plan.md before editing @plugin/index.js' }],
  },
  { source: { kind: 'skill-invocation' }, content: [{ type: 'text', text: 'plain text without mentions' }] },
  { source: { kind: 'user', rpcId: 'rpc-8' }, content: [{ type: 'text', text: 'also look at @"dir with spaces/notes.txt"' }] },
]
const paths = extractPathMentions(mentionBatch)
assert.deepEqual(paths, ['plugin/src/store.js', 'docs/improvement-plan.md', 'plugin/index.js', 'dir with spaces/notes.txt'], 'path mentions harvested in order')

const nonPathBatch = [
  { source: { kind: 'user', rpcId: 'r' }, content: [{ type: 'text', text: 'email me at user@example.com and ping @john' }] },
]
assert.deepEqual(extractPathMentions(nonPathBatch), [], 'emails and bare usernames are not path mentions')

// --- P1.2 signal extraction: invoked skill names ---
const skillBatch = [
  { source: { kind: 'skill-invocation' }, content: [{ type: 'text', text: '<skill_content name="writing-plans">\nbody…' }] },
  { source: { kind: 'skill-catalog' }, content: [{ type: 'text', text: '<skill_content name="writing-plans"> dup' }] },
  { source: { kind: 'user', rpcId: 'r2' }, content: [{ type: 'text', text: 'no markers here' }] },
]
assert.deepEqual(extractSkillNames(skillBatch), ['writing-plans'], 'skill names deduped from wrappers')

console.log('learner-signal: P1.2 extraction assertions passed')
