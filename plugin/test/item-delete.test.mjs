/**
 * Verification test suite for deleting knowledge entries.
 *
 * Covers the contract behind the Tacit Studio "Delete" action:
 * 1. Each item folder (policies / lenses / candidates / regressions) can lose one
 *    entry without disturbing its siblings.
 * 2. `.yml` files are deleted just like `.yaml` files.
 * 3. Deleting an id that is not present reports `false` and leaves the store intact.
 * 4. Folder and id inputs are validated before any filesystem work, so a request can
 *    never escape the item folder or corrupt unrelated files.
 * 5. The HTTP route maps store rejections to 400 and a real delete to 200.
 *
 * The fixtures are written by the test itself, so it runs the same with or without
 * a bundled seed directory.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { TacitKnowledgeStore, ITEM_FOLDERS, SAFE_ITEM_ID_PATTERN } from '../src/store.js'
import { registerTacitHttpApi } from '../src/http-api.js'

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tacit-item-delete-test-'))
const store = new TacitKnowledgeStore({ globalRoot: tmpRoot })

const TYPES = {
  policies: 'decision_policy',
  lenses: 'perceptual_lens',
  candidates: 'decision_policy',
  regressions: 'regression',
}

function itemFile(folder, id, ext = '.yaml') {
  return path.join(tmpRoot, folder, `${id}${ext}`)
}

function writeItem(folder, id, { ext = '.yaml', title = id } = {}) {
  fs.mkdirSync(path.join(tmpRoot, folder), { recursive: true })
  const body = `id: ${id}\ntitle: ${title}\ntype: ${TYPES[folder]}\n`
  fs.writeFileSync(itemFile(folder, id, ext), body, 'utf8')
  return itemFile(folder, id, ext)
}

try {
  // 1. Delete one entry from every folder; siblings must survive.
  for (const folder of ITEM_FOLDERS) {
    const keepId = `keep-${folder}-entry`
    const dropId = `drop-${folder}-entry`
    const keepFile = writeItem(folder, keepId)
    const dropFile = writeItem(folder, dropId)

    assert.ok(fs.existsSync(dropFile), `Expected fixture at ${dropFile}`)
    assert.equal(store.deleteItem(folder, dropId), true, `Expected delete of ${folder}/${dropId} to succeed`)
    assert.equal(fs.existsSync(dropFile), false, `Expected ${dropFile} to be unlinked`)
    assert.equal(fs.existsSync(keepFile), true, `Expected sibling ${keepFile} to survive`)
    console.log(`[1] Deleted ${folder}/${dropId}`)
  }

  // 2. `.yml` files are handled too.
  const ymlId = 'yml-extension-probe'
  const ymlFile = writeItem('policies', ymlId, { ext: '.yml' })
  assert.equal(store.deleteItem('policies', ymlId), true, 'Expected .yml deletion to succeed')
  assert.equal(fs.existsSync(ymlFile), false, 'Expected .yml file to be unlinked')
  console.log('[2] Deleted a .yml entry')

  // 3. Deleting a missing id is a no-op that reports false.
  assert.equal(
    store.deleteItem('policies', 'definitely-not-here'),
    false,
    'Expected a missing id to report false'
  )
  console.log('[3] Missing id reported false')

  // 4. Input validation happens before touching the filesystem.
  const configFile = path.join(tmpRoot, 'config.yaml')
  const configBefore = fs.existsSync(configFile) ? fs.readFileSync(configFile, 'utf8') : null

  const expectCode = (fn, code, label) => {
    assert.throws(fn, (err) => err && err.code === code, `Expected ${label} to throw ${code}`)
  }

  for (const folder of ['', 'policies/..', 'config.yaml', 'userdata']) {
    expectCode(() => store.deleteItem(folder, 'any-id'), 'invalid_folder', `folder "${folder}"`)
  }

  for (const id of ['../config', 'config.yaml', 'UPPER', '..', '', 'with space', 'dot.dot']) {
    expectCode(() => store.deleteItem('policies', id), 'invalid_id', `id "${id}"`)
  }

  if (configBefore !== null) {
    assert.equal(
      fs.readFileSync(configFile, 'utf8'),
      configBefore,
      'Expected config.yaml to be untouched by rejected deletes'
    )
  }
  assert.ok(fs.existsSync(path.join(tmpRoot, 'policies')), 'Expected the policies folder to survive')
  console.log('[4] Invalid folders and ids were rejected without touching the store')

  assert.deepEqual(ITEM_FOLDERS, ['policies', 'lenses', 'candidates', 'regressions'])
  assert.equal(SAFE_ITEM_ID_PATTERN.test('hang-detect-rule'), true)
  assert.equal(SAFE_ITEM_ID_PATTERN.test('../etc'), false)

  // 5. The HTTP route maps store rejections to 400 and a real delete to 200.
  const routes = new Map()
  const ctx = {
    inject(deps, cb) {
      cb({
        webServer: { register: (route) => (routes.set(route.path, route.handler), () => {}) },
        effect: (fn) => fn(),
      })
    },
  }
  registerTacitHttpApi(ctx, store)
  const deleteHandler = routes.get('/api/tacit/item/delete')
  assert.equal(typeof deleteHandler, 'function', 'Expected the delete route to be registered')

  const call = async (payload) => {
    const req = Readable.from([Buffer.from(JSON.stringify(payload))])
    req.method = 'POST'
    const captured = { status: 0, body: '' }
    const res = {
      writeHead(status) {
        captured.status = status
      },
      end(body) {
        captured.body = body
      },
    }
    await deleteHandler(req, res)
    return { status: captured.status, body: JSON.parse(captured.body) }
  }

  const victimId = 'route-victim-entry'
  const victimFile = writeItem('policies', victimId)
  const okResponse = await call({ folder: 'policies', id: victimId })
  assert.equal(okResponse.status, 200, 'Expected a successful delete to answer 200')
  assert.equal(okResponse.body.ok, true)
  assert.equal(okResponse.body.deleted, true)
  assert.equal(fs.existsSync(victimFile), false, 'Expected the route to unlink the file')

  const missingResponse = await call({ folder: 'policies', id: victimId })
  assert.equal(missingResponse.status, 200)
  assert.equal(missingResponse.body.deleted, false, 'Expected a repeat delete to report deleted:false')

  const badFolder = await call({ folder: '..', id: 'anything' })
  assert.equal(badFolder.status, 400, 'Expected an invalid folder to answer 400')
  assert.match(badFolder.body.error, /invalid_folder/)

  const badId = await call({ folder: 'policies', id: '../config' })
  assert.equal(badId.status, 400, 'Expected an unsafe id to answer 400')
  assert.match(badId.body.error, /invalid_id/)

  const missingField = await call({ id: 'anything' })
  assert.equal(missingField.status, 400, 'Expected a missing folder to answer 400')
  assert.match(missingField.body.error, /required/)
  console.log('[5] HTTP delete route answered 200 / 400 as expected')

  console.log('\nAll item-delete tests passed.')
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true })
}
