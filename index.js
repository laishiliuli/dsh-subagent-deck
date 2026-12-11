/**
 * dsh-subagent-deck · 宿主半边
 *
 * 职责只有两件：
 *   1. 把 `ctx.subagents` 的子代理目录、续聊、中断能力包成一条仅本机可用的
 *      HTTP 路由 `/api/dsh-subagent-deck`，供侧边栏面板调用；
 *   2. 用 `ctx.subagents.startActivation()` 从侧边栏直接启动一个**可继续**
 *      子代理（本地 spawn / fork 后端），不经过模型的工具调用。
 *
 * 所有副作用都挂在 `ctx.effect()` 上，插件卸载/热更新时路由自动解除。
 */

import { randomUUID, createHash } from 'node:crypto'

const API = '/api/dsh-subagent-deck'
const REQUEST_TAG = 'x-subagent-deck'
const MAX_BODY_BYTES = 256 * 1024
const STATE_CACHE_MS = 1200
const DETAIL_CACHE_MS = 2000
const MAX_DETAIL_MESSAGES = 10
const MAX_MESSAGE_CHARS = 4000
const MAX_CACHE_ENTRIES = 128
const MAX_RUNS = 128
const RUN_RETENTION_MS = 60 * 60 * 1000
const MAX_STATE_AGENTS = 500
const TITLE_TIMEOUT_MS = 8000
const MAX_TITLE_TASKS = 8

export const name = 'dsh-subagent-deck'
export const inject = ['webServer', 'subagents', 'agents', 'sessionQuery', 'connection']

const VERSION = '0.2.2'

export function apply(ctx) {
  const stateCache = new Map()
  const detailCache = new Map()
  const runs = new Map()

  const state = { stateCache, detailCache, runs, drafts: new Map(), draftRequests: new Map(), pendingDrafts: 0,
    titleTasks: new Set(), pendingStarts: 0, closed: false }
  installDraftRuntimeGuards(ctx, state)
  const handler = createHandler(ctx, state)
  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: API, handler }), 'dsh-subagent-deck: http routes')
  ctx.effect(() => () => {
    state.closed = true
    for (const controller of state.titleTasks) controller.abort()
    state.titleTasks.clear()
    invalidateCaches(state)
    runs.clear()
    state.drafts.clear()
    state.draftRequests.clear()
  }, 'dsh-subagent-deck: cache cleanup')
}

/* ------------------------------------------------------------------ HTTP 层 */

function createHandler(ctx, state) {
  return async function handle(req, res) {
    const send = (status, data) => {
      res.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      })
      res.end(JSON.stringify(data))
    }

    try {
      if (state.closed) return send(503, { ok: false, error: '插件已停止' })
      pruneRuns(state)
      // 先走 DSH 宿主的连接准入层（浏览器认证 / 连接信任），再叠加本机回环栅栏。
      // 不接入这一层时，任何本机网页都能直接调用这些路由；接入后未认证请求返回 401/403。
      const rejection = ctx.connection?.requestRejection?.(req)
      if (rejection !== undefined) return send(rejection, { ok: false, error: '需要 DSH 授权' })
      // 与 dsh-seo-geo-workbench 相同的本机工作台栅栏：只接受回环 Host、
      // 回环对端、同源 Origin，并要求一个非简单请求头（浏览器无法被跨站伪造）。
      if (!isTrustedRequest(req)) return send(403, { ok: false, error: '仅支持本机工作台访问' })

      const pathname = new URL(req.url || '/', 'http://localhost').pathname
      const op = pathname.startsWith(`${API}/`) ? pathname.slice(API.length + 1) : ''

      if (req.method === 'GET' && op === 'health') {
        return send(200, { ok: true, plugin: name, version: VERSION, bridge: 'plugin-owned' })
      }
      if (req.method !== 'POST') return send(405, { ok: false, error: '只接受 POST' })
      if (req.headers[REQUEST_TAG] !== '1') return send(403, { ok: false, error: '缺少本地工作台标识' })

      const imageBudget = op === 'draftActivate' ? service(ctx, 'attachments')?.imageLimits?.maxMessageImageBytes : undefined
      const bodyLimit = op === 'draftActivate' && Number.isSafeInteger(imageBudget) && imageBudget > 0
        ? Math.min(64 * 1024 * 1024, MAX_BODY_BYTES + Math.ceil(imageBudget * 4 / 3)) : MAX_BODY_BYTES
      const body = await readJsonBody(req, bodyLimit)

      if (op === 'draft') return send(200, await createDraft(ctx, state, body))
      if (op === 'draftActivate') return send(200, await activateDraft(ctx, state, body))

      if (op === 'state') return send(200, await readState(ctx, state, body))
      if (op === 'providers') return send(200, { ok: true, providers: listProviders(ctx) })
      if (op === 'create') return send(200, await createChild(ctx, state, body))
      if (op === 'prompt') return send(200, await promptChild(ctx, state, body))
      if (op === 'interrupt') return send(200, await interruptChild(ctx, state, body))
      if (op === 'detail') return send(200, await readDetail(ctx, state, body))
      if (op === 'modelState') return send(200, await childModel(ctx, state, body, false))
      if (op === 'modelSelect') return send(200, await childModel(ctx, state, body, true))

      return send(404, { ok: false, error: `未知操作 ${op || '(空)'}` })
    } catch (error) {
      return send(400, { ok: false, error: errorText(error) })
    }
  }
}

