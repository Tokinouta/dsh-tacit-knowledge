/**
 * Contract test: every user message produced by `makeUserMessage` MUST be an
 * "identified message" (non-empty string `id`).
 *
 * Why: DSH stores spliced messages verbatim as `user/message` events and its
 * session loader fails closed on load (`assertMessageEventShape`: "session
 * event at seq N lacks an identified message" -> SessionPersistenceCorruptionError).
 * A message without an `id` corrupts the whole session log even though the
 * message content itself is fine.
 *
 * Run: node test/user-message-shape.test.mjs
 */
import assert from 'node:assert/strict'
import { makeUserMessage } from '../index.js'
import { resolveDshModule } from '../src/store.js'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function assertIdentifiedUserMessage(msg, label) {
  assert.equal(typeof msg, 'object', `${label}: message must be an object`)
  assert.equal(msg.role, 'user', `${label}: role must be "user"`)
  assert.equal(typeof msg.id, 'string', `${label}: id must be a string`)
  assert.notEqual(msg.id, '', `${label}: id must be non-empty`)
  assert.ok(Array.isArray(msg.content), `${label}: content must be an array`)
  assert.equal(msg.content[0]?.text, '<tacit-context-packet>probe', `${label}: content preserved`)
  assert.equal(msg.source?.kind, 'user', `${label}: source preserved`)
}

// The authoritative contract: the harness's own message validator.
const dshSession = resolveDshModule('@deepseek-ai/dsh-session')
function assertPassesHarnessValidation(msg, label) {
  if (typeof dshSession?.adoptSessionEvent !== 'function') return // module unavailable: shape checks above stand
  assert.doesNotThrow(
    // surfaceOp 'append' mirrors the envelope dsh's splice machinery writes for
    // injected messages; adoptSessionEvent validates the whole stored event.
    () =>
      dshSession.adoptSessionEvent({
        type: 'user/message',
        seq: 0,
        time: Date.now(),
        data: msg,
        surfaceOp: 'append',
      }),
    `${label}: must pass dsh adoptSessionEvent/assertMessageEventShape`
  )
}

const TEXT = '<tacit-context-packet>probe'

// 1. Fallback path (no factory available): must still carry an id.
const fallbackMsg = makeUserMessage(TEXT, { createUserMessage: null })
assertIdentifiedUserMessage(fallbackMsg, 'fallback')
assert.match(fallbackMsg.id, UUID_RE, 'fallback: id should be a UUID')
assertPassesHarnessValidation(fallbackMsg, 'fallback')
console.log('[1] fallback message is identified:', fallbackMsg.id)

// 2. Factory path whose output lacks an id: must be completed with one.
const stubNoId = ({ content, source }) => ({ role: 'user', content, source, timestamp: Date.now() })
const completedMsg = makeUserMessage(TEXT, { createUserMessage: stubNoId })
assertIdentifiedUserMessage(completedMsg, 'id-less factory')
assert.match(completedMsg.id, UUID_RE, 'id-less factory: id should be a UUID')
assertPassesHarnessValidation(completedMsg, 'id-less factory')
console.log('[2] id-less factory output completed:', completedMsg.id)

// 3. Factory path whose output already has an id: id must be preserved.
const stubWithId = ({ content, source }) => ({ role: 'user', content, source, id: 'kept-id-123' })
const keptMsg = makeUserMessage(TEXT, { createUserMessage: stubWithId })
assert.equal(keptMsg.id, 'kept-id-123', 'existing id must be preserved')
assertPassesHarnessValidation(keptMsg, 'identified factory')
console.log('[3] existing id preserved:', keptMsg.id)

// 4. Real dsh-llm factory, when resolvable: end-to-end shape.
const dshLlm = resolveDshModule('@deepseek-ai/dsh-llm')
if (typeof dshLlm?.createUserMessage === 'function') {
  const realMsg = makeUserMessage(TEXT)
  assertIdentifiedUserMessage(realMsg, 'real factory')
  assertPassesHarnessValidation(realMsg, 'real factory')
  console.log('[4] real dsh-llm factory message validated:', realMsg.id)
} else {
  console.log('[4] dsh-llm not resolvable here; real-factory case skipped')
}

console.log('user-message-shape: all assertions passed')
