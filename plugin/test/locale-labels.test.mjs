/**
 * Regression test: sidebar/header label callbacks must survive the real
 * dsh-client-locale service API and never throw.
 *
 * Background (2026-11-23): client.js defined
 *   const t = (key) => locale.t(`@local/dsh-tacit-knowledge:${key}`)
 * but `@deepseek-ai/dsh-client-locale@0.2.2-rc.5` exposes no `t` method
 * (API: register / subscribe / getSnapshot / bind). The required
 * `@deepseek-ai/dsh-client-ui-sidebar` entry resolves every `sidebar.panellist`
 * label during activation (syncPanels), so one throwing label callback killed
 * the whole web boot: "web boot: 1 required entry did not activate
 *  @deepseek-ai/dsh-client-ui-sidebar (required): failed: TypeError: locale.t
 *  is not a function".
 *
 * Run: node test/locale-labels.test.mjs
 */
import assert from 'node:assert/strict'

// ---------------------------------------------------------------------------
// Capture the window.__ModuleLoader__ registration, then import the bundle.
// ---------------------------------------------------------------------------
let registration = null
globalThis.window = {
  __ModuleLoader__: {
    load(mod) {
      registration = mod
    },
  },
}
// apply() mounts the scoped `--tacit-*` theme tokens by appending a <style> tag,
// so the bare Node environment needs just those DOM bits.
globalThis.document = {
  head: { appendChild() {} },
  createElement: () => ({ dataset: {}, textContent: '', remove() {} }),
}
await import('../client.js')
assert.ok(registration, 'client.js should register a module')
assert.equal(registration.id, '@local/dsh-tacit-knowledge')

// Minimal React stand-in: only what the factory touches at module scope.
const ReactStub = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
  useEffect: () => {},
  useCallback: (fn) => fn,
  useMemo: (fn) => fn(),
  Fragment: 'fragment',
}

const mod = registration.factory((name) => {
  if (name === 'react') return ReactStub
  throw new Error(`unexpected require: ${name}`)
})
assert.equal(typeof mod.apply, 'function', 'module should export apply()')

// ---------------------------------------------------------------------------
// A faithful mock of the dsh-client-locale@0.2.2-rc.5 LocaleRuntime surface.
// Deliberately has NO `t` method — that is the whole point of this test.
// ---------------------------------------------------------------------------
function makeLocaleService({ active = 'en' } = {}) {
  const dicts = new Map() // ns -> Map(localeKey -> entries)
  const snapshot = { active, locales: [], revision: 0 }
  return {
    // register(ns, { en: dict, zh: dict }) or register(ns, 'en', dict);
    // throws on duplicate locale; returns a disposer.
    register(ns, localeOrDicts, maybeDict) {
      const pairs =
        typeof localeOrDicts === 'string'
          ? [[localeOrDicts, maybeDict]]
          : Object.entries(localeOrDicts)
      let byLocale = dicts.get(ns)
      if (!byLocale) {
        byLocale = new Map()
        dicts.set(ns, byLocale)
      }
      for (const [locale] of pairs) {
        const key = locale.toLowerCase()
        if (byLocale.has(key)) {
          throw new Error(`locale namespace "${ns}" already has locale "${locale}"`)
        }
      }
      for (const [locale, entries] of pairs) byLocale.set(locale.toLowerCase(), entries)
      return () => {
        for (const [locale] of pairs) byLocale.delete(locale.toLowerCase())
      }
    },
    subscribe(fn) {
      return () => {}
    },
    getSnapshot() {
      return snapshot
    },
    // bind(ns) -> (key, params) => string; unknown keys fall back to the key.
    bind(ns) {
      return (key, params) => {
        const byLocale = dicts.get(ns)
        const entries = byLocale?.get(snapshot.active.toLowerCase())
        const template = entries?.[key] ?? key
        if (!params) return template
        return template.replace(/\{(\w+)\}/g, (m, name) =>
          name in params ? String(params[name]) : m
        )
      }
    },
    // NOTE: no `t` property on purpose.
  }
}

function makeCtx(locale) {
  const registered = []
  const slotCtx = { locale, layout: {}, slots: null }
  const slots = {
    injectedNames: [],
    inject(name, factory) {
      this.injectedNames.push(name)
      factory() // real slot system invokes the factory to create registrations
      return () => {}
    },
    register(options, component) {
      registered.push({ options, component })
      return () => {}
    },
  }
  slotCtx.slots = slots
  const ctx = {
    effects: [],
    effect(fn, label) {
      const dispose = fn()
      if (typeof dispose === 'function') this.effects.push(dispose)
      return dispose
    },
    inject(deps, cb) {
      return cb(slotCtx)
    },
  }
  return { ctx, registered, slots }
}

function findLabel(registered, id) {
  const hit = registered.find((r) => r.options.id === id)
  assert.ok(hit, `expected a registration with id ${id}`)
  assert.equal(typeof hit.options.label, 'function', `${id} label should be a function`)
  return hit.options.label
}

// ---------------------------------------------------------------------------
// 1. With the real API shape, labels translate through locale.bind(NS).
// ---------------------------------------------------------------------------
{
  const locale = makeLocaleService({ active: 'en' })
  const { ctx, registered } = makeCtx(locale)
  mod.apply(ctx)

  const panelLabel = findLabel(registered, 'tacit-studio')
  const headerLabel = findLabel(registered, 'tacit-header-pill')

  assert.equal(panelLabel(), 'Tacit Studio', 'panel label should translate via the locale service')
  assert.equal(headerLabel(), 'Tacit Knowledge', 'header label should translate via the locale service')
  console.log('[1] labels translate via locale.register/bind: ok')
}

// ---------------------------------------------------------------------------
// 2. With a zh locale, labels follow the active language.
// ---------------------------------------------------------------------------
{
  const locale = makeLocaleService({ active: 'zh' })
  const { ctx, registered } = makeCtx(locale)
  mod.apply(ctx)
  const panelLabel = findLabel(registered, 'tacit-studio')
  assert.equal(panelLabel(), '隐性知识', 'panel label should follow zh')
  console.log('[2] labels follow active language: ok')
}

// ---------------------------------------------------------------------------
// 3. Degraded locale service (no bind/register at all): labels must still
//    resolve from the built-in tables and must never throw. A throwing label
//    callback is what killed the required sidebar entry at web boot.
// ---------------------------------------------------------------------------
{
  const { ctx, registered } = makeCtx({})
  mod.apply(ctx)
  const panelLabel = findLabel(registered, 'tacit-studio')
  const headerLabel = findLabel(registered, 'tacit-header-pill')
  assert.doesNotThrow(() => panelLabel(), 'panel label must never throw')
  assert.doesNotThrow(() => headerLabel(), 'header label must never throw')
  assert.equal(panelLabel(), 'Tacit Studio', 'panel label falls back to built-in en table')
  assert.equal(headerLabel(), 'Tacit Knowledge', 'header label falls back to built-in en table')
  console.log('[3] degraded locale service never throws: ok')
}

console.log('locale-labels tests passed')