function isTrustedRequest(req) {
  const host = String(req.headers.host || '')
  if (!/^(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(host)) return false
  const remote = String(req.socket?.remoteAddress || '')
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)) return false
  const origin = req.headers.origin
  if (origin && origin !== `http://${host}`) return false
  return true
}

function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0
    let oversized = false
    const chunks = []
    req.on('data', (chunk) => {
      if (oversized) return
      size += chunk.length
      if (size > maxBytes) {
        oversized = true
        chunks.length = 0
        reject(new Error('请求体过大'))
        return
      }
      chunks.push(chunk)
    })
    req.on('aborted', () => reject(new Error('请求已中止')))
    req.on('end', () => {
      if (oversized) return
      const text = Buffer.concat(chunks).toString('utf8').trim()
      if (!text) return resolve({})
      try {
        const value = JSON.parse(text)
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid object')
        resolve(value)
      } catch {
        reject(new Error('请求体不是合法 JSON'))
      }
    })
    req.on('error', reject)
  })
}

/* -------------------------------------------------------------- 业务能力层 */

function requireSessionId(body) {
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : ''
  if (!sessionId) throw new Error('缺少当前会话 ID')
  return sessionId
}

async function readState(ctx, state, body) {
  const sessionId = requireSessionId(body)
  const cached = state.stateCache.get(sessionId)
  if (body.force !== true && cached && Date.now() - cached.at < STATE_CACHE_MS) return cached.value
  const generation = state.generation

  const parentAgent = ctx.agents.get(sessionId)
  const providers = listProviders(ctx)

  let entries
  try {
    entries = await ctx.subagents.listDescendants(sessionId, timeoutSignal(8000))
  } catch (error) {
    const value = {
      ok: false,
      sessionId,
      error: friendlyListError(error),
      parent: { id: sessionId, live: Boolean(parentAgent) },
      providers,
      agents: [],
    }
    cacheValue(state, state.stateCache, sessionId, value, generation)
    return value
  }

  const agents = []
  let truncated = false
  for (const entry of entries) {
    if (!entry || entry.kind !== 'child') continue
    if (agents.length >= MAX_STATE_AGENTS) {
      truncated = true
      break
    }
    agents.push({
      id: entry.id,
      parentId: entry.parentId,
      depth: entry.depth,
      mode: entry.mode,
      label: clamp(entry.label || entry.id, 120),
      activity: entry.activity === 'running' ? 'running' : 'inactive',
      hasChildren: entry.hasChildren === true,
      createdAt: typeof entry.createdAt === 'number' ? entry.createdAt : undefined,
      run: describeRun(state.runs.get(entry.id)),
    })
  }

  // 标题来自真实日志，catalog label 仅在缺标题或查询失败时兜底。
  // 同一轮共用 8 秒预算，每批最多 8 次读取，避免 500 个后代同时查盘。
  const titleSignal = timeoutSignal(TITLE_TIMEOUT_MS)
  for (let offset = 0; offset < agents.length && !titleSignal.aborted && !state.closed; offset += MAX_TITLE_TASKS) {
    await Promise.all(agents.slice(offset, offset + MAX_TITLE_TASKS).map(async (agent) => {
      const title = await safeTitle(ctx, agent.id, titleSignal)
      if (title) agent.label = clamp(title, 120)
    }))
  }

  const value = {
    ok: true,
    sessionId,
    parent: { id: sessionId, live: Boolean(parentAgent) },
    providers,
    agents,
    truncated,
    fetchedAt: Date.now(),
  }
  cacheValue(state, state.stateCache, sessionId, value, generation)
  return value
}

function friendlyListError(error) {
  const text = errorText(error)
  if (/query|catalog|unavailable|not.*read/i.test(text)) {
    return `无法读取该会话的子代理目录（${text}）。若会话刚创建，请先在会话中运行一轮后刷新。`
  }
  return text
}

function describeRun(run) {
  if (!run || run.suppressed) return undefined
  return { status: run.status, startedAt: run.startedAt, endedAt: run.endedAt, output: run.output }
}

