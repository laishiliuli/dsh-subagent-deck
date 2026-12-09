/**
 * dsh-subagent-deck · 客户端半边
 *
 * 在会话右侧栏的「开始」页注册子代理卡片，点击后在右栏渲染面板：
 *   - 列出当前会话的全部子代理（递归目录，带运行状态）；
 *   - 手动新建一个可继续子代理（本地 spawn / fork 后端）；
 *   - 查看子代理最近对话、继续发消息（Queue / Steer）、中断；
 *   - 一键在会话区打开子代理对话。
 *
 * 所有数据来自宿主半边 `/api/dsh-subagent-deck`，面板本身不持有模型上下文。
 */
window.__ModuleLoader__.load({
  id: 'dsh-subagent-deck',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement

    const NS = 'dsh-subagent-deck'
    const APP_ID = 'dsh-subagent-deck'
    const API = '/api/dsh-subagent-deck'
    const PANEL_ID = 'subagent-deck'
    const POLL_MS = 2500

    /* ---------------------------------------------------------------- 样式 */

    const css = `
.dsd-draft-composer{flex:0 0 auto;margin:12px 14px 18px;border-radius:22px!important}.dsd-draft-composer .dsd-textarea{border:0;background:transparent;min-height:96px}.dsd-draft-composer .dsd-select{border:0;background:transparent;max-width:240px}.dsd-draft-composer .dsd-card-head{display:none}
.dsd-panel{display:flex;flex-direction:column;flex:1 1 auto;width:100%;height:100%;min-width:0;min-height:0;box-sizing:border-box;padding:0;container-type:inline-size;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px}
.dsd-head{display:flex;align-items:center;gap:8px;flex:0 0 auto;min-height:48px;padding:8px 14px;border-bottom:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-module-platform);box-sizing:border-box}
.dsd-head-title{display:flex;align-items:center;gap:8px;font-weight:600;font-size:14px;white-space:nowrap}
.dsd-head-mark{display:grid;place-items:center;width:22px;height:22px;border-radius:6px;background:var(--dsw-alias-state-business-primary);color:#fff}
.dsd-head-sub{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary);font-size:11px}
.dsd-scroll{flex:1 1 auto;min-height:0;overflow:auto;padding:12px 14px 20px;box-sizing:border-box;display:flex;flex-direction:column;gap:12px}
.dsd-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;padding:5px 10px;font:inherit;font-size:12px;line-height:18px;white-space:nowrap;cursor:pointer;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);box-sizing:border-box}
.dsd-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.dsd-btn:disabled{cursor:default;opacity:.5}
.dsd-btn[data-variant=primary]{color:#fff;background:var(--dsw-alias-state-business-primary);border-color:transparent}
.dsd-btn[data-variant=primary]:hover:not(:disabled){filter:brightness(1.06)}
.dsd-btn[data-variant=ghost]{background:transparent;border-color:transparent;color:var(--dsw-alias-label-secondary)}
.dsd-btn[data-variant=ghost]:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsd-btn[data-variant=danger]{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 42%,transparent);background:transparent}
.dsd-btn:focus-visible,.dsd-input:focus-visible,.dsd-textarea:focus-visible,.dsd-select:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:1px}
.dsd-card{border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-module-platform);padding:12px;box-sizing:border-box;display:flex;flex-direction:column;gap:10px}
.dsd-card-head{display:flex;align-items:center;gap:8px;font-weight:600;font-size:12px;color:var(--dsw-alias-label-secondary)}
.dsd-field{display:flex;flex-direction:column;gap:4px}
.dsd-label{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary)}
.dsd-input,.dsd-textarea,.dsd-select{width:100%;box-sizing:border-box;padding:6px 9px;font:inherit;font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md)}
.dsd-textarea{min-height:72px;resize:vertical;font-family:inherit}
.dsd-select{cursor:pointer}
.dsd-rowline{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dsd-note{font-size:11px;line-height:17px;color:var(--dsw-alias-label-tertiary)}
.dsd-error{font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary);white-space:pre-wrap;word-break:break-word}
.dsd-list{display:flex;flex-direction:column;gap:6px}
.dsd-empty{padding:18px 6px;text-align:center;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
.dsd-group{display:flex;flex-direction:column;gap:6px}
.dsd-row{position:relative;display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);box-sizing:border-box}
.dsd-row:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsd-row[data-depth="1"]{margin-left:18px}
.dsd-row[data-depth="2"]{margin-left:36px}
.dsd-row[data-depth="3"]{margin-left:54px}
.dsd-dot{flex:0 0 auto;width:7px;height:7px;margin-top:7px;border-radius:50%;background:var(--dsw-alias-label-caption,var(--dsw-alias-label-tertiary))}
.dsd-dot[data-state=running]{background:var(--dsw-alias-state-business-primary);box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-business-primary) 18%,transparent)}
.dsd-dot[data-state=error]{background:var(--dsw-alias-state-error-primary)}
.dsd-dot[data-state=inactive]{background:var(--dsw-alias-label-caption,var(--dsw-alias-label-tertiary))}
.dsd-row-main{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px;cursor:pointer;background:none;border:0;padding:0;text-align:left;color:inherit;font:inherit}
.dsd-row-title{display:flex;align-items:center;gap:6px;min-width:0}
.dsd-row-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;font-size:12px}
.dsd-badge{flex:0 0 auto;padding:0 5px;font-size:10px;line-height:16px;border-radius:999px;color:var(--dsw-alias-label-tertiary);border:1px solid var(--dsw-alias-border-l2);background:transparent}
.dsd-row-sub{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary)}
.dsd-row-actions{flex:0 0 auto;display:flex;align-items:center;gap:4px}
.dsd-iconbtn{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;padding:0;border:0;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
.dsd-iconbtn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsd-iconbtn:disabled{cursor:default;opacity:.4}
.dsd-detail{margin-left:18px;padding:8px 10px;border-left:2px solid var(--dsw-alias-border-l2);display:flex;flex-direction:column;gap:8px}
.dsd-msg{font-size:11px;line-height:17px;white-space:pre-wrap;word-break:break-word;padding:6px 8px;border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-module-platform)}
.dsd-msg[data-role=assistant]{border-left:2px solid var(--dsw-alias-state-business-primary)}
.dsd-msg[data-role=user]{border-left:2px solid var(--dsw-alias-border-l3,var(--dsw-alias-border-l2));color:var(--dsw-alias-label-secondary)}
.dsd-msg-head{display:flex;align-items:center;gap:6px;margin-bottom:3px;font-size:10px;color:var(--dsw-alias-label-tertiary)}
.dsd-reply{display:flex;flex-direction:column;gap:6px}
.dsd-reply-row{display:flex;align-items:center;gap:8px}
.dsd-spacer{flex:1 1 auto}
.dsd-spin{display:inline-block;width:12px;height:12px;border:2px solid var(--dsw-alias-border-l2);border-top-color:var(--dsw-alias-state-business-primary);border-radius:50%;animation:dsd-spin .8s linear infinite}
@container (max-width:420px){.dsd-head{flex-wrap:wrap;padding:8px 10px;gap:6px}.dsd-head-sub{flex-basis:calc(100% - 100px)}.dsd-scroll{padding:10px}.dsd-detail{margin-left:0}.dsd-row[data-depth]{margin-left:0}}
[data-dsd-native-draft] button[aria-label^="访问模式"]{display:none}
.dsd-draft-directory{padding:10px 14px;font-size:12px;opacity:.65;flex:0 0 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsd-context-toggle{display:inline-flex;align-items:center;padding:2px;gap:2px;border-radius:8px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.12));font-size:12px}
.dsd-context-toggle button{font:inherit;color:inherit;border:0;background:transparent;padding:3px 7px;border-radius:6px;cursor:pointer;opacity:.6;transition:background .12s,opacity .12s}
.dsd-context-toggle button[aria-pressed=true]{background:var(--dsw-alias-bg-module-platform,rgba(128,128,128,.23));opacity:1;box-shadow:0 1px 3px #0002}
.dsd-context-toggle button:hover{opacity:1}.dsd-context-toggle button:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#78a7ff);outline-offset:1px}.dsd-context-toggle button:disabled{cursor:default;opacity:.35}
@keyframes dsd-spin{to{transform:rotate(360deg)}}
.dsd-kbd{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10px;padding:0 4px;border:1px solid var(--dsw-alias-border-l2);border-radius:4px;color:var(--dsw-alias-label-tertiary)}
`

    function installStyles() {
      if (typeof document === 'undefined') return
      if (document.querySelector('style[data-dsh-subagent-deck-style]')) return
      const tag = document.createElement('style')
      tag.setAttribute('data-dsh-subagent-deck-style', '1')
      tag.textContent = css
      document.head.appendChild(tag)
      return () => tag.remove()
    }

    /* ------------------------------------------------------------ 宿主调用 */

    async function callHost(op, payload) {
      const response = await fetch(`${API}/${op}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-subagent-deck': '1' },
        body: JSON.stringify(payload || {}),
      })
      let body = {}
      try {
        body = await response.json()
      } catch {
        /* 非 JSON 响应按 HTTP 错误处理 */
      }
      if (!response.ok || body.ok === false) {
        throw new Error(body.error || `工作台请求失败（HTTP ${response.status}）`)
      }
      return body
    }

    function formatClock(value) {
      const time = typeof value === 'number' ? value : Number(value)
      if (!Number.isFinite(time) || time <= 0) return ''
      try {
        return new Date(time).toLocaleTimeString('zh-CN', { hour12: false })
      } catch {
        return ''
      }
    }

    function shortId(id) {
      const text = String(id || '')
      return text.length > 14 ? `${text.slice(0, 8)}…${text.slice(-4)}` : text
    }

    function stopReasonText(status) {
      switch (status) {
        case 'completed':
          return '已完成'
        case 'error':
          return '失败'
        case 'aborted':
          return '已中止'
        case 'max-tokens':
          return '超出输出上限'
        case 'refusal':
          return '被拒绝'
        default:
          return status || '空闲'
      }
    }

    /* ---------------------------------------------------------------- 图标 */

    function DeckIcon({ size = 16 }) {
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 16 16',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.4,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
        },
        h('circle', { cx: 8, cy: 3.1, r: 1.9 }),
        h('circle', { cx: 3.6, cy: 12.4, r: 1.9 }),
        h('circle', { cx: 12.4, cy: 12.4, r: 1.9 }),
        h('path', { d: 'M8 5v3.4M3.6 10.5V8.4h8.8v2.1' }),
      )
    }

    function SidebarIcon(owner) {
      return h(DeckIcon, { size: owner?.size ?? 16 })
    }

    /* ---------------------------------------------------------------- 面板 */

    function createPanel(services) {
      function SubagentDeckPanel(props) {
        // `__initial` 仅供离屏自检注入首屏快照，正常槽位渲染不会传它。
        const initial = props && typeof props === 'object' ? props.__initial : undefined
        const sessionId = props.sessionId || initial?.sessionId || null
        const sessionRef = React.useRef(sessionId)
        sessionRef.current = sessionId
        const expandedRef = React.useRef('')
        const [snapshot, setSnapshot] = React.useState(initial?.snapshot || null)
        const [loading, setLoading] = React.useState(false)
        const [busy, setBusy] = React.useState('')
        const [error, setError] = React.useState('')
        const [formOpen, setFormOpen] = React.useState(Boolean(sessionId) && !initial?.history)
        const [form, setForm] = React.useState({ prompt: '', provider: 'spawn' })
        const [expanded, setExpanded] = React.useState('')
        const [detail, setDetail] = React.useState(null)
        const [detailLoading, setDetailLoading] = React.useState(false)
        const [reply, setReply] = React.useState('')
        const [delivery, setDelivery] = React.useState('queue')
        const createPendingRef = React.useRef(false)
        const aliveRef = React.useRef(true)

        React.useEffect(() => {
          aliveRef.current = true
          return () => {
            aliveRef.current = false
          }
        }, [])

        const refresh = React.useCallback(
          async (silent) => {
            const id = sessionId
            if (!id) {
              setSnapshot(null)
              if (!silent) setLoading(false)
              return
            }
            if (!silent) setLoading(true)
            try {
              const body = await callHost('state', { sessionId: id, force: !silent })
              if (!aliveRef.current || sessionRef.current !== sessionId) return
              setSnapshot(body)
              setError(body.ok === false ? String(body.error || '读取失败') : '')
            } catch (cause) {
              if (!aliveRef.current || sessionRef.current !== sessionId) return
              setError(String(cause?.message || cause))
            } finally {
              if (!silent && aliveRef.current) setLoading(false)
            }
          },
          [sessionId],
        )

        React.useEffect(() => {
          if (!sessionId) {
            setSnapshot(null)
            return undefined
          }
          let stopped = false
          let timer
          const tick = () => {
            if (stopped) return
            refresh(Boolean(snapshot)).finally(() => {
              if (!stopped) timer = setTimeout(tick, POLL_MS)
            })
          }
          setSnapshot(null)
          setExpanded('')
          setDetail(null)
          setError('')
          setReply('')
          setLoading(true)
          tick()
          return () => {
            stopped = true
            if (timer) clearTimeout(timer)
          }
          // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [sessionId])

        const agents = Array.isArray(snapshot?.agents) ? snapshot.agents : []
        const providers = Array.isArray(snapshot?.providers) ? snapshot.providers : []
        const continuable = providers.filter((item) => item.continuable)
        const parentLive = snapshot?.parent?.live === true
        const runningCount = agents.filter((item) => item.activity === 'running').length

        React.useEffect(() => {
          if (!continuable.length) return
          if (continuable.some((item) => item.name === form.provider)) return
          const fallback = continuable.find((item) => item.name === 'spawn') || continuable[0]
          setForm((current) => ({ ...current, provider: fallback.name }))
        }, [snapshot])

        const openConversation = (address) => {
          services.sidebarRight.openResource('dsh-resource://subagentchat/session/' + encodeURIComponent(address.childId) + '?' + new URLSearchParams({ parent: address.parentId, mode: address.mode }))
        }
        const openChild = (childId) => {
          const item = agents.find((entry) => entry.id === childId)
          if (!item || !['continuable', 'one-shot'].includes(item.mode)) return
          openConversation({ childId, parentId: item.parentId, mode: item.mode })
        }

        const submitCreate = async () => {
          if (!sessionId || createPendingRef.current || !form.prompt.trim()) return
          createPendingRef.current = true
          setBusy('create')
          setError('')
          try {
            const created = await callHost('create', {
              sessionId,
              
              prompt: form.prompt,
              provider: form.provider,
            })
            if (!aliveRef.current || sessionRef.current !== sessionId) return
            setForm({ prompt: '', provider: form.provider })
            setFormOpen(false)
            await refresh(true)
            if (created?.childId && sessionRef.current === sessionId) openConversation({ childId: created.childId, parentId: sessionId, mode: 'continuable' })
          } catch (cause) {
            setError(String(cause?.message || cause))
          } finally {
            createPendingRef.current = false
            if (aliveRef.current && sessionRef.current === sessionId) setBusy('')
          }
        }

        const toggleDetail = async (childId) => {
          if (expanded === childId) {
            expandedRef.current = ''
            setExpanded('')
            setDetail(null)
            return
          }
          expandedRef.current = childId
          setExpanded(childId)
          setDetail(null)
          setDetailLoading(true)
          try {
            const body = await callHost('detail', { sessionId, childId })
            if (!aliveRef.current || sessionRef.current !== sessionId || expandedRef.current !== childId) return
            setDetail(body)
          } catch (cause) {
            if (!aliveRef.current || sessionRef.current !== sessionId) return
            setError(String(cause?.message || cause))
          } finally {
            if (aliveRef.current) setDetailLoading(false)
          }
        }

        expandedRef.current = expanded
        React.useEffect(() => {
          if (!sessionId || !expanded) return
          let stopped = false
          let timer
          const tick = async () => {
            try {
              const body = await callHost('detail', { sessionId, childId: expanded })
              if (!stopped && sessionRef.current === sessionId && expandedRef.current === expanded) setDetail(body)
            } catch (cause) {
              if (!stopped) setError(String(cause?.message || cause))
            } finally {
              if (!stopped) timer = setTimeout(tick, POLL_MS)
            }
          }
          tick()
          return () => { stopped = true; clearTimeout(timer) }
        }, [sessionId, expanded])

        const sendReply = async () => {
          if (!sessionId || !expanded) return
          const text = reply.trim()
          if (!text) return
          setBusy('prompt')
          setError('')
          try {
            await callHost('prompt', { sessionId, childId: expanded, text, delivery, clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
            setReply('')
            await refresh(true)
            try {
              const body = await callHost('detail', { sessionId, childId: expanded, force: true })
              if (aliveRef.current) setDetail(body)
            } catch {
              /* 详情刷新失败不阻断发送结果 */
            }
          } catch (cause) {
            setError(String(cause?.message || cause))
          } finally {
            setBusy('')
          }
        }

        const interrupt = async (childId) => {
          if (!sessionId) return
          setBusy(`interrupt:${childId}`)
          setError('')
          try {
            await callHost('interrupt', { sessionId, childId })
            await refresh(true)
          } catch (cause) {
            setError(String(cause?.message || cause))
          } finally {
            setBusy('')
          }
        }

        const header = h(
          'div',
          { className: 'dsd-head' },
          h('div', { className: 'dsd-head-title' }, h('span', { className: 'dsd-head-mark' }, h(DeckIcon, { size: 14 })), '子代理台'),
          h(
            'div',
            { className: 'dsd-head-sub', title: sessionId || '' },
            sessionId ? `会话 ${shortId(sessionId)}${runningCount ? ` · ${runningCount} 个运行中` : ''}` : '未选择会话',
          ),
          h(
            'button',
            { className: 'dsd-btn', type: 'button', onClick: () => refresh(false), disabled: loading || !sessionId },
            loading ? h('span', { className: 'dsd-spin' }) : '刷新',
          ),
          h(
            'button',
            {
              className: 'dsd-btn',
              type: 'button',
              'data-variant': formOpen ? 'ghost' : 'primary',
              onClick: () => setFormOpen((open) => !open),
              disabled: !sessionId,
            },
            formOpen ? '历史子对话' : '新建子代理',
          ),
        )

        const formCard = formOpen
          ? h(
              'div',
              { className: 'dsd-card dsd-draft-composer', 'data-dsd-draft-composer': '' },
              h('div', { className: 'dsd-card-head' }, '新子对话'),
              h(
                'div',
                { className: 'dsd-field' },

                h('textarea', {
                  className: 'dsd-textarea',
                  value: form.prompt,
                  placeholder: '发消息开始子对话…',
                  'aria-label': '子对话消息',
                  onKeyDown: (event) => {
                    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && form.prompt.trim() && parentLive && continuable.length && busy !== 'create') { event.preventDefault(); submitCreate() }
                  },
                  onChange: (event) => setForm((current) => ({ ...current, prompt: event.target.value })),
                }),
              ),
              h(
                'div',
                { className: 'dsd-rowline' },
                h(
                  'div',
                  { className: 'dsd-field', style: { minWidth: 150, flex: '0 0 auto' } },

                  h(
                    'select',
                    {
                      className: 'dsd-select',
                      'aria-label': '是否继承父会话上下文',
                      title: '首条消息发送前可切换；发送后固定',
                      value: form.provider,
                      onChange: (event) => setForm((current) => ({ ...current, provider: event.target.value })),
                    },
                    continuable.length
                      ? continuable.map((item) =>
                          h('option', { key: item.name, value: item.name }, `${item.name}${item.inheritsParentContext ? ' · 继承上下文' : ' · 全新上下文'}`),
                        )
                      : h('option', { value: '' }, '没有可继续后端'),
                  ),
                ),
                h('div', { className: 'dsd-spacer' }),
                h(
                  'button',
                  {
                    className: 'dsd-btn',
                    type: 'button',
                    'data-variant': 'primary',
                    disabled: !parentLive || busy === 'create' || !form.prompt.trim() || !continuable.length,
                    onClick: submitCreate,
                  },
                  busy === 'create' ? h('span', { className: 'dsd-spin' }) : '↑',
                ),
              ),
              h(
                'div',
                { className: 'dsd-note' },
                continuable.length
                  ? '发送前选择是否继承上下文，标题会根据对话自动归纳。'
                  : '当前组合没有可继续的本地子代理后端，请检查 subagent 提供方插件。',
              ),
            )
          : null

        const renderRow = (item, index) => {
          const isOpen = expanded === item.id
          const canControl = item.mode === 'continuable' && item.parentId === sessionId
          const run = item.run
          const status = run?.status === 'error' ? 'error' : item.activity
          const subtitle = [
            item.mode,
            item.activity === 'running' ? '运行中' : run ? stopReasonText(run.status) : '空闲',
            formatClock(run?.startedAt),
          ]
            .filter(Boolean)
            .join(' · ')
          const row = h(
            'div',
            { className: 'dsd-row', key: item.id, 'data-depth': String(Math.min(item.depth || 0, 3)) },
            h('span', { className: 'dsd-dot', 'data-state': status, 'aria-hidden': 'true' }),
            h(
              'button',
              { className: 'dsd-row-main', type: 'button', disabled: !['continuable', 'one-shot'].includes(item.mode), onClick: () => openChild(item.id), title: '打开完整子对话' },
              h(
                'span',
                { className: 'dsd-row-title' },
                h('span', { className: 'dsd-row-label' }, item.label || item.id),
                h('span', { className: 'dsd-badge' }, item.mode === 'continuable' ? '可继续' : item.mode === 'one-shot' ? '一次性' : item.mode === 'external' ? '外部' : '未知'),
              ),
              h('span', { className: 'dsd-row-sub' }, subtitle),
            ),
            h(
              'div',
              { className: 'dsd-row-actions' },
              h(
                'button',
                { className: 'dsd-iconbtn', type: 'button', title: '在右侧栏打开完整对话', onClick: () => openChild(item.id) },
                '↗',
              ),
              h(
                'button',
                {
                  className: 'dsd-iconbtn',
                  type: 'button',
                  title: '中断当前回合',
                  disabled: !canControl || busy === `interrupt:${item.id}`,
                  onClick: () => interrupt(item.id),
                },
                '■',
              ),
            ),
          )

          if (!isOpen) return h('div', { className: 'dsd-group', key: item.id }, row)

          const detailBody = detailLoading && !detail
            ? h('div', { className: 'dsd-note' }, '正在读取子代理对话…')
            : detail
              ? h(
                  'div',
                  { className: 'dsd-detail' },
                  detail.title ? h('div', { className: 'dsd-note' }, `标题：${detail.title}`) : null,
                  (detail.messages || []).length
                    ? (detail.messages || []).map((message, messageIndex) =>
                        h(
                          'div',
                          {
                            className: 'dsd-msg',
                            key: `${message.seq ?? message.time ?? messageIndex}`,
                            'data-role': message.role,
                          },
                          h(
                            'div',
                            { className: 'dsd-msg-head' },
                            message.role === 'assistant' ? '子代理' : '用户',
                            formatClock(message.time) ? `· ${formatClock(message.time)}` : '',
                          ),
                          message.text,
                        ),
                      )
                    : h('div', { className: 'dsd-note' }, '这个子代理还没有可显示的消息。'),
                  h(
                    'div',
                    { className: 'dsd-reply', hidden: !canControl },
                    h('textarea', {
                      className: 'dsd-textarea',
                      style: { minHeight: 56 },
                      value: reply,
                      placeholder: '继续给这个子代理发消息…',
                      onChange: (event) => setReply(event.target.value),
                    }),
                    h(
                      'div',
                      { className: 'dsd-reply-row' },
                      h(
                        'select',
                        {
                          className: 'dsd-select',
                          style: { width: 'auto', flex: '0 0 auto' },
                          value: delivery,
                          onChange: (event) => setDelivery(event.target.value),
                        },
                        h('option', { value: 'queue' }, 'Queue · 排队'),
                        h('option', { value: 'steer' }, 'Steer · 最近一步'),
                      ),
                      h('div', { className: 'dsd-spacer' }),
                      h(
                        'button',
                        {
                          className: 'dsd-btn',
                          type: 'button',
                          'data-variant': 'primary',
                          disabled: !canControl || busy === 'prompt' || !reply.trim(),
                          onClick: sendReply,
                        },
                        busy === 'prompt' ? h('span', { className: 'dsd-spin' }) : '发送',
                      ),
                    ),
                    h(
                      'div',
                      { className: 'dsd-note' },
                      '子代理会独立执行，结果保存在它自己的会话里；点 ↗ 可以打开完整对话。',
                    ),
                  ),
                  run?.output
                    ? h(
                        'div',
                        { className: 'dsd-msg', 'data-role': 'assistant' },
                        h('div', { className: 'dsd-msg-head' }, '本次调用结果'),
                        run.output,
                      )
                    : null,
                  item.id ? h('div', { className: 'dsd-note' }, `会话 ID：${item.id}`) : null,
                )
              : null

          return h('div', { className: 'dsd-group', key: item.id }, row, detailBody)
        }

        const body = !sessionId
          ? h('div', { className: 'dsd-empty' }, '打开一个会话后，即可在这里启动和管理子代理。')
          : h(
              React.Fragment,
              null,
              h(
                'div',
                { className: 'dsd-card', style: { gap: 6 } },
                h(
                  'div',
                  { className: 'dsd-card-head' },
                  '当前会话',
                  h('span', { className: 'dsd-badge' }, parentLive ? '宿主已加载' : '未加载'),
                ),
                h('div', { className: 'dsd-note' }, '子代理拥有独立上下文与会话记录；这里启动的是可继续子代理，之后可以随时续聊。'),
                parentLive
                  ? null
                  : h('div', { className: 'dsd-note' }, '当前会话尚未在宿主中加载：先在会话里发一条消息，再回来启动子代理。'),
              ),
              error ? h('div', { className: 'dsd-error' }, error) : null,
              agents.length
                ? h('div', { className: 'dsd-list' }, agents.map(renderRow))
                : h('div', { className: 'dsd-empty' }, loading ? '正在读取子代理…' : '这个会话还没有子代理。点右上角「新建子代理」开始。'),
            )

        return h('div', { className: 'dsd-panel' }, header,
          h('div', { className: 'dsd-scroll' }, formOpen ? h('div', { className: 'dsd-empty' }, error ? h('div', { className: 'dsd-error' }, error) : '开始新的子对话', h('div', { className: 'dsd-note' }, '在下方选择上下文方式，发送第一条消息。')) : body),
          formCard)
      }

      SubagentDeckPanel.displayName = 'SubagentDeckPanel'
      return SubagentDeckPanel
    }

    function ChildModelControl({ sessionId, useSession, locked, renderSlot }) {
      const address = useSession((state) => state.subagent?.address)
      const [state, setState] = React.useState(null)
      const [error, setError] = React.useState('')
      const [busy, setBusy] = React.useState(false)
      const requestRef = React.useRef(0)
      const parentId = address?.parentSessionId
      React.useEffect(() => {
        if (!parentId || address.mode !== 'continuable') return
        let alive = true
        setState(null)
        setBusy(false)
        setError('')
        callHost('modelState', { sessionId: parentId, childId: sessionId }).then(value => { if (alive) setState(value) }, cause => { if (alive) setError(String(cause.message || cause)) })
        return () => { alive = false; requestRef.current++ }
      }, [sessionId, parentId, address?.mode])
      if (!address) return null
      if (address.mode !== 'continuable') return null
      const change = async (selection) => {
        const request = ++requestRef.current
        setBusy(true)
        setError('')
        try {
          const next = await callHost('modelSelect', { sessionId: parentId, childId: sessionId, ...selection })
          if (request === requestRef.current) setState(next)
        }
        catch (cause) { if (request === requestRef.current) setError(String(cause.message || cause)) }
        finally { if (request === requestRef.current) setBusy(false) }
      }
      const models = (state?.catalog?.groups || []).flatMap(group => group.models.map(model => ({ ...model, provider: group.id })))
      if (state?.selected && !models.some(model => model.provider === state.selected.provider && model.id === state.selected.model)) models.unshift({ provider: state.selected.provider, id: state.selected.model, name: state.selected.model })
      return h('div', { style: { display: 'flex', gap: '4px', alignItems: 'center', minWidth: 0 }, 'data-dsd-child-model': '' },
        h('select', { 'aria-label': '子对话模型', disabled: locked || busy || !state, value: JSON.stringify([state?.selected?.provider, state?.selected?.model]), onChange: event => { const [provider, model] = JSON.parse(event.target.value); change({ provider, model }) }, style: { maxWidth: '180px', color: 'inherit', background: 'transparent', border: 0 } },
          !state ? h('option', null, error ? '模型不可用' : '加载模型…') : null,
          ...models.map(model => h('option', { key: JSON.stringify([model.provider, model.id]), value: JSON.stringify([model.provider, model.id]) }, model.name || model.id))),
        state?.reasoning?.efforts?.length ? h('select', { 'aria-label': '子对话推理强度', disabled: locked || busy, value: state.selected.reasoningEffort || '', onChange: event => change({ ...state.selected, reasoningEffort: event.target.value || undefined }), style: { maxWidth: '90px', color: 'inherit', background: 'transparent', border: 0 } }, h('option', { value: '' }, '默认'), ...state.reasoning.efforts.map(effort => h('option', { key: effort.id, value: effort.id }, effort.name || effort.id))) : null,
        error ? h('span', { role: 'alert', title: error, style: { color: 'var(--dsw-alias-label-tertiary)' } }, error) : null)
    }

    // 子对话复用原生会话 header / view / composer；不另造一套消息编辑器。
    function ChildConversationViews({ renderSlot }) { return renderSlot('conversation.session', {}) }
    function FullChildConversation(props) {
      const session = props.useSession((value) => value)
      const conversation = props.useConversation((value) => value)
      const shellPhase = conversation.activeTargets.size > 0 || !session.blank && !session.awaitingFirstTurn || session.running ? 'active' : session.promptAttempted ? 'engaging' : 'blank'
      const summaryBlank = props.useSessions((state) => state.byId[props.sessionId]?.blank)
      const parentPending = session.subagent?.address.mode === 'continuable' && session.subagent.parentAvailable === undefined
      const settling = shellPhase === 'blank' && session.openState === 'loading' && summaryBlank !== true || parentPending
      const hero = shellPhase === 'blank' && (session.openState === 'open' || summaryBlank === true)
      return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }, 'data-dsd-full-conversation': '' },
        props.renderSlot('conversation.session.header', { hideChrome: false }),
        h('div', { style: { padding: '4px 12px', flex: '0 0 auto' } }, h(ChildModelControl, { ...props, locked: session.running })), 
        props.renderFactorySlot('conversation.content', { variant: 'embedded', phase: settling ? 'settling' : hero ? 'hero' : 'active', hero }, { slots: { views: ChildConversationViews } }),
      )
    }

    /* ---------------------------------------------------------------- 装配 */

    function ChildTabTitle({ useTabInfo, useSessions, useResource }) {
      const { tab } = useTabInfo()
      const resource = useResource(tab.contentId)
      const childId = resource.value?.address?.childSessionId
      const title = useSessions(state => {
        const item = state.byId[childId]
        return item?.displayTitle || item?.projectionValues?.title?.title || item?.projectionValues?.subagent?.label || '新子对话'
      })
      return h('span', { title }, title)
    }

    function NativeDraftConversation(props) {
      const session = props.useSession(state => ({ openState: state.openState }))
      const cwd = props.useSessions(state => state.byId[props.sessionId]?.cwd)
      return h('div', { className: 'dsd-draft-layout', style: { height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' } },
        h('div', { className: 'dsd-draft-input-seat', style: { flex: '0 0 auto', minHeight: 0, maxHeight: '100%', overflow: 'auto', paddingBottom: 12 } },
          h('div', { className: 'dsd-draft-directory', title: cwd || '' }, cwd ? `子对话 · ${cwd}` : '子对话 · 当前会话工作区'),
          props.renderFactorySlot('conversation.content', { variant: 'embedded', phase: session.openState === 'open' ? 'active' : 'settling', hero: false }, { slots: { views: () => null } })))
    }

    function NativeDraftPanel(props) {
      const { services, SessionProvider, sessionId: parentId } = props
      const [reference, setReference] = React.useState(null)
      const [error, setError] = React.useState('')
      React.useEffect(() => {
        setReference(null)
        setError('')
        const controller = new AbortController()
        let reference, unregister, draftId
        let dead = false
        ;(async () => {
          if (!services.conversation?.registerSubmissionHandler) throw Error('原生输入桥尚未加载，请正常重启 Desktop 后重试。')
          const result = await callHost('draft', { sessionId: parentId })
          if (dead) return
          draftId = result.draftId
          reference = services.sessions.retain(result.draftId, { source: 'sidebarChat', signal: controller.signal })
          await reference.ready
          if (dead) return
          const selection = { provider: 'spawn' }
          services.drafts.set(result.draftId, selection)
          unregister = services.conversation.registerSubmissionHandler(result.draftId, async request => {
            const activated = await callHost('draftActivate', { sessionId: parentId, draftId: result.draftId, provider: selection.provider, content: request.content, requestId: request.requestId })
            if (!dead) services.sidebarRight.openResource('dsh-resource://subagentchat/session/' + encodeURIComponent(activated.childId) + '?' + new URLSearchParams({ parent: parentId, mode: 'continuable' }))
            return { kind: 'success' }
          })
          setReference(reference)
        })().catch(cause => { if (!dead) setError(String(cause?.message || cause)) })
        return () => { dead = true; controller.abort(); unregister?.(); if (reference) { services.drafts.delete(draftId); reference.release() } }
      }, [parentId])
      if (error) return h('div', { className: 'dsd-error' }, error)
      if (!reference) return h('div', { className: 'dsd-empty' }, '正在打开子对话…')
      return h('div', { style: { height: '100%', display: 'flex', flexDirection: 'column' }, 'data-dsd-native-draft': '' }, h(SessionProvider, { session: reference }, props.renderSlot('subagent.deck.draft', {})))
    }

    function apply(ctx) {
      ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register({ name: 'sidebar.right.pane.tab.title', key: '@deepseek-ai/dsh-client-ui-subagent' }, ChildTabTitle))
      ctx.effect(() => installStyles() || (() => {}))
      ctx.slots.inject('sidebar.chat.conversation', () => ctx.slots.register({ name: 'sidebar.chat.conversation', priority: 10 }, FullChildConversation))
      // 右侧栏服务未进入 Inspect Service 目录；契约已核查当前安装包真实实现。
      ctx.inject(['sidebarRightTabs', 'sidebarRight', 'sessions', 'conversation'], (scoped) => {
        const drafts = new Map()
        // Keep draft routing inside this plugin; Desktop upgrades replace bundled code.
        const handlers = new Map()
        const firstRequests = new Map()
        const conversation = scoped.conversation
        const originalSend = conversation.sendSession
        if (typeof originalSend !== 'function') throw Error('当前宿主没有原生会话发送入口')
        const wrappedSend = async function(session, text, attachmentIds, mode, signal, accept) {
          const handler = handlers.get(session.sessionId)
          if (!handler) {
            if (session.sessionId.startsWith('dsd-draft-')) throw Error('草稿输入桥已释放，请重新打开子代理')
            return originalSend.call(this, session, text, attachmentIds, mode, signal, accept)
          }
          signal?.throwIfAborted()
          const attachments = this.resolveDraftAttachments(attachmentIds)
          if (attachments.length !== attachmentIds.length) throw Error('草稿附件已失效，请重新添加')
          const uploads = this.fileUploads.getSnapshot()
          const content = await Promise.all(attachments.map(async attachment => {
            const upload = uploads[attachment.id]
            if (attachment.kind === 'file' || upload !== undefined) {
              if (upload?.status !== 'ready') throw Error('请等待附件上传完成')
              return { type: 'file', receiptId: upload.receiptId }
            }
            return { type: 'image', ...await this.encodeImage(attachment.file) }
          }))
          if (text !== '') content.push({ type: 'text', text })
          signal?.throwIfAborted()
          const payload = JSON.stringify(content)
          let attempt = firstRequests.get(session.sessionId)
          if (!attempt || attempt.payload !== payload) {
            attempt = { payload, requestId: crypto.randomUUID() }
            firstRequests.set(session.sessionId, attempt)
          }
          const result = await handler({ session, content, mode, signal, requestId: attempt.requestId })
          if (result?.kind === 'success') {
            accept?.()
            this.settleSubmittedAttachments(session.sessionId, attachments, { reason: 'observed', attachments: [] })
          }
          return result
        }
        scoped.effect(() => {
          conversation.sendSession = wrappedSend
          return () => { handlers.clear(); firstRequests.clear(); if (conversation.sendSession === wrappedSend) conversation.sendSession = originalSend }
        })
        const registerSubmissionHandler = (id, handler) => {
          if (handlers.has(id)) throw Error('草稿输入桥重复注册')
          handlers.set(id, handler)
          return () => { if (handlers.get(id) === handler) handlers.delete(id) }
        }
        const services = { sidebarRight: scoped.sidebarRight, sessions: scoped.sessions, conversation: { registerSubmissionHandler }, drafts }
        const LegacyPanel = createPanel(services)
        const Panel = props => props.__initial || !props.sessionId ? LegacyPanel(props) : h(NativeDraftPanel, { ...props, services })
        scoped.slots.inject('subagent.deck.draft', () => scoped.slots.register({ name: 'subagent.deck.draft' }, NativeDraftConversation))
        scoped.slots.inject('conversation.input.left', () => scoped.slots.register({ name: 'conversation.input.left', id: 'subagent-context-mode', order: 5 }, function DraftMode({ sessionId, locked }) {
          const entry = drafts.get(sessionId)
          const [mode, setMode] = React.useState(entry?.provider || 'spawn')
          if (!entry) return null
          return h('div', { className: 'dsd-context-toggle', role: 'group', 'aria-label': '子对话上下文' },
            h('span', { title: '子代理按宿主标准委派父会话权限', style: { padding: '0 5px', opacity: 0.65 } }, '继承父权限'),
            ...[{ id: 'spawn', text: '全新', hint: 'spawn：使用全新上下文' }, { id: 'fork', text: '继承', hint: 'fork：继承父会话已完成的对话' }].map(option => h('button', {
              key: option.id, type: 'button', disabled: locked, title: option.hint, 'aria-pressed': mode === option.id,
              onClick: () => { entry.provider = option.id; setMode(option.id) },
            }, option.text)))
        }))
        scoped.effect(() => scoped.sidebarRightTabs.register({
          id: APP_ID,
          kind: PANEL_ID,
          title: () => '子代理',
          guide: [{ id: PANEL_ID, title: () => '子代理', description: () => '启动任务、查看进度并继续对话', icon: DeckIcon, order: 15 }],
        }))
        scoped.slots.inject('sidebar.right.pane.tab', () => scoped.slots.register({
          name: 'sidebar.right.pane.tab', key: APP_ID, children: { 'subagent.deck.draft': { kind: 'single', scope: 'session' } },
        }, Panel))
      })
    }

    return { apply, inject: ['slots'] }
  },
})
