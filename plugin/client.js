/**
 * @local/dsh-tacit-knowledge — Web Client Module
 *
 * Registers two surfaces:
 * 1. Left Rail Navigation (`sidebar.panellist` + `main:tacit-studio`):
 *    Full-width Tacit Knowledge Studio with 4 tabs:
 *      - Tab 1: Candidate Inbox (Approve / Edit / Reject live candidates)
 *      - Tab 2: 5-Layer Knowledge Explorer & Editor (DecisionPolicies L1-L5 + PerceptualLenses + 1-click Promote to Regression)
 *      - Tab 3: Active Turn Inspector & Policy Simulator (live turn injections, gate traces, and interactive simulator)
 *      - Tab 4: Preference Regression Suite Runner (Stage 1 instant 0-token & Stage 2 full rubric evaluation)
 * 2. Chat Session Header Pill (`conversation.session.header.utilities`):
 *    Compact badge showing active policy/lens count & pending candidate inbox count, with 1-click jump to Tacit Studio.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-tacit-knowledge',
  factory: (require) => {
    const React = require('react')
    const { useState, useEffect, useCallback, useMemo } = React
    const h = React.createElement

    const LAYER_META = {
      1: { name: 'L1 · Values & Principles', color: '#6366f1', bg: 'rgba(99, 102, 241, 0.12)' },
      2: { name: 'L2 · Heuristics & Judgment', color: '#0ea5e9', bg: 'rgba(14, 165, 233, 0.12)' },
      3: { name: 'L3 · Boundaries & Taboos', color: '#ef4444', bg: 'rgba(239, 68, 68, 0.12)' },
      4: { name: 'L4 · Contextual Conventions', color: '#10b981', bg: 'rgba(16, 185, 129, 0.12)' },
      5: { name: 'L5 · Intentional Ambiguity', color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.12)' },
    }

    const STRENGTH_COLORS = {
      mandatory: { fg: '#ef4444', bg: 'rgba(239, 68, 68, 0.14)', border: 'rgba(239, 68, 68, 0.35)' },
      strong: { fg: '#6366f1', bg: 'rgba(99, 102, 241, 0.14)', border: 'rgba(99, 102, 241, 0.35)' },
      default: { fg: '#0ea5e9', bg: 'rgba(14, 165, 233, 0.14)', border: 'rgba(14, 165, 233, 0.35)' },
      advisory: { fg: '#64748b', bg: 'rgba(100, 116, 139, 0.14)', border: 'rgba(100, 116, 139, 0.35)' },
    }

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
              color: '#14b8a6',
              background: 'rgba(20, 184, 166, 0.14)',
              border: '1px solid rgba(20, 184, 166, 0.35)',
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
            border: '1px solid var(--border-subtle, rgba(148,163,184,0.28))',
            background: 'var(--surface-secondary, rgba(99,102,241,0.08))',
            color: 'var(--text-primary, inherit)',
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
                background: 'rgba(20, 184, 166, 0.18)',
                color: '#14b8a6',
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
                background: 'rgba(245, 158, 11, 0.2)',
                color: '#f59e0b',
              },
            },
            `${pending} inbox`
          )
      )
    }

    // Main 4-Tab Tacit Knowledge Studio Panel
    function TacitKnowledgeStudio() {
      const [activeTab, setActiveTab] = useState('explorer') // 'inbox' | 'explorer' | 'inspector' | 'regressions'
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

      // Interview Helper modal state
      const [showInterviewModal, setShowInterviewModal] = useState(false)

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
          { style: { padding: '32px', color: 'var(--text-secondary, #94a3b8)' } },
          'Loading Tacit Knowledge Studio...'
        )
      }

      const counts = overview?.counts || { policies: 0, lenses: 0, candidates: 0, regressions: 0 }

      return h(
        'div',
        {
          style: {
            display: 'flex',
            flexDirection: 'column',
            height: '100%',
            width: '100%',
            overflow: 'hidden',
            background: 'var(--surface-primary, #0f172a)',
            color: 'var(--text-primary, #f8fafc)',
            fontFamily: 'var(--font-sans, system-ui, -apple-system, sans-serif)',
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
              borderBottom: '1px solid var(--border-subtle, rgba(148,163,184,0.18))',
              background: 'var(--surface-secondary, rgba(30,41,59,0.55))',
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
                  background: 'linear-gradient(135deg, rgba(99,102,241,0.22), rgba(20,184,166,0.22))',
                  color: '#818cf8',
                  border: '1px solid rgba(99,102,241,0.35)',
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
                      background: 'rgba(148,163,184,0.14)',
                      color: 'var(--text-secondary, #94a3b8)',
                    },
                  },
                  overview?.globalRoot || '~/.dsh/tacit'
                )
              ),
              h(
                'div',
                { style: { fontSize: '12px', color: 'var(--text-secondary, #94a3b8)', marginTop: '2px' } },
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
                  border: '1px solid rgba(99,102,241,0.45)',
                  background: 'rgba(99,102,241,0.16)',
                  color: '#818cf8',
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
                  border: '1px solid var(--border-subtle, rgba(148,163,184,0.25))',
                  background: 'transparent',
                  color: 'var(--text-primary, inherit)',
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
                    ? 'rgba(239,68,68,0.18)'
                    : notice.kind === 'success'
                      ? 'rgba(16,185,129,0.18)'
                      : 'rgba(99,102,241,0.18)',
                color:
                  notice.kind === 'error' ? '#fca5a5' : notice.kind === 'success' ? '#6ee7b7' : '#c7d2fe',
                borderBottom: '1px solid rgba(148,163,184,0.15)',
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
                background: 'rgba(99,102,241,0.09)',
                borderBottom: '1px solid rgba(99,102,241,0.28)',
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
                  border: '1px solid rgba(148,163,184,0.3)',
                  background: 'transparent',
                  color: 'inherit',
                  fontSize: '11.5px',
                  cursor: 'pointer',
                },
              },
              'Close'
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
              borderBottom: '1px solid var(--border-subtle, rgba(148,163,184,0.18))',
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
                      ? '1px solid rgba(99,102,241,0.5)'
                      : '1px solid transparent',
                  background:
                    activeTab === tab.id
                      ? 'rgba(99,102,241,0.18)'
                      : 'transparent',
                  color:
                    activeTab === tab.id
                      ? '#a5b4fc'
                      : tab.highlight
                        ? '#fbbf24'
                        : 'var(--text-secondary, #94a3b8)',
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
                    borderRight: '1px solid var(--border-subtle, rgba(148,163,184,0.16))',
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
                    border: '1px solid var(--border-subtle, rgba(148,163,184,0.28))',
                    background: 'rgba(15,23,42,0.5)',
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
                          border: '1px solid rgba(148,163,184,0.22)',
                          background: filterKind === btn.k ? 'rgba(99,102,241,0.2)' : 'transparent',
                          color: filterKind === btn.k ? '#a5b4fc' : 'inherit',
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
                            border: '1px solid rgba(148,163,184,0.18)',
                            background: filterLayer === l ? 'rgba(14,165,233,0.2)' : 'transparent',
                            color: filterLayer === l ? '#7dd3fc' : 'var(--text-secondary, #94a3b8)',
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
                            ? '1px solid rgba(99,102,241,0.55)'
                            : '1px solid var(--border-subtle, rgba(148,163,184,0.16))',
                          background: isSelected
                            ? 'rgba(99,102,241,0.13)'
                            : 'rgba(30,41,59,0.4)',
                          cursor: 'pointer',
                        },
                      },
                      h(
                        'div',
                        {
                          style: {
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '6px',
                            marginBottom: '5px',
                          },
                        },
                        h(LayerBadge, { layer: item.layer, kind: item.kind }),
                        h(StrengthBadge, { strength: item.strength })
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
                            color: 'var(--text-secondary, #94a3b8)',
                            marginTop: '4px',
                            fontFamily: 'var(--font-mono, monospace)',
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
                  ? h('div', { style: { color: '#94a3b8' } }, 'Select a Decision Policy or Perceptual Lens to inspect.')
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
                            borderBottom: '1px solid rgba(148,163,184,0.16)',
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
                              { style: { fontSize: '11.5px', color: '#94a3b8' } },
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
                                color: '#94a3b8',
                                marginTop: '4px',
                                fontFamily: 'var(--font-mono, monospace)',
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
                                border: '1px solid rgba(20,184,166,0.45)',
                                background: 'rgba(20,184,166,0.14)',
                                color: '#2dd4bf',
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
                                border: '1px solid rgba(148,163,184,0.3)',
                                background: 'transparent',
                                color: 'inherit',
                                fontSize: '11.5px',
                                cursor: 'pointer',
                              },
                            },
                            editMode ? 'Cancel Edit' : 'Edit Schema'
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
                                border: '1px solid rgba(99,102,241,0.4)',
                                background: 'rgba(15,23,42,0.8)',
                                color: '#e2e8f0',
                                fontFamily: 'var(--font-mono, monospace)',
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
                                    background: '#6366f1',
                                    color: '#fff',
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
                                    background: 'rgba(20,184,166,0.08)',
                                    border: '1px solid rgba(20,184,166,0.25)',
                                  },
                                },
                                h(
                                  'div',
                                  { style: { fontSize: '12px', fontWeight: 700, color: '#2dd4bf', marginBottom: '8px' } },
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
                                      { style: { color: '#94a3b8' } },
                                      `Where to look: ${cue.where_to_look}`
                                    ),
                                    h(
                                      'div',
                                      { style: { color: '#5eead4' } },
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
                                      background: 'rgba(239,68,68,0.08)',
                                      border: '1px solid rgba(239,68,68,0.25)',
                                    },
                                  },
                                  h(
                                    'div',
                                    { style: { fontSize: '12px', fontWeight: 700, color: '#f87171', marginBottom: '8px' } },
                                    'IMPLAUSIBLE STORIES TO REJECT (Red Herrings)'
                                  ),
                                  selectedItem.implausible_stories.map((st, idx) =>
                                    h(
                                      'div',
                                      { key: idx, style: { fontSize: '12.5px', lineHeight: 1.5, marginBottom: '8px' } },
                                      h('div', { style: { fontWeight: 600 } }, `Red Herring: ${st.claim}`),
                                      h('div', { style: { color: '#fca5a5' } }, `Disproved by: ${st.contradicting_evidence}`),
                                      h('div', { style: { color: '#cbd5e1' } }, `Correction: ${st.correction}`)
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
                                      background: 'rgba(30,41,59,0.5)',
                                      border: '1px solid rgba(148,163,184,0.18)',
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
                                    background: 'rgba(99,102,241,0.08)',
                                    border: '1px solid rgba(99,102,241,0.24)',
                                  },
                                },
                                h('div', { style: { fontSize: '11.5px', fontWeight: 700, color: '#818cf8' } }, 'INTENT'),
                                h('div', { style: { fontSize: '13px', marginTop: '4px', lineHeight: 1.5 } }, selectedItem.intent),
                                h(
                                  'div',
                                  { style: { fontSize: '11.5px', fontWeight: 700, color: '#818cf8', marginTop: '10px' } },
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
                                        background: 'rgba(239,68,68,0.08)',
                                        border: '1px solid rgba(239,68,68,0.22)',
                                      },
                                    },
                                    h(
                                      'div',
                                      { style: { fontSize: '11.5px', fontWeight: 700, color: '#f87171', marginBottom: '6px' } },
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
                                        background: 'rgba(16,185,129,0.08)',
                                        border: '1px solid rgba(16,185,129,0.22)',
                                      },
                                    },
                                    h(
                                      'div',
                                      { style: { fontSize: '11.5px', fontWeight: 700, color: '#34d399', marginBottom: '6px' } },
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
                                      background: 'rgba(245,158,11,0.08)',
                                      border: '1px solid rgba(245,158,11,0.25)',
                                    },
                                  },
                                  h(
                                    'div',
                                    { style: { fontSize: '11.5px', fontWeight: 700, color: '#fbbf24', marginBottom: '6px' } },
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
                                      { style: { fontSize: '12px', color: '#fde68a', marginTop: '4px' } },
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
                                    background: 'rgba(30,41,59,0.45)',
                                    border: '1px solid rgba(148,163,184,0.16)',
                                    fontSize: '12px',
                                  },
                                },
                                h(
                                  'div',
                                  { style: { fontWeight: 700, marginBottom: '5px', color: '#94a3b8' } },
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
                                  { style: { marginTop: '3px', color: '#64748b' } },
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
                        border: '1px dashed rgba(148,163,184,0.25)',
                        color: '#94a3b8',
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
                          border: '1px solid rgba(245,158,11,0.35)',
                          background: 'rgba(30,41,59,0.55)',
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
                                background: '#10b981',
                                color: '#fff',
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
                                border: '1px solid rgba(239,68,68,0.4)',
                                background: 'rgba(239,68,68,0.12)',
                                color: '#f87171',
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
                              background: 'rgba(15,23,42,0.55)',
                              fontSize: '11.5px',
                              color: '#94a3b8',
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
                    border: '1px solid rgba(148,163,184,0.2)',
                    background: 'rgba(30,41,59,0.45)',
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
                  { style: { fontSize: '12px', color: '#94a3b8' } },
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
                    border: '1px solid rgba(148,163,184,0.28)',
                    background: 'rgba(15,23,42,0.65)',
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
                      border: '1px solid rgba(148,163,184,0.25)',
                      background: 'rgba(15,23,42,0.65)',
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
                      border: '1px solid rgba(148,163,184,0.25)',
                      background: 'rgba(15,23,42,0.65)',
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
                      background: '#6366f1',
                      color: '#fff',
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
                        background: 'rgba(15,23,42,0.75)',
                        border: '1px solid rgba(99,102,241,0.35)',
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
                    h('div', { style: { color: '#cbd5e1' } }, simResult.evaluated.explanation),
                    (simResult.evaluated.resolution_trace || []).map((r) =>
                      h(
                        'div',
                        { key: r.id, style: { fontFamily: 'var(--font-mono, monospace)', color: '#94a3b8' } },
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
                    border: '1px solid rgba(148,163,184,0.2)',
                    background: 'rgba(30,41,59,0.45)',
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
                      { style: { fontSize: '12px', color: '#94a3b8' } },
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
                            background: 'rgba(15,23,42,0.55)',
                            border: '1px solid rgba(148,163,184,0.14)',
                            fontSize: '12px',
                          },
                        },
                        h(
                          'div',
                          { style: { display: 'flex', justifyContent: 'space-between', fontWeight: 600 } },
                          h('span', { style: { color: '#818cf8' } }, act.type),
                          h('span', { style: { color: '#64748b', fontSize: '11px' } }, act.timestamp)
                        ),
                        act.matchedIds &&
                          h(
                            'div',
                            { style: { marginTop: '4px', fontFamily: 'var(--font-mono, monospace)' } },
                            `Matched: ${act.matchedIds.join(', ')}`
                          ),
                        act.explanation &&
                          h('div', { style: { marginTop: '4px', color: '#cbd5e1' } }, act.explanation),
                        act.reason &&
                          h('div', { style: { marginTop: '4px', color: '#fca5a5' } }, act.reason)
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
                    background: 'rgba(30,41,59,0.5)',
                    border: '1px solid rgba(148,163,184,0.18)',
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
                    { style: { fontSize: '12px', color: '#94a3b8', marginTop: '2px' } },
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
                        background: '#10b981',
                        color: '#fff',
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
                        border: '1px solid rgba(99,102,241,0.45)',
                        background: 'rgba(99,102,241,0.16)',
                        color: '#a5b4fc',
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
                        regReport.failed === 0 ? 'rgba(16,185,129,0.14)' : 'rgba(239,68,68,0.14)',
                      border:
                        regReport.failed === 0
                          ? '1px solid rgba(16,185,129,0.35)'
                          : '1px solid rgba(239,68,68,0.35)',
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
                            ? '1px solid rgba(16,185,129,0.4)'
                            : '1px solid rgba(239,68,68,0.45)'
                          : '1px solid rgba(148,163,184,0.18)',
                        background: 'rgba(30,41,59,0.45)',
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
                                  ? 'rgba(16,185,129,0.2)'
                                  : 'rgba(239,68,68,0.2)',
                                color: runItem.passed ? '#34d399' : '#f87171',
                              },
                            },
                            runItem.passed ? 'PASS' : 'FAIL'
                          ),
                        h('span', { style: { fontSize: '13.5px', fontWeight: 600 } }, reg.title),
                        h(
                          'span',
                          { style: { fontSize: '11px', color: '#64748b', fontFamily: 'var(--font-mono, monospace)' } },
                          reg.id
                        )
                      ),
                      h(
                        'span',
                        { style: { fontSize: '11.5px', color: '#94a3b8' } },
                        `Expected verdict: ${(reg.expected_evaluation?.verdict || 'allow').toUpperCase()} · Must retrieve: ${(
                          reg.expected_retrieval?.must_include || []
                        ).join(', ')}`
                      )
                    ),
                    h(
                      'div',
                      { style: { fontSize: '12px', color: '#cbd5e1', marginTop: '6px', lineHeight: 1.45 } },
                      `Scenario: "${reg.scenario?.prompt}"`
                    ),
                    h(
                      'div',
                      { style: { fontSize: '12px', color: '#94a3b8', marginTop: '4px' } },
                      `Expected Decision: ${reg.expected_decision}`
                    ),
                    runItem &&
                      h(
                        'div',
                        {
                          style: {
                            marginTop: '6px',
                            paddingTop: '6px',
                            borderTop: '1px solid rgba(148,163,184,0.14)',
                            fontSize: '11.5px',
                            fontFamily: 'var(--font-mono, monospace)',
                            color: '#94a3b8',
                          },
                        },
                        `Actual Retrieved: [${runItem.stage1.retrieved_ids.join(', ')}] | Actual Verdict: ${runItem.stage1.actual_verdict.toUpperCase()} | Winner: ${runItem.stage1.actual_winner}`
                      )
                  )
                })
              )
            )
        )
      )
    }

    return {
      apply(ctx) {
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