function listProviders(ctx) {
  const names = typeof ctx.subagents.list === 'function' ? ctx.subagents.list()
    : ['spawn', 'fork'].filter(name => ctx.subagents.getProvider(name))
  const out = []
  for (const providerName of names) {
    let provider
    try {
      provider = ctx.subagents.getProvider(providerName)
    } catch {
      provider = undefined
    }
    out.push({
      name: providerName,
      continuable: typeof provider?.prepareContinuable === 'function',
      inheritsParentContext: provider?.inheritsParentContext === true,
      capabilities: provider?.capabilities || null,
    })
  }
  return out
}

function pickProvider(ctx, requested) {
  const providers = listProviders(ctx).filter((item) => item.continuable)
  if (!providers.length) {
    throw new Error('当前组合没有可继续的本地子代理后端（需要 spawn 或 fork）')
  }
  const wanted = typeof requested === 'string' ? requested.trim() : ''
  if (wanted) {
    const found = providers.find((item) => item.name === wanted)
    if (!found) throw new Error(`后端 "${wanted}" 不可用（可继续后端：${providers.map((p) => p.name).join('、')}）`)
    return wanted
  }
  if (providers.some((item) => item.name === 'spawn')) return 'spawn'
  if (providers.some((item) => item.name === 'fork')) return 'fork'
  return providers[0].name
}

function service(ctx, name) {
  try { return typeof ctx.get === 'function' ? ctx.get(name) : ctx[name] } catch { return undefined }
}

const DRAFT_PREFIX = 'dsd-draft-'

// Own-property wrappers leave prototypes and global defaults untouched. A later
// wrapper is never overwritten during teardown; our inactive layer delegates.
function wrapRuntimeMethod(ctx, state, target, key, intercept) {
  if (!target || typeof target[key] !== 'function') return false
  const descriptor = Object.getOwnPropertyDescriptor(target, key)
  const original = target[key]
  const wrapped = function (...args) {
    if (state.closed) return Reflect.apply(original, this, args)
    return intercept.call(this, original, args)
  }
  ctx.effect(() => {
    Object.defineProperty(target, key, { configurable: true, writable: true, value: wrapped })
    return () => {
      if (target[key] !== wrapped) return
      if (descriptor) Object.defineProperty(target, key, descriptor)
      else delete target[key]
    }
  }, `dsh-subagent-deck: runtime ${key}`)
  return true
}

function currentModel(controller, agent) {
  return agent.model?.current?.() ?? controller.agents?.selectionFor?.(agent)?.current
}

function selectLocalModel(controller, agent, selection) {
  if (typeof agent.model?.select === 'function') agent.model.select(selection)
  else controller.agents.selectForNextRequest(agent, selection)
}

function installDraftRuntimeGuards(ctx, state) {
  const controller = service(ctx, 'sessionController')
  if (!controller || state.guardedController === controller) return
  state.guardedController = controller
  const isDraft = request => typeof request?.sessionId === 'string' && request.sessionId.startsWith(DRAFT_PREFIX)
  const denyPrompt = function (original, args) {
    if (isDraft(args[0])) throw new Error('原生草稿只能通过子代理首发启动')
    return Reflect.apply(original, this, args)
  }
  const guardPrompt = wrapRuntimeMethod(ctx, state, controller, 'prompt', denyPrompt)
  const guardCommands = wrapRuntimeMethod(ctx, state, controller.commands, 'prompt', denyPrompt)
  const selectDraft = async function (original, args) {
    const request = args[0]
    if (!isDraft(request)) return Reflect.apply(original, this, args)
    const record = state.drafts.get(request.sessionId)
    if (!record || ctx.agents.get(record.id) !== record.agent) throw new Error('原生草稿实例已失效')
    return controller.agents.serializeImageAdmission(record.agent, async () => {
      if (state.closed || ctx.agents.get(record.id) !== record.agent) throw new Error('原生草稿实例已失效')
      const catalog = await controller.modelCatalog()
      if (!catalog.groups.some(group => group.id === request.provider && group.models.some(model => model.id === request.model))) {
        throw new Error('所选模型不在当前可用模型目录中')
      }
      const selected = modelSelection(await service(ctx, 'llm').resolveCallConfig(modelSelection(request), timeoutSignal(8000)))
      if (state.closed || ctx.agents.get(record.id) !== record.agent) throw new Error('原生草稿实例已失效')
      selectLocalModel(controller, record.agent, selected)
      return { selected }
    })
  }
  const guardModel = wrapRuntimeMethod(ctx, state, controller, 'selectModel', selectDraft)
  const guardCommandModel = wrapRuntimeMethod(ctx, state, controller.commands, 'selectModel', selectDraft)
  state.runtimeDraftGuard = guardPrompt && guardCommands && guardModel && guardCommandModel
}

