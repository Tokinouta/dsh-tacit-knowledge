/**
 * @local/dsh-tacit-knowledge — Web Client Module
 *
 * Registers two surfaces:
 * 1. Left Rail Navigation (`sidebar.panellist` + `main:tacit-studio`):
 *    Full-width Tacit Knowledge Studio with 5 tabs:
 *      - Tab 1: Candidate Inbox (Approve / Edit / Reject live candidates)
 *      - Tab 2: 5-Layer Knowledge Explorer & Editor (DecisionPolicies L1-L5 + PerceptualLenses + 1-click Promote to Regression)
 *      - Tab 3: Active Turn Inspector & Policy Simulator (live turn injections, gate traces, and interactive simulator)
 *      - Tab 4: Preference Regression Suite Runner (Stage 1 instant 0-token & Stage 2 full rubric evaluation)
 *      - Tab 5: Guide & Tutorials (bundled README / user guide / hands-on tutorials, rendered in-panel)
 * 2. Chat Session Header Pill (`conversation.session.header.utilities`):
 *    Compact badge showing active policy/lens count & pending candidate inbox count, with 1-click jump to Tacit Studio.
 *
 * THEME: All surfaces, borders, text, and state colors follow the DSH theme via
 * `--dsw-alias-*` / `--dsw-static-*` CSS variables (they flip automatically when
 * the host toggles `body[data-ds-dark-theme]`). Tacit-specific accents (layer
 * colors, strength badges, lens teal) are defined as `--tacit-*` tokens in
 * `TACIT_THEME_CSS`, injected as a scoped `.tacit-scope` stylesheet with light
 * defaults and `body[data-ds-dark-theme] .tacit-scope` overrides — so no JS
 * re-render is needed on theme change.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-tacit-knowledge',
  factory: (require) => {
    const React = require('react')
    const { useState, useEffect, useCallback, useMemo } = React
    const h = React.createElement

    // 5-Layer accents + strength colors reference the scoped `--tacit-*` tokens
    // (see TACIT_THEME_CSS). `color-mix` tints re-resolve on theme flip.
    const LAYER_META = {
      1: { name: 'L1 · Values & Principles', color: 'var(--tacit-l1)', bg: 'color-mix(in srgb, var(--tacit-l1) 12%, transparent)' },
      2: { name: 'L2 · Heuristics & Judgment', color: 'var(--tacit-l2)', bg: 'color-mix(in srgb, var(--tacit-l2) 12%, transparent)' },
      3: { name: 'L3 · Boundaries & Taboos', color: 'var(--tacit-red)', bg: 'color-mix(in srgb, var(--tacit-red) 12%, transparent)' },
      4: { name: 'L4 · Contextual Conventions', color: 'var(--tacit-green)', bg: 'color-mix(in srgb, var(--tacit-green) 12%, transparent)' },
      5: { name: 'L5 · Intentional Ambiguity', color: 'var(--tacit-amber)', bg: 'color-mix(in srgb, var(--tacit-amber) 12%, transparent)' },
    }

    const STRENGTH_COLORS = {
      mandatory: { fg: 'var(--tacit-red)', bg: 'color-mix(in srgb, var(--tacit-red) 14%, transparent)', border: 'color-mix(in srgb, var(--tacit-red) 38%, transparent)' },
      strong: { fg: 'var(--tacit-accent)', bg: 'color-mix(in srgb, var(--tacit-accent) 14%, transparent)', border: 'color-mix(in srgb, var(--tacit-accent) 38%, transparent)' },
      default: { fg: 'var(--tacit-l2)', bg: 'color-mix(in srgb, var(--tacit-l2) 14%, transparent)', border: 'color-mix(in srgb, var(--tacit-l2) 38%, transparent)' },
      advisory: { fg: 'var(--dsw-alias-label-secondary)', bg: 'color-mix(in srgb, var(--dsw-alias-label-secondary) 14%, transparent)', border: 'color-mix(in srgb, var(--dsw-alias-label-secondary) 38%, transparent)' },
    }

    // Scoped theme tokens: light defaults, dark overrides under the host's
    // `body[data-ds-dark-theme]` attribute. Neutral/state tokens delegate to
    // `--dsw-alias-*` so they track the host theme exactly.
    const TACIT_THEME_CSS = `
.tacit-scope {
  --tacit-accent: #4f46e5;
  --tacit-accent-strong: #4338ca;
  --tacit-accent-solid: #4f46e5;
  --tacit-l1: #4f46e5;
  --tacit-l2: #0369a1;
  --tacit-l2-solid: #0369a1;
  --tacit-red: var(--dsw-alias-state-error-primary);
  --tacit-red-solid: #dc2626;
  --tacit-green: #047857;
  --tacit-green-solid: #059669;
  --tacit-amber: #b45309;
  --tacit-amber-solid: #d97706;
  --tacit-teal: #0f766e;
  --tacit-teal-solid: #0d9488;
}
body[data-ds-dark-theme] .tacit-scope {
  --tacit-accent: #818cf8;
  --tacit-accent-strong: #a5b4fc;
  --tacit-accent-solid: #6366f1;
  --tacit-l1: #818cf8;
  --tacit-l2: #7dd3fc;
  --tacit-l2-solid: #7dd3fc;
  --tacit-red: var(--dsw-alias-state-error-primary);
  --tacit-red-solid: #ef4444;
  --tacit-green: #34d399;
  --tacit-green-solid: #10b981;
  --tacit-amber: #fbbf24;
  --tacit-amber-solid: #f59e0b;
  --tacit-teal: #2dd4bf;
  --tacit-teal-solid: #14b8a6;
}
`

    async function apiFetch(path, options = {}) {
      const res = await fetch(path, {
        headers: { 'content-type': 'application/json', ...(options.headers || {}) },
        ...options,
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.error) {
        throw new Error(data.error || `HTTP ${res.status}`)
      }
      return data
    }

    function TacitPrismIcon({ size = 18 }) {
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.9,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
        h('polygon', { points: '12 2 21 7 21 17 12 22 3 17 3 7 12 2' }),
        h('polygon', { points: '12 6.5 17.5 12 12 17.5 6.5 12 12 6.5' }),
        h('circle', { cx: 12, cy: 12, r: 1.6, fill: 'currentColor' })
      )
    }

    function StrengthBadge({ strength }) {
      const st = STRENGTH_COLORS[strength] || STRENGTH_COLORS.default
      return h(
        'span',
        {
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            padding: '2px 7px',
            borderRadius: '999px',
            fontSize: '11px',
            fontWeight: 600,
            letterSpacing: '0.02em',
            textTransform: 'uppercase',
            color: st.fg,
            background: st.bg,
            border: `1px solid ${st.border}`,
          },
        },
        strength || 'default'
      )
    }

    function LayerBadge({ layer, kind }) {
      if (kind === 'perceptual_lens') {
        return h(
          'span',
          {
            style: {
              display: 'inline-flex',
              alignItems: 'center',
              padding: '2px 8px',
              borderRadius: '6px',
              fontSize: '11px',
              fontWeight: 600,
              color: 'var(--tacit-teal-solid)',
              background: 'color-mix(in srgb, var(--tacit-teal) 14%, transparent)',
              border: '1px solid color-mix(in srgb, var(--tacit-teal) 35%, transparent)',
            },
          },
          'Level 3 · Perceptual Lens'
        )
      }
      const meta = LAYER_META[layer] || LAYER_META[2]
      return h(
        'span',
        {
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            padding: '2px 8px',
            borderRadius: '6px',
            fontSize: '11px',
            fontWeight: 600,
            color: meta.color,
            background: meta.bg,
          },
        },
        meta.name
      )
    }

    // Compact Header Pill in active conversation header (`conversation.session.header.utilities`)
    function TacitHeaderPill({ sessionId, layout }) {
      const [counts, setCounts] = useState({ policies: 0, lenses: 0, candidates: 0 })
      const [recentInjections, setRecentInjections] = useState(0)

      const refresh = useCallback(async () => {
        try {
          const q = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : ''
          const data = await apiFetch(`/api/tacit/overview${q}`)
          if (data.counts) setCounts(data.counts)
          if (Array.isArray(data.activity)) {
            setRecentInjections(data.activity.filter((a) => a.type === 'pre_step_injection').length)
          }
        } catch {
          // ignore transient poll error
        }
      }, [sessionId])

      useEffect(() => {
        refresh()
        const timer = setInterval(refresh, 8000)
        return () => clearInterval(timer)
      }, [refresh])

      const totalActive = (counts.policies || 0) + (counts.lenses || 0)
      const pending = counts.candidates || 0

      return h(
        'button',
        {
          type: 'button',
          className: 'tacit-scope',
          onClick: () => {
            if (layout && typeof layout.selectPanel === 'function') {
              layout.selectPanel('tacit-studio')
            }
          },
          title: `Tacit Knowledge Studio — ${counts.policies} Policies, ${counts.lenses} Perceptual Lenses, ${pending} Pending Candidates`,
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            height: '26px',
            padding: '0 9px',
            borderRadius: '999px',
            border: '1px solid var(--dsw-alias-border-l2)',
            background: 'color-mix(in srgb, var(--tacit-accent) 8%, transparent)',
            color: 'var(--dsw-alias-label-primary)',
            fontSize: '11.5px',
            fontWeight: 500,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          },
        },
        h(TacitPrismIcon, { size: 13 }),
        h('span', null, `Tacit ${totalActive}`),
        recentInjections > 0 &&
          h(
            'span',
            {
              style: {
                padding: '0 5px',
                borderRadius: '999px',
                fontSize: '10px',
                fontWeight: 600,
                background: 'color-mix(in srgb, var(--tacit-teal) 16%, transparent)',
                color: 'var(--tacit-teal-solid)',
              },
            },
            `${recentInjections} active`
          ),
        pending > 0 &&
          h(
            'span',
            {
              style: {
                padding: '0 5px',
                borderRadius: '999px',
                fontSize: '10px',
                fontWeight: 700,
                background: 'color-mix(in srgb, var(--tacit-amber) 18%, transparent)',
                color: 'var(--tacit-amber-solid)',
              },
            },
            `${pending} inbox`
          )
      )
    }

    // Main 4-Tab Tacit Knowledge Studio Panel
    // Minimal dependency-free markdown renderer for the bundled guide docs.
    // Supports: ``` fences, #..#### headings, bullet/ordered lists (one nesting
    // level), blockquotes, pipe tables, hr, paragraphs; inline **bold**,
    // `code`, and [text](url) links — bold recursion covers **`code`** and
    // **[link](…)**, and non-http (relative/angle-bracket) links render as
    // reference chips. All colors ride the host theme tokens so light/dark
    // both work.
    function renderInlineMarkdown(text, keyPrefix) {
      const parts = []
      // Bold is recursive so **`code`** and **[link](…)** parse their inner
      // content; links accept the angle-bracket form [text](<path>). Relative
      // (non-http) targets are doc-internal references, rendered as a chip
      // instead of a navigable anchor.
      const re = /\*\*([^*]+)\*\*|`([^`\n]+)`|\[([^\]]*)\]\(([^)\s]+)\)/g
      let last = 0
      let m
      let i = 0
      while ((m = re.exec(text)) !== null) {
        if (m.index > last) parts.push(text.slice(last, m.index))
        if (m[1] !== undefined) {
          parts.push(
            h(
              'strong',
              { key: `${keyPrefix}-b${i}`, style: { color: 'var(--dsw-alias-label-primary)' } },
              renderInlineMarkdown(m[1], `${keyPrefix}-b${i}`)
            )
          )
        } else if (m[2] !== undefined) {
          parts.push(
            h(
              'code',
              {
                key: `${keyPrefix}-c${i}`,
                style: {
                  fontFamily: 'var(--ds-font-family-code, ui-monospace, monospace)',
                  fontSize: '11.5px',
                  background: 'var(--dsw-alias-markdown-inline-code)',
                  color: 'var(--dsw-alias-label-primary)',
                  padding: '1px 5px',
                  borderRadius: '4px',
                },
              },
              m[2]
            )
          )
        } else if (m[3] !== undefined) {
          const url = String(m[4]).replace(/^</, '').replace(/>$/, '')
          if (/^https?:\/\//.test(url)) {
            parts.push(
              h(
                'a',
                {
                  key: `${keyPrefix}-a${i}`,
                  href: url,
                  target: '_blank',
                  rel: 'noopener noreferrer',
                  style: { color: 'var(--dsw-alias-link)', textDecoration: 'none' },
                },
                m[3]
              )
            )
          } else {
            parts.push(
              h(
                'span',
                {
                  key: `${keyPrefix}-r${i}`,
                  title: url,
                  style: {
                    fontFamily: 'var(--ds-font-family-code, ui-monospace, monospace)',
                    fontSize: '11px',
                    background: 'var(--dsw-alias-markdown-inline-code)',
                    color: 'var(--dsw-alias-label-secondary)',
                    padding: '1px 5px',
                    borderRadius: '4px',
                    border: '1px solid var(--dsw-alias-border-l1)',
                  },
                },
                m[3]
              )
            )
          }
        }
        last = re.lastIndex
        i++
      }
      if (last < text.length) parts.push(text.slice(last))
      return parts
    }

    function MarkdownDoc({ content }) {
      const lines = String(content || '').split('\n')
      const blocks = []
      let i = 0
      while (i < lines.length) {
        const line = lines[i]

        // fenced code block
        if (line.startsWith('```')) {
          const lang = line.slice(3).trim()
          const buf = []
          i++
          while (i < lines.length && !lines[i].startsWith('```')) {
            buf.push(lines[i])
            i++
          }
          i++ // skip closing fence
          blocks.push({ type: 'code', lang, code: buf.join('\n') })
          continue
        }

        // heading
        const hm = /^(#{1,4})\s+(.*)$/.exec(line)
        if (hm) {
          blocks.push({ type: 'h', level: hm[1].length, text: hm[2] })
          i++
          continue
        }

        // horizontal rule
        if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
          blocks.push({ type: 'hr' })
          i++
          continue
        }

        // blockquote (collect consecutive)
        if (line.startsWith('>')) {
          const buf = []
          while (i < lines.length && lines[i].startsWith('>')) {
            buf.push(lines[i].replace(/^>\s?/, ''))
            i++
          }
          blocks.push({ type: 'quote', text: buf.join(' ') })
          continue
        }

        // pipe table: header row + separator row + body rows
        if (line.includes('|') && line.trim().startsWith('|')) {
          const next = lines[i + 1] || ''
          if (/^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(next) && next.includes('-')) {
            const splitRow = (row) =>
              row
                .trim()
                .replace(/^\|/, '')
                .replace(/\|$/, '')
                .split('|')
                .map((cell) => cell.trim())
            const header = splitRow(line)
            i += 2 // skip header + separator
            const body = []
            while (i < lines.length && lines[i].includes('|') && lines[i].trim().startsWith('|')) {
              body.push(splitRow(lines[i]))
              i++
            }
            blocks.push({ type: 'table', header, body })
            continue
          }
        }

        // list item (bullet or ordered; one nesting level via 2+ space indent)
        const lm = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(line)
        if (lm) {
          const items = []
          while (i < lines.length) {
            const im = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(lines[i])
            if (!im) break
            items.push({ indent: im[1].length, ordered: /\d+\./.test(im[2]), text: im[3] })
            i++
          }
          blocks.push({ type: 'list', items })
          continue
        }

        // paragraph (collect consecutive plain non-empty lines)
        if (line.trim() !== '') {
          const buf = [line]
          i++
          while (i < lines.length && lines[i].trim() !== '' && !/^(#{1,4}\s|```|>|\s*([-*]|\d+\.)\s)/.test(lines[i])) {
            buf.push(lines[i])
            i++
          }
          blocks.push({ type: 'p', text: buf.join(' ') })
          continue
        }

        i++ // blank line
      }

      const headingStyles = {
        1: { fontSize: '17px', fontWeight: 700, color: 'var(--dsw-alias-label-primary)', margin: '26px 0 8px' },
        2: { fontSize: '14.5px', fontWeight: 700, color: 'var(--tacit-accent-strong)', margin: '22px 0 6px' },
        3: { fontSize: '13px', fontWeight: 600, color: 'var(--dsw-alias-label-primary)', margin: '18px 0 5px' },
        4: { fontSize: '12px', fontWeight: 600, color: 'var(--dsw-alias-label-secondary)', margin: '14px 0 4px' },
      }

      return h(
        'div',
        {
          style: {
            fontSize: '12.5px',
            lineHeight: 1.65,
            color: 'var(--dsw-alias-label-primary)',
            maxWidth: '860px',
          },
        },
        blocks.map((block, bi) => {
          const key = `md-${bi}`
          switch (block.type) {
            case 'h':
              return h('div', { key, style: headingStyles[block.level] || headingStyles[3] }, renderInlineMarkdown(block.text, key))
            case 'code':
              return h(
                'div',
                {
                  key,
                  style: {
                    margin: '10px 0 12px',
                    borderRadius: 'var(--dsw-radius-md, 12px)',
                    border: '1px solid var(--dsw-alias-border-l1)',
                    background: 'var(--dsw-alias-markdown-code-block)',
                    overflow: 'hidden',
                  },
                },
                block.lang
                  ? h(
                      'div',
                      {
                        style: {
                          fontSize: '10px',
                          fontWeight: 600,
                          letterSpacing: '0.06em',
                          textTransform: 'uppercase',
                          color: 'var(--dsw-alias-label-tertiary)',
                          padding: '5px 12px',
                          borderBottom: '1px solid var(--dsw-alias-border-l1)',
                        },
                      },
                      block.lang
                    )
                  : null,
                h(
                  'pre',
                  {
                    style: {
                      margin: 0,
                      padding: '12px 14px',
                      overflowX: 'auto',
                      fontFamily: 'var(--ds-font-family-code, ui-monospace, monospace)',
                      fontSize: '11.5px',
                      lineHeight: 1.6,
                      color: 'var(--dsw-alias-label-primary)',
                      whiteSpace: 'pre',
                    },
                  },
                  block.code
                )
              )
            case 'list':
              return h(
                'div',
                { key, style: { margin: '6px 0 10px' } },
                block.items.map((item, ii) =>
                  h(
                    'div',
                    {
                      key: `${key}-li${ii}`,
                      style: {
                        display: 'flex',
                        gap: '8px',
                        paddingLeft: item.indent >= 2 ? '22px' : '4px',
                        margin: '3px 0',
                      },
                    },
                    h(
                      'span',
                      {
                        style: {
                          color: item.ordered ? 'var(--tacit-accent)' : 'var(--tacit-teal)',
                          fontWeight: 600,
                          flexShrink: 0,
                          minWidth: item.ordered ? '16px' : '10px',
                        },
                      },
                      item.ordered ? `${block.items.filter((x) => x.ordered).indexOf(item) + 1}.` : '•'
                    ),
                    h('span', { style: { flex: 1 } }, renderInlineMarkdown(item.text, `${key}-li${ii}`))
                  )
                )
              )
            case 'quote':
              return h(
                'div',
                {
                  key,
                  style: {
                    borderLeft: '3px solid var(--tacit-accent)',
                    background: 'color-mix(in srgb, var(--tacit-accent) 6%, transparent)',
                    padding: '8px 14px',
                    margin: '8px 0 10px',
                    color: 'var(--dsw-alias-label-secondary)',
                    borderRadius: '0 var(--dsw-radius-sm, 8px) var(--dsw-radius-sm, 8px) 0',
                  },
                },
                renderInlineMarkdown(block.text, key)
              )
            case 'table':
              return h(
                'div',
                {
                  key,
                  style: {
                    margin: '10px 0 12px',
                    borderRadius: 'var(--dsw-radius-sm, 8px)',
                    border: '1px solid var(--dsw-alias-border-l2)',
                    overflowX: 'auto',
                  },
                },
                h(
                  'table',
                  { style: { borderCollapse: 'collapse', width: '100%', fontSize: '11.5px' } },
                  h(
                    'thead',
                    null,
                    h(
                      'tr',
                      null,
                      block.header.map((cell, ci) =>
                        h(
                          'th',
                          {
                            key: `${key}-th${ci}`,
                            style: {
                              textAlign: 'left',
                              fontWeight: 600,
                              color: 'var(--dsw-alias-label-primary)',
                              background: 'var(--dsw-alias-bg-layer-1)',
                              padding: '7px 12px',
                              borderBottom: '1px solid var(--dsw-alias-border-l2)',
                              whiteSpace: 'nowrap',
                            },
                          },
                          renderInlineMarkdown(cell, `${key}-th${ci}`)
                        )
                      )
                    )
                  ),
                  h(
                    'tbody',
                    null,
                    block.body.map((row, ri) =>
                      h(
                        'tr',
                        { key: `${key}-tr${ri}` },
                        row.map((cell, ci) =>
                          h(
                            'td',
                            {
                              key: `${key}-td${ri}-${ci}`,
                              style: {
                                padding: '6px 12px',
                                color: 'var(--dsw-alias-label-primary)',
                                borderBottom:
                                  ri === block.body.length - 1 ? 'none' : '1px solid var(--dsw-alias-border-l1)',
                                verticalAlign: 'top',
                              },
                            },
                            renderInlineMarkdown(cell, `${key}-td${ri}-${ci}`)
                          )
                        )
                      )
                    )
                  )
                )
              )
            case 'hr':
              return h('div', { key, style: { borderTop: '1px solid var(--dsw-alias-border-l2)', margin: '18px 0' } })
            default:
              return h('div', { key, style: { margin: '6px 0' } }, renderInlineMarkdown(block.text, key))
          }
        })
      )
    }

    function TacitKnowledgeStudio() {
      const [activeTab, setActiveTab] = useState('explorer') // 'inbox' | 'explorer' | 'inspector' | 'regressions' | 'guide'
      const [overview, setOverview] = useState(null)
      const [loading, setLoading] = useState(true)
      const [notice, setNotice] = useState(null)

      // Explorer state
      const [filterKind, setFilterKind] = useState('all') // 'all' | 'decision_policy' | 'perceptual_lens'
      const [filterLayer, setFilterLayer] = useState('all') // 'all' | '1' | '2' | '3' | '4' | '5'
      const [searchQuery, setSearchQuery] = useState('')
      const [selectedItem, setSelectedItem] = useState(null)
      const [editMode, setEditMode] = useState(false)
      const [editDraft, setEditDraft] = useState('')

      // Inspector simulator state
      const [simPrompt, setSimPrompt] = useState(
        'We have a service stall where the request handler failed to kick the health monitor for 360s. 29 threads including the monitor are waiting on lock 0x1f2a3b4c inside the tracing library while 6/8 CPUs are idle.'
      )
      const [simTool, setSimTool] = useState('')
      const [simKeywords, setSimKeywords] = useState('stall, monitor, tracing library')
      const [simResult, setSimResult] = useState(null)
      const [simRunning, setSimRunning] = useState(false)

      // Regressions state
      const [regReport, setRegReport] = useState(null)
      const [regRunning, setRegRunning] = useState(false)

      // Destructive delete state: { folder, id, title } awaiting confirmation
      const [deleteTarget, setDeleteTarget] = useState(null)
      const [deleteBusy, setDeleteBusy] = useState(false)

      // Interview Helper modal state
      const [showInterviewModal, setShowInterviewModal] = useState(false)

      // Guide & Tutorials state (bundled docs via GET /api/tacit/docs)
      const [docsList, setDocsList] = useState(null) // null = not loaded yet
      const [activeDoc, setActiveDoc] = useState(null) // { id, title, content }
      const [docLoading, setDocLoading] = useState(false)

      const showBanner = useCallback((msg, kind = 'info') => {
        setNotice({ msg, kind })
        setTimeout(() => setNotice(null), 4500)
      }, [])

      const loadOverview = useCallback(async () => {
        try {
          const data = await apiFetch('/api/tacit/overview')
          setOverview(data)
          setLoading(false)
        } catch (err) {
          showBanner(`Failed to load Tacit Knowledge store: ${err.message}`, 'error')
          setLoading(false)
        }
      }, [showBanner])

      // Lazy-load the bundled docs list the first time the Guide tab opens.
      useEffect(() => {
        if (activeTab !== 'guide' || docsList) return
        let cancelled = false
        ;(async () => {
          try {
            const data = await apiFetch('/api/tacit/docs')
            if (!cancelled) setDocsList(Array.isArray(data.docs) ? data.docs : [])
          } catch (err) {
            if (!cancelled) {
              setDocsList([])
              showBanner(`Failed to load bundled docs: ${err.message || err}`, 'error')
            }
          }
        })()
        return () => {
          cancelled = true
        }
      }, [activeTab, docsList, showBanner])

      // Fetch one bundled doc's full markdown content.
      const openDoc = useCallback(
        async (id) => {
          setDocLoading(true)
          try {
            const data = await apiFetch(`/api/tacit/docs?id=${encodeURIComponent(id)}`)
            setActiveDoc(data.doc || null)
          } catch (err) {
            showBanner(`Failed to load ${id}: ${err.message || err}`, 'error')
          } finally {
            setDocLoading(false)
          }
        },
        [showBanner]
      )

      // Auto-open the first bundled doc the first time the Guide tab has a list.
      useEffect(() => {
        if (activeTab !== 'guide' || !docsList || docsList.length === 0 || activeDoc) return
        openDoc(docsList[0].id)
      }, [activeTab, docsList, activeDoc, openDoc])

      useEffect(() => {
        loadOverview()
      }, [loadOverview])

      const allItems = useMemo(() => {
        if (!overview) return []
        const policies = (overview.policies || []).map((p) => ({ ...p, kind: 'decision_policy' }))
        const lenses = (overview.lenses || []).map((l) => ({ ...l, kind: 'perceptual_lens' }))
        return [...policies, ...lenses]
      }, [overview])

      const filteredItems = useMemo(() => {
        return allItems.filter((item) => {
          if (filterKind !== 'all' && item.kind !== filterKind) return false
          if (filterLayer !== 'all') {
            if (item.kind !== 'decision_policy' || String(item.layer) !== filterLayer) return false
          }
          if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase()
            const hay = `${item.id} ${item.title} ${item.domain} ${item.intent || ''} ${(
              item.triggers?.keywords || []
            ).join(' ')}`.toLowerCase()
            if (!hay.includes(q)) return false
          }
          return true
        })
      }, [allItems, filterKind, filterLayer, searchQuery])

      useEffect(() => {
        if (!selectedItem && filteredItems.length > 0) {
          setSelectedItem(filteredItems[0])
        }
      }, [filteredItems, selectedItem])

      const handleCandidateDecision = async (id, action) => {
        try {
          await apiFetch('/api/tacit/candidate/decide', {
            method: 'POST',
            body: JSON.stringify({ id, action }),
          })
          showBanner(
            action === 'approve'
              ? `Approved candidate "${id}" into active repository.`
              : `Rejected candidate "${id}".`,
            'success'
          )
          await loadOverview()
        } catch (err) {
          showBanner(err.message, 'error')
        }
      }

      const handlePromoteToRegression = async (itemId) => {
        try {
          const res = await apiFetch('/api/tacit/regressions/promote', {
            method: 'POST',
            body: JSON.stringify({ itemId }),
          })
          showBanner(`Created regression case "${res.regression.id}".`, 'success')
          await loadOverview()
          setActiveTab('regressions')
        } catch (err) {
          showBanner(err.message, 'error')
        }
      }

      // Ask for confirmation before any destructive write. The actual delete is
      // performed by handleConfirmDelete once the user accepts the dialog.
      const requestDelete = useCallback((folder, id, title) => {
        if (!folder || !id) return
        setDeleteTarget({ folder, id, title: title || id })
      }, [])

      const handleConfirmDelete = async () => {
        if (!deleteTarget || deleteBusy) return
        const { folder, id, title } = deleteTarget
        setDeleteBusy(true)
        try {
          const res = await apiFetch('/api/tacit/item/delete', {
            method: 'POST',
            body: JSON.stringify({ folder, id }),
          })
          if (!res.deleted) {
            showBanner(`Nothing deleted — "${id}" was not found in ${folder}/.`, 'error')
          } else {
            showBanner(`Deleted "${title}" from ${folder}/.`, 'success')
            if (selectedItem && selectedItem.id === id) setSelectedItem(null)
          }
          setDeleteTarget(null)
          await loadOverview()
        } catch (err) {
          showBanner(`Delete failed: ${err.message}`, 'error')
        } finally {
          setDeleteBusy(false)
        }
      }

      // Esc dismisses the confirmation dialog, matching the rest of the studio.
      useEffect(() => {
        if (!deleteTarget) return undefined
        const onKeyDown = (event) => {
          if (event.key === 'Escape' && !deleteBusy) setDeleteTarget(null)
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
      }, [deleteTarget, deleteBusy])

      const handleSaveEditedJson = async () => {
        try {
          const parsed = JSON.parse(editDraft)
          const folder = parsed.kind === 'perceptual_lens' ? 'lenses' : 'policies'
          const res = await apiFetch('/api/tacit/item/save', {
            method: 'POST',
            body: JSON.stringify({ folder, item: parsed }),
          })
          setEditMode(false)
          setSelectedItem(res.item)
          showBanner(`Saved "${res.item.id}" to ${folder}/.`, 'success')
          await loadOverview()
        } catch (err) {
          showBanner(`Save failed: ${err.message}`, 'error')
        }
      }

      const handleRunSimulator = async () => {
        setSimRunning(true)
        try {
          const keywords = simKeywords
            .split(',')
            .map((k) => k.trim())
            .filter(Boolean)
          const tools = simTool.trim() ? [simTool.trim()] : []
          const res = await apiFetch('/api/tacit/simulate', {
            method: 'POST',
            body: JSON.stringify({
              prompt: simPrompt,
              tools,
              keywords,
            }),
          })
          setSimResult(res)
        } catch (err) {
          showBanner(`Simulation error: ${err.message}`, 'error')
        } finally {
          setSimRunning(false)
        }
      }

      const handleRunRegressions = async (mode = 'stage1') => {
        setRegRunning(true)
        try {
          const res = await apiFetch('/api/tacit/regressions/run', {
            method: 'POST',
            body: JSON.stringify({ mode }),
          })
          setRegReport(res.report)
          showBanner(
            `Regression Suite (${mode.toUpperCase()}): ${res.report.passed}/${res.report.total} passed.`,
            res.report.failed === 0 ? 'success' : 'error'
          )
        } catch (err) {
          showBanner(`Regression run failed: ${err.message}`, 'error')
        } finally {
          setRegRunning(false)
        }
      }

      if (loading && !overview) {
        return h(
          'div',
          { style: { padding: '32px', color: 'var(--dsw-alias-label-secondary)' } },
          'Loading Tacit Knowledge Studio...'
        )
      }

      const counts = overview?.counts || { policies: 0, lenses: 0, candidates: 0, regressions: 0 }

      return h(
        'div',
        {
          className: 'tacit-scope',
          style: {
            display: 'flex',
            flexDirection: 'column',
            height: '100%',
            width: '100%',
            overflow: 'hidden',
            background: 'var(--dsw-alias-bg-base)',
            color: 'var(--dsw-alias-label-primary)',
            fontFamily: 'var(--dsw-font-family, system-ui, -apple-system, sans-serif)',
          },
        },
        // Top Header Bar
        h(
          'div',
          {
            style: {
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '14px 22px',
              borderBottom: '1px solid var(--dsw-alias-border-l1)',
              background: 'var(--dsw-alias-bg-layer-1)',
              flexShrink: 0,
            },
          },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '12px' } },
            h(
              'div',
              {
                style: {
                  width: '34px',
                  height: '34px',
                  borderRadius: '9px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: 'linear-gradient(135deg, color-mix(in srgb, var(--tacit-accent) 24%, transparent), color-mix(in srgb, var(--tacit-teal) 24%, transparent))',
                  color: 'var(--tacit-accent)',
                  border: '1px solid color-mix(in srgb, var(--tacit-accent) 38%, transparent)',
                },
              },
              h(TacitPrismIcon, { size: 20 })
            ),
            h(
              'div',
              null,
              h(
                'div',
                { style: { fontSize: '15px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' } },
                'Tacit Knowledge Studio',
                h(
                  'span',
                  {
                    style: {
                      fontSize: '11px',
                      fontWeight: 500,
                      padding: '2px 7px',
                      borderRadius: '6px',
                      background: 'color-mix(in srgb, var(--dsw-alias-label-tertiary) 14%, transparent)',
                      color: 'var(--dsw-alias-label-secondary)',
                    },
                  },
                  overview?.globalRoot || '~/.dsh/tacit'
                )
              ),
              h(
                'div',
                { style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)', marginTop: '2px' } },
                '5-Layer Decision Policies · Level 3 Perceptual Lenses · Conflict Resolution Gate · Preference Regressions'
              )
            )
          ),
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
            h(
              'button',
              {
                type: 'button',
                onClick: () => setShowInterviewModal(!showInterviewModal),
                style: {
                  padding: '6px 12px',
                  borderRadius: '7px',
                  border: '1px solid color-mix(in srgb, var(--tacit-accent) 42%, transparent)',
                  background: 'color-mix(in srgb, var(--tacit-accent) 15%, transparent)',
                  color: 'var(--tacit-accent)',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                },
              },
              'Interview Me (/tacit-interview)'
            ),
            h(
              'button',
              {
                type: 'button',
                onClick: loadOverview,
                style: {
                  padding: '6px 11px',
                  borderRadius: '7px',
                  border: '1px solid var(--dsw-alias-border-l2)',
                  background: 'transparent',
                  color: 'var(--dsw-alias-label-primary)',
                  fontSize: '12px',
                  cursor: 'pointer',
                },
              },
              'Refresh'
            )
          )
        ),

        // Optional Notice Banner
        notice &&
          h(
            'div',
            {
              style: {
                padding: '9px 22px',
                fontSize: '12.5px',
                fontWeight: 500,
                background:
                  notice.kind === 'error'
                    ? 'color-mix(in srgb, var(--tacit-red) 16%, transparent)'
                    : notice.kind === 'success'
                      ? 'color-mix(in srgb, var(--tacit-green) 16%, transparent)'
                      : 'color-mix(in srgb, var(--tacit-accent) 15%, transparent)',
                color:
                  notice.kind === 'error' ? 'var(--tacit-red)' : notice.kind === 'success' ? 'var(--tacit-green)' : 'var(--tacit-accent-strong)',
                borderBottom: '1px solid var(--dsw-alias-border-l1)',
              },
            },
            notice.msg
          ),

        // Optional Interview Quick-Start Drawer
        showInterviewModal &&
          h(
            'div',
            {
              style: {
                padding: '14px 22px',
                background: 'color-mix(in srgb, var(--tacit-accent) 9%, transparent)',
                borderBottom: '1px solid color-mix(in srgb, var(--tacit-accent) 32%, transparent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '16px',
              },
            },
            h(
              'div',
              { style: { fontSize: '12.5px', lineHeight: 1.5 } },
              h('strong', null, 'Contrastive Elicitation Modes: '),
              'Run ',
              h('code', null, '/tacit-interview contrast'),
              ' (compare Case A vs Case B), ',
              h('code', null, '/tacit-interview lens <domain>'),
              ' (extract diagnostic attention cues & implausible stories), or ',
              h('code', null, '/tacit-interview boundary <policy-id>'),
              ' (probe intentional ambiguity in Layer 5), or select the ',
              h('strong', null, 'Tacit Interviewer'),
              ' agent preset for a dedicated session.'
            ),
            h(
              'button',
              {
                type: 'button',
                onClick: () => setShowInterviewModal(false),
                style: {
                  padding: '4px 9px',
                  borderRadius: '6px',
                  border: '1px solid var(--dsw-alias-border-l2)',
                  background: 'transparent',
                  color: 'inherit',
                  fontSize: '11.5px',
                  cursor: 'pointer',
                },
              },
              'Close'
            )
          ),

        // Destructive-action confirmation dialog. Fixed-position so it escapes
        // the tab body's scroll container and always covers the studio panel.
        deleteTarget &&
          h(
            'div',
            {
              role: 'dialog',
              'aria-modal': 'true',
              'aria-label': 'Confirm delete',
              onClick: () => {
                if (!deleteBusy) setDeleteTarget(null)
              },
              style: {
                position: 'fixed',
                inset: 0,
                zIndex: 1300,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '24px',
                background: 'rgba(0, 0, 0, 0.45)',
              },
            },
            h(
              'div',
              {
                onClick: (event) => event.stopPropagation(),
                style: {
                  width: '460px',
                  maxWidth: '100%',
                  padding: '20px 22px',
                  borderRadius: '12px',
                  border: '1px solid color-mix(in srgb, var(--tacit-red) 40%, transparent)',
                  background: 'var(--dsw-alias-bg-layer-1)',
                  boxShadow: '0 18px 48px rgba(0, 0, 0, 0.4)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                },
              },
              h(
                'div',
                { style: { fontSize: '15px', fontWeight: 700 } },
                `Delete ${deleteTarget.folder === 'regressions' ? 'regression case' : 'knowledge entry'}?`
              ),
              h(
                'div',
                { style: { fontSize: '13px', lineHeight: 1.55 } },
                h('div', { style: { fontWeight: 600 } }, deleteTarget.title),
                h(
                  'div',
                  { style: { marginTop: '6px', color: 'var(--dsw-alias-label-secondary)' } },
                  'Removes ',
                  h(
                    'code',
                    { style: { fontFamily: 'var(--ds-font-family-code, ui-monospace, monospace)' } },
                    `${deleteTarget.folder}/${deleteTarget.id}.yaml`
                  ),
                  ' from the active repository. This cannot be undone.'
                )
              ),
              h(
                'div',
                { style: { display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '2px' } },
                h(
                  'button',
                  {
                    type: 'button',
                    onClick: () => setDeleteTarget(null),
                    disabled: deleteBusy,
                    style: {
                      padding: '7px 14px',
                      borderRadius: '7px',
                      border: '1px solid var(--dsw-alias-border-l2)',
                      background: 'transparent',
                      color: 'inherit',
                      fontSize: '12.5px',
                      cursor: deleteBusy ? 'default' : 'pointer',
                    },
                  },
                  'Cancel'
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    onClick: handleConfirmDelete,
                    disabled: deleteBusy,
                    style: {
                      padding: '7px 14px',
                      borderRadius: '7px',
                      border: 'none',
                      background: 'var(--tacit-red-solid)',
                      color: 'var(--dsw-alias-label-on-color)',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      cursor: deleteBusy ? 'default' : 'pointer',
                      opacity: deleteBusy ? 0.7 : 1,
                    },
                  },
                  deleteBusy ? 'Deleting...' : 'Delete'
                )
              )
            )
          ),

        // 4-Tab Navigation Strip
        h(
          'div',
          {
            style: {
              display: 'flex',
              gap: '6px',
              padding: '10px 22px',
              borderBottom: '1px solid var(--dsw-alias-border-l1)',
              flexShrink: 0,
            },
          },
          [
            {
              id: 'explorer',
              label: `5-Layer Explorer (${counts.policies + counts.lenses})`,
            },
            {
              id: 'inbox',
              label: `Candidate Inbox (${counts.candidates})`,
              highlight: counts.candidates > 0,
            },
            {
              id: 'inspector',
              label: `Active Turn Inspector & Gate Simulator`,
            },
            {
              id: 'regressions',
              label: `Preference Regression Suite (${counts.regressions})`,
            },
            {
              id: 'guide',
              label: 'Guide & Tutorials',
            },
          ].map((tab) =>
            h(
              'button',
              {
                key: tab.id,
                type: 'button',
                onClick: () => setActiveTab(tab.id),
                style: {
                  padding: '7px 14px',
                  borderRadius: '7px',
                  border:
                    activeTab === tab.id
                      ? '1px solid color-mix(in srgb, var(--tacit-accent) 42%, transparent)'
                      : '1px solid transparent',
                  background:
                    activeTab === tab.id
                      ? 'color-mix(in srgb, var(--tacit-accent) 15%, transparent)'
                      : 'transparent',
                  color:
                    activeTab === tab.id
                      ? 'var(--tacit-accent-strong)'
                      : tab.highlight
                        ? 'var(--tacit-amber)'
                        : 'var(--dsw-alias-label-secondary)',
                  fontSize: '12.5px',
                  fontWeight: activeTab === tab.id ? 600 : 500,
                  cursor: 'pointer',
                },
              },
              tab.label
            )
          )
        ),

        // Main Body Container
        h(
          'div',
          {
            style: {
              flex: 1,
              overflow: 'auto',
              padding: '18px 22px',
            },
          },

          // TAB 1: 5-LAYER KNOWLEDGE EXPLORER & EDITOR
          activeTab === 'explorer' &&
            h(
              'div',
              {
                style: {
                  display: 'grid',
                  gridTemplateColumns: '340px 1fr',
                  gap: '18px',
                  height: '100%',
                  minHeight: '520px',
                },
              },
              // Left Filter & Item List Column
              h(
                'div',
                {
                  style: {
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                    borderRight: '1px solid var(--dsw-alias-border-l1)',
                    paddingRight: '14px',
                    overflow: 'auto',
                  },
                },
                h('input', {
                  type: 'text',
                  placeholder: 'Filter by id, title, domain, or keyword...',
                  value: searchQuery,
                  onChange: (e) => setSearchQuery(e.target.value),
                  style: {
                    padding: '7px 10px',
                    borderRadius: '7px',
                    border: '1px solid var(--dsw-alias-border-l2)',
                    background: 'var(--dsw-alias-markdown-code-block)',
                    color: 'inherit',
                    fontSize: '12.5px',
                  },
                }),
                h(
                  'div',
                  { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
                  [
                    { k: 'all', label: 'All' },
                    { k: 'decision_policy', label: `Policies (${counts.policies})` },
                    { k: 'perceptual_lens', label: `Lenses (${counts.lenses})` },
                  ].map((btn) =>
                    h(
                      'button',
                      {
                        key: btn.k,
                        type: 'button',
                        onClick: () => setFilterKind(btn.k),
                        style: {
                          padding: '4px 9px',
                          borderRadius: '6px',
                          fontSize: '11.5px',
                          border: '1px solid var(--dsw-alias-border-l2)',
                          background: filterKind === btn.k ? 'color-mix(in srgb, var(--tacit-accent) 16%, transparent)' : 'transparent',
                          color: filterKind === btn.k ? 'var(--tacit-accent-strong)' : 'inherit',
                          cursor: 'pointer',
                        },
                      },
                      btn.label
                    )
                  )
                ),
                filterKind !== 'perceptual_lens' &&
                  h(
                    'div',
                    { style: { display: 'flex', gap: '4px', flexWrap: 'wrap' } },
                    ['all', '1', '2', '3', '4', '5'].map((l) =>
                      h(
                        'button',
                        {
                          key: l,
                          type: 'button',
                          onClick: () => setFilterLayer(l),
                          style: {
                            padding: '3px 7px',
                            borderRadius: '5px',
                            fontSize: '11px',
                            border: '1px solid var(--dsw-alias-border-l1)',
                            background: filterLayer === l ? 'color-mix(in srgb, var(--tacit-l2) 18%, transparent)' : 'transparent',
                            color: filterLayer === l ? 'var(--tacit-l2)' : 'var(--dsw-alias-label-secondary)',
                            cursor: 'pointer',
                          },
                        },
                        l === 'all' ? 'All Layers' : `L${l}`
                      )
                    )
                  ),
                h(
                  'div',
                  { style: { display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '4px' } },
                  filteredItems.map((item) => {
                    const isSelected = selectedItem?.id === item.id
                    const folder = item.kind === 'perceptual_lens' ? 'lenses' : 'policies'
                    return h(
                      'div',
                      {
                        key: item.id,
                        onClick: () => {
                          setSelectedItem(item)
                          setEditMode(false)
                        },
                        style: {
                          padding: '10px 12px',
                          borderRadius: '8px',
                          border: isSelected
                            ? '1px solid color-mix(in srgb, var(--tacit-accent) 46%, transparent)'
                            : '1px solid var(--dsw-alias-border-l1)',
                          background: isSelected
                            ? 'color-mix(in srgb, var(--tacit-accent) 13%, transparent)'
                            : 'var(--dsw-alias-bg-layer-2)',
                          cursor: 'pointer',
                        },
                      },
                      h(
                        'div',
                        {
                          style: {
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            marginBottom: '5px',
                          },
                        },
                        h(LayerBadge, { layer: item.layer, kind: item.kind }),
                        h(StrengthBadge, { strength: item.strength }),
                        h(
                          'button',
                          {
                            type: 'button',
                            title: `Delete ${item.id}`,
                            'aria-label': `Delete ${item.id}`,
                            onClick: (event) => {
                              event.stopPropagation()
                              requestDelete(folder, item.id, item.title)
                            },
                            style: {
                              marginLeft: 'auto',
                              padding: '2px 6px',
                              borderRadius: '5px',
                              border: '1px solid transparent',
                              background: 'transparent',
                              color: 'var(--dsw-alias-label-tertiary)',
                              fontSize: '10.5px',
                              cursor: 'pointer',
                            },
                          },
                          'Delete'
                        )
                      ),
                      h(
                        'div',
                        { style: { fontSize: '13px', fontWeight: 600, lineHeight: 1.35 } },
                        item.title
                      ),
                      h(
                        'div',
                        {
                          style: {
                            fontSize: '11px',
                            color: 'var(--dsw-alias-label-secondary)',
                            marginTop: '4px',
                            fontFamily: 'var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace)',
                          },
                        },
                        `${item.domain} · ${item.id}`
                      )
                    )
                  })
                )
              ),

              // Right Detail & Editor Pane
              h(
                'div',
                { style: { overflow: 'auto', paddingRight: '6px' } },
                !selectedItem
                  ? h('div', { style: { color: 'var(--dsw-alias-label-secondary)' } }, 'Select a Decision Policy or Perceptual Lens to inspect.')
                  : h(
                      'div',
                      { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
                      h(
                        'div',
                        {
                          style: {
                            display: 'flex',
                            alignItems: 'flex-start',
                            justifyContent: 'space-between',
                            gap: '12px',
                            paddingBottom: '12px',
                            borderBottom: '1px solid var(--dsw-alias-border-l1)',
                          },
                        },
                        h(
                          'div',
                          null,
                          h(
                            'div',
                            { style: { display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' } },
                            h(LayerBadge, { layer: selectedItem.layer, kind: selectedItem.kind }),
                            h(StrengthBadge, { strength: selectedItem.strength }),
                            h(
                              'span',
                              { style: { fontSize: '11.5px', color: 'var(--dsw-alias-label-secondary)' } },
                              `Confidence: ${Math.round((selectedItem.confidence || 0.9) * 100)}% · Scope: ${
                                selectedItem._sourceScope || selectedItem.scope?.level || 'global'
                              }`
                            )
                          ),
                          h('h3', { style: { margin: 0, fontSize: '16px', fontWeight: 700 } }, selectedItem.title),
                          h(
                            'div',
                            {
                              style: {
                                fontSize: '11.5px',
                                color: 'var(--dsw-alias-label-secondary)',
                                marginTop: '4px',
                                fontFamily: 'var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace)',
                              },
                            },
                            `ID: ${selectedItem.id} · Domain: ${selectedItem.domain}`
                          )
                        ),
                        h(
                          'div',
                          { style: { display: 'flex', gap: '8px', flexShrink: 0 } },
                          h(
                            'button',
                            {
                              type: 'button',
                              onClick: () => handlePromoteToRegression(selectedItem.id),
                              style: {
                                padding: '6px 11px',
                                borderRadius: '6px',
                                border: '1px solid color-mix(in srgb, var(--tacit-teal) 40%, transparent)',
                                background: 'color-mix(in srgb, var(--tacit-teal) 14%, transparent)',
                                color: 'var(--tacit-teal)',
                                fontSize: '11.5px',
                                fontWeight: 600,
                                cursor: 'pointer',
                              },
                            },
                            '+ Promote to Regression Case'
                          ),
                          h(
                            'button',
                            {
                              type: 'button',
                              onClick: () => {
                                if (!editMode) {
                                  const clean = { ...selectedItem }
                                  delete clean._file
                                  delete clean._filename
                                  delete clean._sourceScope
                                  setEditDraft(JSON.stringify(clean, null, 2))
                                }
                                setEditMode(!editMode)
                              },
                              style: {
                                padding: '6px 11px',
                                borderRadius: '6px',
                                border: '1px solid var(--dsw-alias-border-l2)',
                                background: 'transparent',
                                color: 'inherit',
                                fontSize: '11.5px',
                                cursor: 'pointer',
                              },
                            },
                            editMode ? 'Cancel Edit' : 'Edit Schema'
                          ),
                          h(
                            'button',
                            {
                              type: 'button',
                              onClick: () =>
                                requestDelete(
                                  selectedItem.kind === 'perceptual_lens' ? 'lenses' : 'policies',
                                  selectedItem.id,
                                  selectedItem.title
                                ),
                              style: {
                                padding: '6px 11px',
                                borderRadius: '6px',
                                border: '1px solid color-mix(in srgb, var(--tacit-red) 38%, transparent)',
                                background: 'color-mix(in srgb, var(--tacit-red) 12%, transparent)',
                                color: 'var(--tacit-red)',
                                fontSize: '11.5px',
                                fontWeight: 600,
                                cursor: 'pointer',
                              },
                            },
                            'Delete'
                          )
                        )
                      ),

                      editMode
                        ? h(
                            'div',
                            { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
                            h('textarea', {
                              value: editDraft,
                              onChange: (e) => setEditDraft(e.target.value),
                              rows: 22,
                              style: {
                                width: '100%',
                                padding: '12px',
                                borderRadius: '8px',
                                border: '1px solid color-mix(in srgb, var(--tacit-accent) 38%, transparent)',
                                background: 'var(--dsw-alias-markdown-code-block)',
                                color: 'var(--dsw-alias-label-primary)',
                                fontFamily: 'var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace)',
                                fontSize: '12px',
                              },
                            }),
                            h(
                              'div',
                              { style: { display: 'flex', gap: '8px' } },
                              h(
                                'button',
                                {
                                  type: 'button',
                                  onClick: handleSaveEditedJson,
                                  style: {
                                    padding: '7px 14px',
                                    borderRadius: '7px',
                                    border: 'none',
                                    background: 'var(--tacit-accent-solid)',
                                    color: 'var(--dsw-alias-label-on-color)',
                                    fontSize: '12.5px',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                  },
                                },
                                'Save Changes to YAML'
                              )
                            )
                          )
                        : selectedItem.kind === 'perceptual_lens'
                          ? h(
                              'div',
                              { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
                              // Attention Cues
                              h(
                                'div',
                                {
                                  style: {
                                    padding: '12px 14px',
                                    borderRadius: '8px',
                                    background: 'color-mix(in srgb, var(--tacit-teal) 8%, transparent)',
                                    border: '1px solid color-mix(in srgb, var(--tacit-teal) 28%, transparent)',
                                  },
                                },
                                h(
                                  'div',
                                  { style: { fontSize: '12px', fontWeight: 700, color: 'var(--tacit-teal)', marginBottom: '8px' } },
                                  'PERCEPTUAL ATTENTION CUES (What to Notice First)'
                                ),
                                (selectedItem.attention_cues || []).map((cue, idx) =>
                                  h(
                                    'div',
                                    {
                                      key: idx,
                                      style: {
                                        marginBottom: idx < selectedItem.attention_cues.length - 1 ? '10px' : 0,
                                        fontSize: '12.5px',
                                        lineHeight: 1.5,
                                      },
                                    },
                                    h('div', { style: { fontWeight: 600 } }, `Signal: ${cue.signal}`),
                                    h(
                                      'div',
                                      { style: { color: 'var(--dsw-alias-label-secondary)' } },
                                      `Where to look: ${cue.where_to_look}`
                                    ),
                                    h(
                                      'div',
                                      { style: { color: 'var(--tacit-teal)' } },
                                      `Meaning: ${cue.what_it_means}`
                                    )
                                  )
                                )
                              ),
                              // Implausible Stories
                              (selectedItem.implausible_stories || []).length > 0 &&
                                h(
                                  'div',
                                  {
                                    style: {
                                      padding: '12px 14px',
                                      borderRadius: '8px',
                                      background: 'color-mix(in srgb, var(--tacit-red) 8%, transparent)',
                                      border: '1px solid color-mix(in srgb, var(--tacit-red) 30%, transparent)',
                                    },
                                  },
                                  h(
                                    'div',
                                    { style: { fontSize: '12px', fontWeight: 700, color: 'var(--tacit-red)', marginBottom: '8px' } },
                                    'IMPLAUSIBLE STORIES TO REJECT (Red Herrings)'
                                  ),
                                  selectedItem.implausible_stories.map((st, idx) =>
                                    h(
                                      'div',
                                      { key: idx, style: { fontSize: '12.5px', lineHeight: 1.5, marginBottom: '8px' } },
                                      h('div', { style: { fontWeight: 600 } }, `Red Herring: ${st.claim}`),
                                      h('div', { style: { color: 'var(--tacit-red)' } }, `Disproved by: ${st.contradicting_evidence}`),
                                      h('div', { style: { color: 'var(--dsw-alias-label-primary)' } }, `Correction: ${st.correction}`)
                                    )
                                  )
                                ),
                              // Hypothesis Sequence
                              (selectedItem.hypothesis_sequence || []).length > 0 &&
                                h(
                                  'div',
                                  {
                                    style: {
                                      padding: '12px 14px',
                                      borderRadius: '8px',
                                      background: 'var(--dsw-alias-bg-layer-2)',
                                      border: '1px solid var(--dsw-alias-border-l1)',
                                    },
                                  },
                                  h(
                                    'div',
                                    { style: { fontSize: '12px', fontWeight: 700, marginBottom: '6px' } },
                                    'ORDERED DIAGNOSTIC SEQUENCE'
                                  ),
                                  selectedItem.hypothesis_sequence.map((step, idx) =>
                                    h('div', { key: idx, style: { fontSize: '12.5px', padding: '2px 0' } }, step)
                                  )
                                )
                            )
                          : h(
                              'div',
                              { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
                              h(
                                'div',
                                {
                                  style: {
                                    padding: '12px 14px',
                                    borderRadius: '8px',
                                    background: 'color-mix(in srgb, var(--tacit-accent) 8%, transparent)',
                                    border: '1px solid color-mix(in srgb, var(--tacit-accent) 32%, transparent)',
                                  },
                                },
                                h('div', { style: { fontSize: '11.5px', fontWeight: 700, color: 'var(--tacit-accent)' } }, 'INTENT'),
                                h('div', { style: { fontSize: '13px', marginTop: '4px', lineHeight: 1.5 } }, selectedItem.intent),
                                h(
                                  'div',
                                  { style: { fontSize: '11.5px', fontWeight: 700, color: 'var(--tacit-accent)', marginTop: '10px' } },
                                  'BEHAVIORAL ACTION'
                                ),
                                h(
                                  'div',
                                  { style: { fontSize: '13px', marginTop: '4px', lineHeight: 1.5 } },
                                  selectedItem.behavioral_effect?.action
                                )
                              ),
                              // Prohibitions & Preferences
                              ((selectedItem.behavioral_effect?.prohibit || []).length > 0 ||
                                (selectedItem.behavioral_effect?.prefer || []).length > 0) &&
                                h(
                                  'div',
                                  { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' } },
                                  h(
                                    'div',
                                    {
                                      style: {
                                        padding: '11px 13px',
                                        borderRadius: '8px',
                                        background: 'color-mix(in srgb, var(--tacit-red) 8%, transparent)',
                                        border: '1px solid color-mix(in srgb, var(--tacit-red) 26%, transparent)',
                                      },
                                    },
                                    h(
                                      'div',
                                      { style: { fontSize: '11.5px', fontWeight: 700, color: 'var(--tacit-red)', marginBottom: '6px' } },
                                      'PROHIBITED (Negative Knowledge)'
                                    ),
                                    (selectedItem.behavioral_effect?.prohibit || []).map((p, i) =>
                                      h('div', { key: i, style: { fontSize: '12px', marginBottom: '4px' } }, `• ${p}`)
                                    )
                                  ),
                                  h(
                                    'div',
                                    {
                                      style: {
                                        padding: '11px 13px',
                                        borderRadius: '8px',
                                        background: 'color-mix(in srgb, var(--tacit-green) 8%, transparent)',
                                        border: '1px solid color-mix(in srgb, var(--tacit-green) 24%, transparent)',
                                      },
                                    },
                                    h(
                                      'div',
                                      { style: { fontSize: '11.5px', fontWeight: 700, color: 'var(--tacit-green)', marginBottom: '6px' } },
                                      'PREFERRED PRACTICE'
                                    ),
                                    (selectedItem.behavioral_effect?.prefer || []).map((p, i) =>
                                      h('div', { key: i, style: { fontSize: '12px', marginBottom: '4px' } }, `• ${p}`)
                                    )
                                  )
                                ),
                              // Intentional Ambiguity & Escalation
                              (selectedItem.ambiguity?.intentionally_undefined?.length > 0 ||
                                selectedItem.escalation?.when) &&
                                h(
                                  'div',
                                  {
                                    style: {
                                      padding: '11px 13px',
                                      borderRadius: '8px',
                                      background: 'color-mix(in srgb, var(--tacit-amber) 8%, transparent)',
                                      border: '1px solid color-mix(in srgb, var(--tacit-amber) 28%, transparent)',
                                    },
                                  },
                                  h(
                                    'div',
                                    { style: { fontSize: '11.5px', fontWeight: 700, color: 'var(--tacit-amber)', marginBottom: '6px' } },
                                    'INTENTIONAL AMBIGUITY & ESCALATION BOUNDARY'
                                  ),
                                  (selectedItem.ambiguity?.intentionally_undefined || []).map((u, i) =>
                                    h(
                                      'div',
                                      { key: i, style: { fontSize: '12px', marginBottom: '4px' } },
                                      `• Intentionally Undefined: ${u}`
                                    )
                                  ),
                                  (selectedItem.ambiguity?.signals_to_weigh || []).length > 0 &&
                                    h(
                                      'div',
                                      { style: { fontSize: '12px', color: 'var(--tacit-amber)', marginTop: '4px' } },
                                      `Signals to weigh: ${selectedItem.ambiguity.signals_to_weigh.join(' | ')}`
                                    ),
                                  selectedItem.escalation?.when &&
                                    h(
                                      'div',
                                      { style: { fontSize: '12px', marginTop: '6px' } },
                                      h('strong', null, `Escalate when: `),
                                      `${selectedItem.escalation.when} → ${selectedItem.escalation.action}`
                                    )
                                ),
                              // Triggers & Gated Tools
                              h(
                                'div',
                                {
                                  style: {
                                    padding: '11px 13px',
                                    borderRadius: '8px',
                                    background: 'var(--dsw-alias-bg-layer-2)',
                                    border: '1px solid var(--dsw-alias-border-l1)',
                                    fontSize: '12px',
                                  },
                                },
                                h(
                                  'div',
                                  { style: { fontWeight: 700, marginBottom: '5px', color: 'var(--dsw-alias-label-secondary)' } },
                                  'DETERMINISTIC TRIGGERS & HARD GATES'
                                ),
                                h(
                                  'div',
                                  null,
                                  `Keywords: ${(selectedItem.triggers?.keywords || []).join(', ') || '(none)'}`
                                ),
                                h(
                                  'div',
                                  { style: { marginTop: '3px' } },
                                  `Tools: ${(selectedItem.triggers?.tools || []).join(', ') || '(none)'} | Gated Tools: ${
                                    (selectedItem.gated_tools || []).map((g) => `${g.tool} (${g.mode})`).join(', ') || '(none)'
                                  }`
                                ),
                                h(
                                  'div',
                                  { style: { marginTop: '3px', color: 'var(--dsw-alias-label-tertiary)' } },
                                  `Provenance: ${selectedItem.provenance?.origin || 'manual'}`
                                )
                              )
                            )
                    )
              )
            ),

          // TAB 2: CANDIDATE INBOX
          activeTab === 'inbox' &&
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '12px' } },
              (overview?.candidates || []).length === 0
                ? h(
                    'div',
                    {
                      style: {
                        padding: '28px',
                        textAlign: 'center',
                        borderRadius: '10px',
                        border: '1px dashed var(--dsw-alias-border-l2)',
                        color: 'var(--dsw-alias-label-secondary)',
                      },
                    },
                    'No pending tacit candidates in Inbox. Candidates are staged automatically when you correct an agent or via `tacit_propose_candidate`.'
                  )
                : (overview.candidates || []).map((cand) =>
                    h(
                      'div',
                      {
                        key: cand.id,
                        style: {
                          padding: '14px 16px',
                          borderRadius: '10px',
                          border: '1px solid color-mix(in srgb, var(--tacit-amber) 35%, transparent)',
                          background: 'var(--dsw-alias-bg-layer-1)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px',
                        },
                      },
                      h(
                        'div',
                        { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' } },
                        h(
                          'div',
                          { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
                          h(LayerBadge, { layer: cand.layer, kind: cand.proposed_kind }),
                          h(StrengthBadge, { strength: cand.strength }),
                          h('span', { style: { fontSize: '14px', fontWeight: 700 } }, cand.title)
                        ),
                        h(
                          'div',
                          { style: { display: 'flex', gap: '8px' } },
                          h(
                            'button',
                            {
                              type: 'button',
                              onClick: () => handleCandidateDecision(cand.id, 'approve'),
                              style: {
                                padding: '5px 12px',
                                borderRadius: '6px',
                                border: 'none',
                                background: 'var(--tacit-green-solid)',
                                color: 'var(--dsw-alias-label-on-color)',
                                fontSize: '12px',
                                fontWeight: 600,
                                cursor: 'pointer',
                              },
                            },
                            'Approve & Promote'
                          ),
                          h(
                            'button',
                            {
                              type: 'button',
                              onClick: () => handleCandidateDecision(cand.id, 'reject'),
                              style: {
                                padding: '5px 12px',
                                borderRadius: '6px',
                                border: '1px solid color-mix(in srgb, var(--tacit-red) 38%, transparent)',
                                background: 'color-mix(in srgb, var(--tacit-red) 12%, transparent)',
                                color: 'var(--tacit-red)',
                                fontSize: '12px',
                                cursor: 'pointer',
                              },
                            },
                            'Reject'
                          )
                        )
                      ),
                      h('div', { style: { fontSize: '12.5px', lineHeight: 1.5 } }, cand.summary),
                      cand.evidence?.user_quote &&
                        h(
                          'div',
                          {
                            style: {
                              padding: '8px 10px',
                              borderRadius: '6px',
                              background: 'var(--dsw-alias-markdown-code-block)',
                              fontSize: '11.5px',
                              color: 'var(--dsw-alias-label-secondary)',
                            },
                          },
                          `Evidence (${cand.evidence.session_id}): "${cand.evidence.user_quote}" — ${cand.evidence.context_summary}`
                        )
                    )
                  )
            ),

          // TAB 3: ACTIVE TURN INSPECTOR & GATE SIMULATOR
          activeTab === 'inspector' &&
            h(
              'div',
              { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '18px' } },
              // Left: Interactive Retriever & Conflict Resolution Simulator
              h(
                'div',
                {
                  style: {
                    padding: '14px 16px',
                    borderRadius: '10px',
                    border: '1px solid var(--dsw-alias-border-l2)',
                    background: 'var(--dsw-alias-bg-layer-2)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  },
                },
                h(
                  'div',
                  { style: { fontSize: '13.5px', fontWeight: 700 } },
                  'Live Retriever & 4-Rule Conflict Resolution Simulator'
                ),
                h(
                  'div',
                  { style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' } },
                  'Test which DecisionPolicies and PerceptualLenses match a prompt or tool call, and inspect the exact conflict resolution trace.'
                ),
                h('textarea', {
                  rows: 4,
                  value: simPrompt,
                  onChange: (e) => setSimPrompt(e.target.value),
                  placeholder: 'Enter scenario prompt or proposed action...',
                  style: {
                    padding: '8px 10px',
                    borderRadius: '7px',
                    border: '1px solid var(--dsw-alias-border-l2)',
                    background: 'var(--dsw-alias-markdown-code-block)',
                    color: 'inherit',
                    fontSize: '12.5px',
                  },
                }),
                h(
                  'div',
                  { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' } },
                  h('input', {
                    type: 'text',
                    value: simTool,
                    onChange: (e) => setSimTool(e.target.value),
                    placeholder: 'Target tool (e.g. bash, deploy_service)',
                    style: {
                      padding: '6px 9px',
                      borderRadius: '6px',
                      border: '1px solid var(--dsw-alias-border-l2)',
                      background: 'var(--dsw-alias-markdown-code-block)',
                      color: 'inherit',
                      fontSize: '12px',
                    },
                  }),
                  h('input', {
                    type: 'text',
                    value: simKeywords,
                    onChange: (e) => setSimKeywords(e.target.value),
                    placeholder: 'Keywords (comma-separated)',
                    style: {
                      padding: '6px 9px',
                      borderRadius: '6px',
                      border: '1px solid var(--dsw-alias-border-l2)',
                      background: 'var(--dsw-alias-markdown-code-block)',
                      color: 'inherit',
                      fontSize: '12px',
                    },
                  })
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    onClick: handleRunSimulator,
                    disabled: simRunning,
                    style: {
                      alignSelf: 'flex-start',
                      padding: '7px 14px',
                      borderRadius: '7px',
                      border: 'none',
                      background: 'var(--tacit-accent-solid)',
                      color: 'var(--dsw-alias-label-on-color)',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    },
                  },
                  simRunning ? 'Simulating...' : 'Evaluate Retrieval & Gate Verdict'
                ),
                simResult &&
                  h(
                    'div',
                    {
                      style: {
                        marginTop: '8px',
                        padding: '12px',
                        borderRadius: '8px',
                        background: 'var(--dsw-alias-markdown-code-block)',
                        border: '1px solid color-mix(in srgb, var(--tacit-accent) 38%, transparent)',
                        fontSize: '12px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      },
                    },
                    h(
                      'div',
                      { style: { fontWeight: 700, fontSize: '13px' } },
                      `Gate Verdict: ${simResult.evaluated.verdict.toUpperCase()} · Winner: ${
                        simResult.evaluated.winning_policy_id || 'none'
                      } (${simResult.retrieved.usedTokens} tokens)`
                    ),
                    h('div', { style: { color: 'var(--dsw-alias-label-primary)' } }, simResult.evaluated.explanation),
                    (simResult.evaluated.resolution_trace || []).map((r) =>
                      h(
                        'div',
                        { key: r.id, style: { fontFamily: 'var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace)', color: 'var(--dsw-alias-label-secondary)' } },
                        `#${r.rank} ${r.id} [${r.kind}, strength=${r.strength}, reasons=${r.match_reasons.join('|')}]`
                      )
                    )
                  )
              ),

              // Right: Live Session Turn Activity Feed
              h(
                'div',
                {
                  style: {
                    padding: '14px 16px',
                    borderRadius: '10px',
                    border: '1px solid var(--dsw-alias-border-l2)',
                    background: 'var(--dsw-alias-bg-layer-2)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  },
                },
                h(
                  'div',
                  { style: { fontSize: '13.5px', fontWeight: 700 } },
                  'Recent Session Turn Injections & Gate Events'
                ),
                (overview?.activity || []).length === 0
                  ? h(
                      'div',
                      { style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' } },
                      'No turn injections recorded yet in this process. Run a turn or click "Evaluate Retrieval & Gate Verdict" on the left.'
                    )
                  : (overview.activity || []).slice(0, 15).map((act) =>
                      h(
                        'div',
                        {
                          key: act.id,
                          style: {
                            padding: '9px 11px',
                            borderRadius: '7px',
                            background: 'var(--dsw-alias-markdown-code-block)',
                            border: '1px solid var(--dsw-alias-border-l1)',
                            fontSize: '12px',
                          },
                        },
                        h(
                          'div',
                          { style: { display: 'flex', justifyContent: 'space-between', fontWeight: 600 } },
                          h('span', { style: { color: 'var(--tacit-accent)' } }, act.type),
                          h('span', { style: { color: 'var(--dsw-alias-label-tertiary)', fontSize: '11px' } }, act.timestamp)
                        ),
                        act.matchedIds &&
                          h(
                            'div',
                            { style: { marginTop: '4px', fontFamily: 'var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace)' } },
                            `Matched: ${act.matchedIds.join(', ')}`
                          ),
                        act.explanation &&
                          h('div', { style: { marginTop: '4px', color: 'var(--dsw-alias-label-primary)' } }, act.explanation),
                        act.reason &&
                          h('div', { style: { marginTop: '4px', color: 'var(--tacit-red)' } }, act.reason)
                      )
                    )
              )
            ),

          // TAB 4: PREFERENCE REGRESSION SUITE RUNNER
          activeTab === 'regressions' &&
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: '14px' } },
              h(
                'div',
                {
                  style: {
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '12px 16px',
                    borderRadius: '10px',
                    background: 'var(--dsw-alias-bg-layer-2)',
                    border: '1px solid var(--dsw-alias-border-l1)',
                  },
                },
                h(
                  'div',
                  null,
                  h(
                    'div',
                    { style: { fontSize: '14px', fontWeight: 700 } },
                    'Two-Stage Preference Regression Suite'
                  ),
                  h(
                    'div',
                    { style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)', marginTop: '2px' } },
                    'Stage 1: Instant deterministic Retriever & Gate check (0 tokens). Stage 2: Full decision rubric verification against expected & unacceptable decisions.'
                  )
                ),
                h(
                  'div',
                  { style: { display: 'flex', gap: '8px' } },
                  h(
                    'button',
                    {
                      type: 'button',
                      onClick: () => handleRunRegressions('stage1'),
                      disabled: regRunning,
                      style: {
                        padding: '7px 13px',
                        borderRadius: '7px',
                        border: 'none',
                        background: 'var(--tacit-green-solid)',
                        color: 'var(--dsw-alias-label-on-color)',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      },
                    },
                    regRunning ? 'Running...' : 'Run Stage 1 (Instant · 0 Tokens)'
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      onClick: () => handleRunRegressions('stage2'),
                      disabled: regRunning,
                      style: {
                        padding: '7px 13px',
                        borderRadius: '7px',
                        border: '1px solid color-mix(in srgb, var(--tacit-accent) 42%, transparent)',
                        background: 'color-mix(in srgb, var(--tacit-accent) 15%, transparent)',
                        color: 'var(--tacit-accent-strong)',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      },
                    },
                    'Run Stage 2 (Full Rubric)'
                  )
                )
              ),

              regReport &&
                h(
                  'div',
                  {
                    style: {
                      padding: '10px 14px',
                      borderRadius: '8px',
                      background:
                        regReport.failed === 0 ? 'color-mix(in srgb, var(--tacit-green) 14%, transparent)' : 'color-mix(in srgb, var(--tacit-red) 14%, transparent)',
                      border:
                        regReport.failed === 0
                          ? '1px solid color-mix(in srgb, var(--tacit-green) 35%, transparent)'
                          : '1px solid color-mix(in srgb, var(--tacit-red) 38%, transparent)',
                      fontSize: '13px',
                      fontWeight: 600,
                    },
                  },
                  `Suite Summary (${regReport.mode.toUpperCase()}): ${regReport.passed} / ${regReport.total} Passed (${regReport.failed} Failed)`
                ),

              h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
                (overview?.regressions || []).map((reg) => {
                  const runItem = regReport?.results?.find((r) => r.id === reg.id)
                  return h(
                    'div',
                    {
                      key: reg.id,
                      style: {
                        padding: '12px 15px',
                        borderRadius: '9px',
                        border: runItem
                          ? runItem.passed
                            ? '1px solid color-mix(in srgb, var(--tacit-green) 38%, transparent)'
                            : '1px solid color-mix(in srgb, var(--tacit-red) 40%, transparent)'
                          : '1px solid var(--dsw-alias-border-l1)',
                        background: 'var(--dsw-alias-bg-layer-2)',
                      },
                    },
                    h(
                      'div',
                      { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' } },
                      h(
                        'div',
                        { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
                        runItem &&
                          h(
                            'span',
                            {
                              style: {
                                padding: '2px 7px',
                                borderRadius: '5px',
                                fontSize: '11px',
                                fontWeight: 700,
                                background: runItem.passed
                                  ? 'color-mix(in srgb, var(--tacit-green) 18%, transparent)'
                                  : 'color-mix(in srgb, var(--tacit-red) 18%, transparent)',
                                color: runItem.passed ? 'var(--tacit-green)' : 'var(--tacit-red)',
                              },
                            },
                            runItem.passed ? 'PASS' : 'FAIL'
                          ),
                        h('span', { style: { fontSize: '13.5px', fontWeight: 600 } }, reg.title),
                        h(
                          'span',
                          { style: { fontSize: '11px', color: 'var(--dsw-alias-label-tertiary)', fontFamily: 'var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace)' } },
                          reg.id
                        )
                      ),
                      h(
                        'div',
                        { style: { display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 } },
                        h(
                          'span',
                          { style: { fontSize: '11.5px', color: 'var(--dsw-alias-label-secondary)' } },
                          `Expected verdict: ${(reg.expected_evaluation?.verdict || 'allow').toUpperCase()} · Must retrieve: ${(
                            reg.expected_retrieval?.must_include || []
                          ).join(', ')}`
                        ),
                        h(
                          'button',
                          {
                            type: 'button',
                            title: `Delete ${reg.id}`,
                            'aria-label': `Delete ${reg.id}`,
                            onClick: () => requestDelete('regressions', reg.id, reg.title),
                            style: {
                              padding: '3px 8px',
                              borderRadius: '6px',
                              border: '1px solid color-mix(in srgb, var(--tacit-red) 34%, transparent)',
                              background: 'transparent',
                              color: 'var(--tacit-red)',
                              fontSize: '11px',
                              cursor: 'pointer',
                            },
                          },
                          'Delete'
                        )
                      )
                    ),
                    h(
                      'div',
                      { style: { fontSize: '12px', color: 'var(--dsw-alias-label-primary)', marginTop: '6px', lineHeight: 1.45 } },
                      `Scenario: "${reg.scenario?.prompt}"`
                    ),
                    h(
                      'div',
                      { style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)', marginTop: '4px' } },
                      `Expected Decision: ${reg.expected_decision}`
                    ),
                    runItem &&
                      h(
                        'div',
                        {
                          style: {
                            marginTop: '6px',
                            paddingTop: '6px',
                            borderTop: '1px solid var(--dsw-alias-border-l1)',
                            fontSize: '11.5px',
                            fontFamily: 'var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace)',
                            color: 'var(--dsw-alias-label-secondary)',
                          },
                        },
                        `Actual Retrieved: [${runItem.stage1.retrieved_ids.join(', ')}] | Actual Verdict: ${runItem.stage1.actual_verdict.toUpperCase()} | Winner: ${runItem.stage1.actual_winner}`
                      )
                  )
                })
              )
            ),

          // TAB 5: GUIDE & TUTORIALS (bundled README / user guide / tutorials,
          // served by GET /api/tacit/docs and rendered in-panel)
          activeTab === 'guide' &&
            h(
              'div',
              { style: { display: 'flex', gap: '18px', alignItems: 'flex-start' } },
              // Left rail: bundled doc selector
              h(
                'div',
                {
                  style: {
                    width: '212px',
                    flexShrink: 0,
                    position: 'sticky',
                    top: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  },
                },
                h(
                  'div',
                  {
                    style: {
                      fontSize: '11px',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      letterSpacing: '0.07em',
                      color: 'var(--dsw-alias-label-tertiary)',
                      marginBottom: '2px',
                    },
                  },
                  'Bundled Docs'
                ),
                (docsList || []).map((doc) =>
                  h(
                    'button',
                    {
                      key: doc.id,
                      type: 'button',
                      onClick: () => openDoc(doc.id),
                      style: {
                        textAlign: 'left',
                        padding: '9px 12px',
                        borderRadius: 'var(--dsw-radius-sm, 8px)',
                        border:
                          activeDoc && activeDoc.id === doc.id
                            ? '1px solid color-mix(in srgb, var(--tacit-accent) 42%, transparent)'
                            : '1px solid var(--dsw-alias-border-l1)',
                        background:
                          activeDoc && activeDoc.id === doc.id
                            ? 'color-mix(in srgb, var(--tacit-accent) 13%, transparent)'
                            : 'var(--dsw-alias-bg-layer-1)',
                        color:
                          activeDoc && activeDoc.id === doc.id
                            ? 'var(--tacit-accent-strong)'
                            : 'var(--dsw-alias-label-primary)',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '2px',
                      },
                    },
                    h('div', { style: { fontSize: '12.5px', fontWeight: 600 } }, doc.title),
                    h(
                      'div',
                      { style: { fontSize: '10.5px', color: 'var(--dsw-alias-label-tertiary)' } },
                      `${doc.id} · ${(doc.size / 1024).toFixed(1)} KB`
                    )
                  )
                ),
                docsList === null &&
                  h(
                    'div',
                    { style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)' } },
                    'Loading docs…'
                  ),
                docsList &&
                  docsList.length === 0 &&
                  h(
                    'div',
                    { style: { fontSize: '12px', color: 'var(--dsw-alias-label-tertiary)' } },
                    'No bundled docs found in plugin/docs/.'
                  )
              ),
              // Right pane: rendered doc content
              h(
                'div',
                { style: { flex: 1, minWidth: 0 } },
                activeDoc
                  ? h(
                      'div',
                      null,
                      h(
                        'div',
                        {
                          style: {
                            marginBottom: '10px',
                            display: 'flex',
                            alignItems: 'baseline',
                            gap: '10px',
                            borderBottom: '1px solid var(--dsw-alias-border-l1)',
                            paddingBottom: '10px',
                          },
                        },
                        h(
                          'div',
                          { style: { fontSize: '15px', fontWeight: 700, color: 'var(--dsw-alias-label-primary)' } },
                          activeDoc.title
                        ),
                        h(
                          'div',
                          { style: { fontSize: '11px', color: 'var(--dsw-alias-label-tertiary)' } },
                          activeDoc.id
                        )
                      ),
                      h(MarkdownDoc, { content: activeDoc.content })
                    )
                  : docLoading
                    ? h(
                        'div',
                        {
                          style: {
                            padding: '24px 0',
                            color: 'var(--dsw-alias-label-secondary)',
                            fontSize: '12.5px',
                          },
                        },
                        'Loading document…'
                      )
                    : h(
                        'div',
                        {
                          style: {
                            padding: '28px 4px',
                            color: 'var(--dsw-alias-label-secondary)',
                            fontSize: '12.5px',
                            lineHeight: 1.7,
                            maxWidth: '560px',
                          },
                        },
                        h(
                          'div',
                          {
                            style: {
                              fontWeight: 600,
                              marginBottom: '6px',
                              color: 'var(--dsw-alias-label-primary)',
                            },
                          },
                          'Guide & Tutorials'
                        ),
                        'Select a bundled document on the left to read it here — the repository README (overview & quick start), the full User Guide (YAML schemas, storage hierarchy, agent tools, gates, HTTP API), and 7 hands-on Tutorials. Rendering follows your DSH light/dark theme automatically.'
                      )
              )
            ),
        )
      )
    }

    return {
      apply(ctx) {
        // Mount the scoped `--tacit-*` theme tokens once. Light values are the
        // CSS defaults; `body[data-ds-dark-theme] .tacit-scope` overrides them
        // when the host flips appearance — pure CSS, no re-render, no JS theme
        // subscription needed. Removed from <head> on plugin dispose.
        ctx.effect(() => {
          const tag = document.createElement('style')
          tag.dataset.plugin = '@local/dsh-tacit-knowledge'
          tag.dataset.pluginCss = '@local/dsh-tacit-knowledge/tacit-theme'
          tag.textContent = TACIT_THEME_CSS
          document.head.appendChild(tag)
          return () => {
            tag.remove()
          }
        }, 'tacit-knowledge: scoped theme tokens')

        // DSH locale service (dsh-client-locale) API: register / subscribe /
        // getSnapshot / bind — there is no `locale.t`. Flat dictionaries keyed
        // "section.key"; keep in sync with locale/en.json and locale/zh.json.
        const NS = '@local/dsh-tacit-knowledge'
        const DICTS = {
          en: {
            'meta.title': 'Tacit knowledge studio',
            'meta.description':
              'Extract, evaluate, and inject operator tacit knowledge (Decision Policies across Layers 1-5 and Perceptual Lenses) into DeepSeek Harness agents.',
            'entry.label': 'Tacit Studio',
            'header.label': 'Tacit Knowledge',
          },
          zh: {
            'meta.title': '隐性知识工作台',
            'meta.description':
              '提取、评估并向 DeepSeek Harness 智能体注入专家隐性知识（五层决策策略与诊断感知透镜）。',
            'entry.label': '隐性知识',
            'header.label': '隐性知识',
          },
        }

        ctx.inject(['slots', 'locale'], (slotCtx) => {
          const { slots, locale } = slotCtx

          // Register the dictionaries so labels follow the active UI language.
          // A failed registration (duplicate on hot reload, older service
          // shape) must never break activation: t() falls back to DICTS.
          try {
            ctx.effect(() => locale.register(NS, DICTS), 'tacit-knowledge: dictionaries')
          } catch {
            /* already registered or service shape differs */
          }

          // Translate via locale.bind(ns), the supported API. This must never
          // throw: label callbacks run inside the required ui-sidebar entry's
          // syncPanels during web boot, and one throw kills the whole boot.
          const t = (key) => {
            try {
              const bound = typeof locale.bind === 'function' ? locale.bind(NS) : null
              if (typeof bound === 'function') {
                const text = bound(key)
                if (typeof text === 'string' && text !== '' && text !== key) return text
              }
            } catch {
              /* fall through to the built-in tables */
            }
            let active = ''
            try {
              active = String(locale.getSnapshot?.().active ?? '').toLowerCase()
            } catch {
              /* keep en */
            }
            const table = active.startsWith('zh') ? DICTS.zh : DICTS.en
            return table[key] ?? DICTS.en[key] ?? key
          }

          // 1. Register Left Rail Sidebar Entry (`sidebar.panellist`)
          slots.inject('sidebar.panellist', () =>
            slots.register(
              {
                name: 'sidebar.panellist',
                id: 'tacit-studio',
                order: 125,
                label: () => t('entry.label'),
              },
              () => h(TacitPrismIcon, { size: 18 })
            )
          )

          // 2. Register Main Keyed Panel (`main:tacit-studio`)
          slots.inject('main', () =>
            slots.register(
              {
                name: 'main',
                key: 'tacit-studio',
              },
              TacitKnowledgeStudio
            )
          )

          // 3. Register Chat Header Compact Status/Inbox Pill (`conversation.session.header.utilities`)
          slots.inject('conversation.session.header.utilities', () =>
            slots.register(
              {
                name: 'conversation.session.header.utilities',
                id: 'tacit-header-pill',
                order: -7,
                label: () => t('header.label'),
              },
              (props) => h(TacitHeaderPill, { ...props, layout: slotCtx.layout })
            )
          )
        })
      },
    }
  },
})