function draftServices(ctx, state) {
  installDraftRuntimeGuards(ctx, state)
  const controller = service(ctx, 'sessionController')
  const uploads = service(ctx, 'fileUploads')
  const attachments = service(ctx, 'attachments')
  const directory = service(ctx, 'workingDirectory')
  if (typeof controller?.create !== 'function' ||
      (!state.runtimeDraftGuard && typeof controller?.registerDraftGuard !== 'function') ||
      typeof controller.agents?.serializeImageAdmission !== 'function' ||
      typeof uploads?.resolve !== 'function' || typeof uploads?.bindPrompt !== 'function' || typeof uploads?.retirePrompt !== 'function' ||
      typeof attachments?.admitPromptContent !== 'function' || typeof directory?.get !== 'function') {
    throw new Error('当前宿主尚未安装原生草稿保护接口')
  }
  return { controller, uploads, attachments, directory }
}

async function createDraft(ctx, state, body) {
  const sessionId = requireSessionId(body)
  const parent = ctx.agents.get(sessionId)
  if (!parent || state.closed) throw new Error('父会话必须已在宿主加载')
  const { controller, directory } = draftServices(ctx, state)
  for (const record of state.drafts.values()) {
    if (record.parent === parent && !record.result && !record.pending && ctx.agents.get(record.id) === record.agent) {
      return { ok: true, sessionId, draftId: record.id, scope: 'draft', permissionSource: 'parent' }
    }
  }
  // 不淘汰仍可能显示在原生 UI 的暂存身份；容量满时明确拒绝。
  if (state.drafts.size + state.pendingDrafts >= MAX_RUNS) throw new Error('原生草稿记录已达容量上限')
  const draftId = `dsd-draft-${randomUUID()}`
  const unguard = typeof controller.registerDraftGuard === 'function' ? controller.registerDraftGuard(draftId) : () => {}
  if (typeof unguard !== 'function') throw new Error('宿主草稿保护未返回清理函数')
  let retained = false
  state.pendingDrafts++
  try {
    const created = await controller.create({ sessionId: draftId, cwd: directory.get(parent.session) })
    const agent = ctx.agents.get(draftId)
    if (state.closed || ctx.agents.get(sessionId) !== parent || created.sessionId !== draftId || !agent) {
      throw new Error('创建期间父会话身份失效或宿主未创建指定草稿')
    }
    const record = { id: draftId, parent, agent, unguard }
    state.drafts.set(draftId, record)
    ctx.effect(() => unguard, 'dsh-subagent-deck: native draft guard')
    retained = true
    return { ok: true, sessionId, draftId, scope: 'draft', permissionSource: 'parent' }
  } finally {
    state.pendingDrafts--
    if (!retained) unguard()
  }
}

function requireDraft(ctx, state, body) {
  const sessionId = requireSessionId(body)
  const record = state.drafts.get(body.draftId)
  if (state.closed || !record || record.parent.id !== sessionId ||
      ctx.agents.get(sessionId) !== record.parent || ctx.agents.get(record.id) !== record.agent) {
    throw new Error('原生草稿或父会话实例已失效')
  }
  return record
}

function draftWireContent(content) {
  if (!Array.isArray(content) || !content.length || content.length > 128) throw new Error('草稿消息内容无效')
  let meaningful = false
  const parts = content.map(part => {
    if (part?.type === 'text' && typeof part.text === 'string' && part.text.length <= 20000) {
      meaningful ||= Boolean(part.text.trim())
      return { type: 'text', text: part.text }
    }
    if (['file', 'image'].includes(part?.type) && typeof part.receiptId === 'string' && part.receiptId.length > 0 && part.receiptId.length <= 256) {
      meaningful = true
      return { type: part.type, receiptId: part.receiptId }
    }
    if (part?.type === 'image' && ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(part.mediaType) &&
        typeof part.data === 'string' && part.data.length > 0 && (part.name === undefined || typeof part.name === 'string')) {
      meaningful = true
      return { type: 'image', mediaType: part.mediaType, data: part.data, ...(part.name === undefined ? {} : { name: part.name }) }
    }
    throw new Error('仅接受原生 text/image/file receipt 内容，不接受客户端附件引用')
  })
  if (!meaningful) throw new Error('消息不能为空')
  return parts
}

async function activateDraft(ctx, state, body) {
  const record = requireDraft(ctx, state, body)
  const { controller, uploads, attachments } = draftServices(ctx, state)
  const requestId = body.requestId
  if (typeof requestId !== 'string' || !requestId.trim() || requestId.length > 256) throw new Error('缺少有效 requestId')
  const provider = pickProvider(ctx, body.provider)
  const content = draftWireContent(body.content)
  const fingerprint = createHash('sha256').update(JSON.stringify({ draftId: record.id, provider, content })).digest('hex')
  const prior = state.draftRequests.get(requestId)
  if (prior) {
    if (prior.record !== record || prior.fingerprint !== fingerprint) throw new Error('requestId 已用于其他草稿内容')
    return prior.promise
  }
  if (record.result) throw new Error('该草稿已启动真实子代理')
  if (record.pending) throw new Error('该草稿正在启动，请使用相同 requestId 重试')
  if (state.draftRequests.size >= MAX_RUNS) throw new Error('草稿首发请求已达容量上限')
  const entry = { record, fingerprint }
  record.pending = true
  const operation = async () => {
    requireDraft(ctx, state, body)
    const agentOptions = modelSelection(currentModel(controller, record.agent))
    const receiptIds = new Set()
    const resolved = content.map(part => {
      if (!part.receiptId) return part
      const staged = uploads.resolve(record.agent, part.receiptId)
      if (!staged) throw new Error('文件未上传到该草稿会话或 receipt 已失效')
      receiptIds.add(part.receiptId)
      // 0.2.2 stages a discriminated file/image admission part; old hosts return a file ref.
      return staged.type === 'file' || staged.type === 'image' ? staged : { type: part.type, attachment: staged }
    })
    if (resolved.some(part => part.type === 'image')) {
      const llm = service(ctx, 'llm')
      if (typeof llm?.resolveModelInfo !== 'function') throw new Error('宿主缺少图片模型能力查询')
      const info = await llm.resolveModelInfo(agentOptions.provider, agentOptions.model, timeoutSignal(8000))
      if (info.inputModalities !== undefined && !info.inputModalities.includes('image')) throw new Error('所选模型不支持图片输入')
    }
    const admitted = await attachments.admitPromptContent(resolved)
    requireDraft(ctx, state, body)
    const binding = uploads.bindPrompt(record.agent, [...receiptIds], requestId)
    try {
      const result = await createChild(ctx, state, { sessionId: record.parent.id, provider }, { content: admitted, agentOptions, policySourceAgent: record.agent })
      // startActivation 已接受后先保存结果，避免任何后续本地错误造成重复启动。
      record.result = { ...result, draftId: record.id, requestId, permissionSource: 'parent',
        permissionNotice: '权限由真实父会话在委派时捕获；草稿权限选择不传递，子代理审批固定为 never。' }
      binding.commit()
      // 初始消息属于真实 child，draft 不会出现用于自动退休 receipt 的队列/历史。
      // 成功已由 request 记录幂等，立即退休输入载体上的上传票据。
      uploads.retirePrompt(record.agent, requestId)
      return record.result
    } finally {
      binding[Symbol.dispose]()
    }
  }
  entry.promise = Promise.resolve().then(() => controller.agents.serializeImageAdmission(record.agent, operation))
    .catch(error => {
      if (record.result) return record.result
      state.draftRequests.delete(requestId)
      throw error
    }).finally(() => { record.pending = false })
  state.draftRequests.set(requestId, entry)
  return entry.promise
}

async function createChild(ctx, state, body, admitted) {
  const sessionId = requireSessionId(body)
  const parent = ctx.agents.get(sessionId)
  if (!parent) {
    throw new Error('当前会话还没有在宿主中加载。请先在会话里发送一条消息（或切换一次会话）后再启动子代理。')
  }

  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : ''
  if (!prompt && !admitted) throw new Error('请填写要交给子代理的任务说明')
  if (prompt.length > 20000) throw new Error('任务说明过长（上限 20000 字符）')

  const provider = pickProvider(ctx, body.provider)
  const label = normalizeLabel(body.label)
  const controller = new AbortController()
  const signal = controller.signal

  // 只淘汰已完成的摘要；正在运行的记录及并发启动共同受容量限制。
  pruneRuns(state, true)
  if (state.runs.size + state.pendingStarts >= MAX_RUNS) throw new Error('侧边栏子代理记录已达容量上限，请等待已有任务完成')
  state.pendingStarts++
  let activation
  try {
    const request = {
      prompt: admitted?.content ?? [{ type: 'text', text: prompt }],
      ...(admitted ? { agentOptions: admitted.agentOptions } : {}),
      parent,
      maxDepth: ctx.subagents.resolveMaxDepth(),
    }
    // 0.2.1 exposes listChildren; 0.2.2 uses a flat start spec.
    activation = await ctx.subagents.startActivation({
      provider, label,
      ...(typeof ctx.subagents.listChildren === 'function' ? { request } : request),
      signal,
      delivery: 'caller',
    })
  } finally {
    state.pendingStarts--
  }

  const childId = activation.childId
  const run = { status: 'running', startedAt: Date.now(), output: '' }
  if (!state.closed) {
    state.runs.set(childId, run)
    invalidateCaches(state)
  }

  Promise.resolve(activation.result)
    .then((result) => {
      if (state.closed) return
      run.status = result?.stopReason || 'completed'
      run.output = blocksToText(result?.output)
      run.endedAt = Date.now()
      // 独立后台补偿，不把标题失败归为子代理执行失败，也不等待它再返回 create。
      scheduleChildTitle(ctx, state, childId)
    })
    .catch((error) => {
      if (state.closed) return
      run.status = 'error'
      run.output = clamp(errorText(error), MAX_MESSAGE_CHARS)
      run.endedAt = Date.now()
    })
    .finally(() => {
      if (state.closed) return
      invalidateCaches(state)
      pruneRuns(state)
    })

  return {
    ok: true,
    sessionId,
    childId,
    label,
    provider,
    mode: 'continuable',
  }
}

async function directChildren(ctx, sessionId) {
  if (typeof ctx.subagents.listChildren === 'function') return ctx.subagents.listChildren(sessionId, timeoutSignal(8000))
  return (await ctx.subagents.listDescendants(sessionId, timeoutSignal(8000)))
    .filter(entry => entry.kind === 'child' && entry.parentId === sessionId)
}

async function promptChild(ctx, state, body) {
  const sessionId = requireSessionId(body)
  const childId = typeof body.childId === 'string' ? body.childId.trim() : ''
  if (!childId) throw new Error('缺少子代理会话 ID')

  const text = typeof body.text === 'string' ? body.text.trim() : ''
  if (!text) throw new Error('消息不能为空')
  if (text.length > 20000) throw new Error('消息过长（上限 20000 字符）')

  const delivery = body.delivery === 'steer' ? 'steer' : 'queue'
  const requestId = randomUUID()

  const children = await directChildren(ctx, sessionId)
  if (!children.some(child => child.id === childId && child.mode === 'continuable')) throw new Error('只能续聊当前会话的直接可继续子代理')
  // 带超时：消息被 inbox 接受即返回，后续执行与本次调用无关。
  const receipt = await ctx.subagents.prompt(
    {
      requestId,
      ...(typeof ctx.subagents.listChildren === 'function' ? { parentSessionId: sessionId, mode: 'continuable' } : {}),
      childSessionId: childId,
      delivery,
      content: [{ type: 'text', text }],
      clientTimeZone: typeof body.clientTimeZone === 'string' ? body.clientTimeZone : undefined,
    },
    timeoutSignal(20000),
  )

  // 首次执行摘要不代表续聊状态，接受新消息后删除，状态以宿主目录为准。
  const run = state.runs.get(childId)
  if (run?.status === 'running') run.suppressed = true
  else state.runs.delete(childId)
  invalidateCaches(state)
  return { ok: true, messageId: receipt?.messageId, delivery }
}

async function interruptChild(ctx, state, body) {
  const sessionId = requireSessionId(body)
  const childId = typeof body.childId === 'string' ? body.childId.trim() : ''
  if (!childId) throw new Error('缺少子代理会话 ID')
  const parent = ctx.agents.get(sessionId)
  if ((typeof ctx.subagents.interruptByParent !== 'function' && !parent) || !(await directChildren(ctx, sessionId)).some(child => child.id === childId)) throw new Error('只能中断当前会话的直接子代理')
  if (typeof ctx.subagents.interruptByParent === 'function') ctx.subagents.interruptByParent(childId, sessionId, 'continuable')
  else ctx.subagents.interrupt(childId, { kind: 'ancestor', agent: parent })
  invalidateCaches(state)
  return { ok: true, childId }
}

async function readDetail(ctx, state, body) {
  const sessionId = requireSessionId(body)
  const childId = typeof body.childId === 'string' ? body.childId.trim() : ''
  if (!childId) throw new Error('缺少子代理会话 ID')

  // 缓存不作为授权依据，每次读取均验证真实直接父目录。
  const children = await directChildren(ctx, sessionId)
  if (!children.some((child) => child.id === childId)) throw new Error('只能读取当前会话的直接子代理对话')
  const cacheKey = JSON.stringify([sessionId, childId])
  const cached = state.detailCache.get(cacheKey)
  if (body.force !== true && cached && Date.now() - cached.at < DETAIL_CACHE_MS) return cached.value
  const generation = state.generation

  let snapshot
  try {
    snapshot = await ctx.sessionQuery.readSurface(childId)
  } catch (error) {
    throw new Error(`无法读取子代理对话（${errorText(error)}）`)
  }

  const messages = []
  const events = snapshot?.events || []
  for (let index = events.length - 1; index >= 0 && messages.length < MAX_DETAIL_MESSAGES; index--) {
    const event = events[index]
    if (event.type !== 'user/message' && event.type !== 'assistant/message') continue
    const text = blocksToText(event.type === 'user/message' ? event.data?.content : event.data?.message?.content)
    if (!text) continue
    messages.push({
      role: event.type === 'user/message' ? 'user' : 'assistant',
      time: event.time,
      seq: event.seq,
      text: clamp(text, MAX_MESSAGE_CHARS),
    })
  }

  const value = {
    ok: true,
    childId,
    title: await safeTitle(ctx, childId),
    messages: messages.reverse(),
  }
  cacheValue(state, state.detailCache, cacheKey, value, generation)
  return value
}

// sessionController.agents 是宿主 ApiSessionAgentController，区别于 ctx.agents 注册表。
// 不调用普通 Session 的 resolveAgent/selectModel（后者还会保存全局默认）。
function childModelServices(ctx) {
  const controller = typeof ctx.get === 'function' ? ctx.get('sessionController') : ctx.sessionController
  const llm = typeof ctx.get === 'function' ? ctx.get('llm') : ctx.llm
  const selections = controller?.agents
  if (typeof controller?.modelCatalog !== 'function' ||
      typeof selections?.serializeImageAdmission !== 'function' ||
      typeof llm?.resolveCallConfig !== 'function' || typeof llm?.resolveModelInfo !== 'function') {
    throw new Error('当前宿主不支持子代理本地模型选择；原有子代理功能仍可使用')
  }
  return { controller, llm, selections }
}

async function requireLiveModelChild(ctx, state, body, expected) {
  const sessionId = requireSessionId(body)
  const childId = typeof body.childId === 'string' ? body.childId.trim() : ''
  if (!childId || childId === sessionId) throw new Error('缺少有效的直接子代理会话 ID')
  const children = await directChildren(ctx, sessionId)
  if (!children.some(child => child.id === childId && child.mode === 'continuable')) {
    throw new Error('只能选择当前会话的直接可继续子代理模型')
  }
  const parent = ctx.agents.get(sessionId)
  const child = ctx.agents.get(childId)
  if (state.closed) throw new Error('插件已停止')
  if (!parent || !child) throw new Error('父会话和子代理必须已在宿主加载；请先打开或续聊子代理')
  const owned = typeof ctx.agents.isOwnedBy === 'function' ? ctx.agents.isOwnedBy(childId, parent)
    : ctx.subagents.rootOf(parent) === ctx.subagents.rootOf(child)
  if (!owned ||
      (expected && (expected.parent !== parent || expected.child !== child))) {
    throw new Error('直接父子代理身份已失效或不匹配')
  }
  return { sessionId, childId, parent, child }
}

function modelSelection(value) {
  if (!value || typeof value.provider !== 'string' || typeof value.model !== 'string') {
    throw new Error('宿主未提供有效的当前模型选择')
  }
  return {
    provider: value.provider, model: value.model,
    ...(typeof value.reasoningEffort === 'string' ? { reasoningEffort: value.reasoningEffort } : {}),
  }
}

function modelReasoning(value) {
  if (!value) return null
  return {
    efforts: value.efforts.map(effort => ({
      id: effort.id, name: effort.name,
      ...(typeof effort.description === 'string' ? { description: effort.description } : {}),
    })),
    ...(typeof value.defaultEffort === 'string' ? { defaultEffort: value.defaultEffort } : {}),
  }
}

function modelDirectory(value) {
  // 只投影已确认的目录叶字段，不序列化内部实时对象或全局默认。
  return {
    groups: value.groups.map(group => ({
      id: group.id, name: group.name,
      models: group.models.map(model => ({
        id: model.id, name: model.name,
        ...(typeof model.description === 'string' ? { description: model.description } : {}),
        ...(model.reasoning ? { reasoning: modelReasoning(model.reasoning) } : {}),
      })),
    })),
    routableProviders: [...value.routableProviders],
    failures: value.failures.map(failure => ({ id: failure.id, name: failure.name, message: failure.message })),
  }
}

async function childModel(ctx, state, body, select) {
  const { controller, llm, selections } = childModelServices(ctx)
  const address = await requireLiveModelChild(ctx, state, body)
  let requested
  if (select) {
    if (typeof body.provider !== 'string' || !body.provider.trim() ||
        typeof body.model !== 'string' || !body.model.trim() ||
        (body.reasoningEffort !== undefined && (typeof body.reasoningEffort !== 'string' || !body.reasoningEffort.trim()))) {
      throw new Error('provider/model 必须非空；reasoningEffort 可省略或为非空字符串')
    }
    requested = modelSelection(body)
  }
  // 和原生图片准入共享同一个 Agent 队列，避免模型切换与图片准入交错。
  return selections.serializeImageAdmission(address.child, async () => {
    await requireLiveModelChild(ctx, state, body, address)
    const catalog = modelDirectory(await controller.modelCatalog())
    let selected
    let info
    if (select) {
      if (!catalog.groups.some(group => group.id === requested.provider && group.models.some(model => model.id === requested.model))) {
        throw new Error('所选模型不在当前可用模型目录中')
      }
      selected = modelSelection(await llm.resolveCallConfig(requested, timeoutSignal(8000)))
      info = await llm.resolveModelInfo(selected.provider, selected.model, timeoutSignal(8000))
    } else {
      selected = modelSelection(currentModel(controller, address.child))
      info = await llm.resolveModelInfo(selected.provider, selected.model, timeoutSignal(8000))
    }
    // 异步目录/能力查询期间卸载、释放或重建 Agent 均不能提交到旧实例。
    await requireLiveModelChild(ctx, state, body, address)
    if (select) {
      selectLocalModel(controller, address.child, selected)
      invalidateCaches(state)
    }
    return {
      ok: true, sessionId: address.sessionId, childId: address.childId, scope: 'child',
      selected, reasoning: modelReasoning(info.reasoning), catalog,
    }
  })
}

function scheduleChildTitle(ctx, state, childId) {
  if (state.closed || state.titleTasks.size >= MAX_TITLE_TASKS) return
  const controller = new AbortController()
  state.titleTasks.add(controller)
  const timer = setTimeout(() => controller.abort(), TITLE_TIMEOUT_MS)
  timer.unref?.()
  // 服务可缺失、读取/生成可失败；整条链单独观察，不接入 activation.result 的错误链。
  Promise.resolve().then(async () => {
    const titles = typeof ctx.get === 'function' ? ctx.get('sessionTitle') : ctx.sessionTitle
    const sessions = typeof ctx.get === 'function' ? ctx.get('sessions') : ctx.sessions
    if (state.closed || controller.signal.aborted || typeof titles?.refresh !== 'function' ||
        typeof titles?.get !== 'function' || typeof sessions?.get !== 'function') return
    const session = sessions.get(childId)
    if (!session) return
    // 查询失败不能被当成“无标题”，否则可能覆盖已经存在的标题。
    const snapshot = await abortable(ctx.sessionQuery.readTitle(childId, controller.signal), controller.signal)
    if (state.closed || controller.signal.aborted || sessions.get(childId) !== session) return
    if (nonemptyTitle(snapshot) || nonemptyTitle(titles.get(session))) return
    await abortable(titles.refresh(session, controller.signal), controller.signal)
    if (!state.closed && !controller.signal.aborted) invalidateCaches(state)
  }).catch(() => {
    // 可选标题能力不影响启动、执行结果及后续请求。
  }).finally(() => {
    clearTimeout(timer)
    state.titleTasks.delete(controller)
  })
}

function nonemptyTitle(snapshot) {
  return typeof snapshot?.title === 'string' ? snapshot.title.trim() : ''
}

async function safeTitle(ctx, sessionId, signal = timeoutSignal(TITLE_TIMEOUT_MS)) {
  try {
    const snapshot = await abortable(ctx.sessionQuery.readTitle(sessionId, signal), signal)
    return clamp(nonemptyTitle(snapshot), 200)
  } catch {
    return ''
  }
}

function abortable(promise, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new Error('标题操作已中止'))
    if (signal.aborted) abort()
    else signal.addEventListener('abort', abort, { once: true })
    Promise.resolve(promise).then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

/* ---------------------------------------------------------------- 工具函数 */

function blocksToText(blocks) {
  if (!Array.isArray(blocks)) return ''
  let text = ''
  for (const block of blocks) {
    if (!block || block.type !== 'text' || typeof block.text !== 'string') continue
    const remaining = MAX_MESSAGE_CHARS + 1 - text.length
    text += (text ? '\n' : '') + block.text.slice(0, remaining)
    if (text.length > MAX_MESSAGE_CHARS) break
  }
  return clamp(text.trim(), MAX_MESSAGE_CHARS)
}

function normalizeLabel(value) {
  const label = typeof value === 'string' ? value.trim() : ''
  return label ? clamp(label.replace(/\s+/g, ' '), 60) : '新子对话'
}

function invalidateCaches(state) {
  state.generation = (state.generation || 0) + 1
  state.stateCache.clear()
  state.detailCache.clear()
}

function cacheValue(state, cache, key, value, generation) {
  // 操作期间开始的旧查询不能在失效之后重新填回旧缓存。
  if (state.closed || state.generation !== generation) return
  cache.delete(key)
  cache.set(key, { at: Date.now(), value })
  while (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value)
}

function pruneRuns(state, reserve = false) {
  for (const [id, run] of state.runs) {
    if (run.endedAt && Date.now() - run.endedAt >= RUN_RETENTION_MS) state.runs.delete(id)
  }
  if (reserve) {
    for (const [id, run] of state.runs) {
      if (state.runs.size + state.pendingStarts < MAX_RUNS) break
      if (run.endedAt) state.runs.delete(id)
    }
  }
}

function timeoutSignal(ms) {
  return AbortSignal.timeout(ms)
}

function clamp(text, max) {
  const value = String(text || '')
  return value.length > max ? `${value.slice(0, max)}…` : value
}

function errorText(error) {
  if (!error) return '未知错误'
  if (typeof error === 'string') return error
  const message = typeof error.message === 'string' ? error.message : String(error)
  const code = typeof error.code === 'string' && !message.includes(error.code) ? ` [${error.code}]` : ''
  return `${message}${code}`
}
