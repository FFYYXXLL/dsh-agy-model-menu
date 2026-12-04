import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { loadCatalog, startAgy } from './lib/acp.js'
import { ACTIVITY_PREFIX, CANCEL, CATALOG, COMMAND, COMMAND_DEFINITION, DEFAULT_SETTINGS, FOOTER_PREFIX, LIVE, PROVIDER, QUOTA, REPLY_PREFIX, SETTINGS, UserError,
  failureReason, findAgy, parseCommand, sameWorkspace, workspace } from './lib/contract.js'
import { resolveAgyPermission } from './lib/permission.js'
import { loadQuota, resolveModelQuota } from './lib/quota.js'
import { agyStatsProjection } from './lib/stats.js'
import { agyExternalTurnProjection, patchSessionController } from './lib/external-turn.js'
import { executionDeadline } from './lib/deadline.js'
import { createPetBalanceProvider, petTask, petWorkState } from './lib/pet.js'

export const name = 'agy-model-menu-host'
export const inject = ['commands', 'agents', 'subagents', 'subprocess', 'storageDomain', 'workingDirectory', 'webServer', 'connection', 'sessionProjections']

const CHAT_TIMEOUT = 60 * 60_000
const IDLE_TIMEOUT = 5 * 60_000
const QUESTION_TIMEOUT = 15 * 60_000
const CATALOG_TIMEOUT = 20_000
const QUOTA_TTL = 5_000
const TITLE_FALLBACK_MAX_WORDS = 5
const TITLE_FALLBACK_MAX_BYTES = 40
const TITLE_MAX_BYTES = 80

const NOTICE_LIMIT = 32
const NOTICE_BODY_LIMIT = 120

function cleanNoticeBody(text) {
  if (typeof text !== 'string') return ''
  return text
    .replace(/```[\s\S]*?```/gu, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/gu, '$1')
    .replace(/[*_`>#]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, NOTICE_BODY_LIMIT)
}

function truncateUtf8(text, maxBytes) {
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return text
  let used = 0
  let out = ''
  for (const ch of text) {
    const bytes = Buffer.byteLength(ch, 'utf8')
    if (used + bytes > maxBytes) break
    out += ch
    used += bytes
  }
  return out
}

function cleanTitleText(value, maxBytes = TITLE_MAX_BYTES) {
  if (typeof value !== 'string') return ''
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f-\u009f\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
  if (!cleaned || /^\(?untitled\)?$/iu.test(cleaned)) return ''
  return truncateUtf8(cleaned, maxBytes).trimEnd()
}

function makeFallbackTitle(value) {
  const cleaned = cleanTitleText(value, Number.MAX_SAFE_INTEGER)
  if (!cleaned) return ''
  const words = cleaned.split(' ').filter(Boolean).slice(0, TITLE_FALLBACK_MAX_WORDS)
  return truncateUtf8(words.join(' '), TITLE_FALLBACK_MAX_BYTES).trimEnd()
}
const SETTINGS_BODY_LIMIT = 16 * 1024
const settingsSchema = z.object({
  chatTimeoutMin: z.number().int().min(5).max(240),
  idleTimeoutMin: z.number().int().min(0).max(60),
  questionTimeoutMin: z.number().int().min(1).max(60),
  maxRetries: z.number().int().min(0).max(10),
  retryBaseDelaySec: z.number().int().min(0).max(30),
  quotaPollActiveSec: z.number().int().min(5).max(300),
  quotaPollIdleSec: z.number().int().min(0).max(600),
  quotaCacheTtlSec: z.number().int().min(1).max(60),
  notifyEnabled: z.boolean(),
  notifyWhenFocused: z.boolean(),
}).strict()

const settingsPatchSchema = settingsSchema.partial().strict()

async function readJsonBody(req, limit = SETTINGS_BODY_LIMIT) {
  if (req.body !== undefined) return req.body
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk
    total += buf.length
    if (total > limit) throw new UserError('请求体过大。')
    chunks.push(buf)
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  if (!raw) throw new UserError('请求体为空。')
  try { return JSON.parse(raw) } catch { throw new UserError('无效的 JSON 格式。') }
}

const savedSchema = z.object({
  sessionId: z.string().min(1).max(1024).regex(/^[^\u0000-\u001f\u007f]+$/u),
  command: z.string().min(1),
  cwd: z.string().min(1), dev: z.string().regex(/^\d+$/), ino: z.string().regex(/^\d+$/),
}).strict()

const commandError = (text) => ({ kind: 'error', text })
const diagnostic = (error) => {
  if (error instanceof UserError) return error.message
  switch (failureReason(error)) {
    case 'auth': return 'agy 原生登录未通过；请在 Antigravity 中检查登录状态。'
    case 'missing': return '未找到 agy 原生可执行文件。'
    case 'timeout': return 'agy 操作超时。'
    default: return 'agy 暂不可用或 ACP 请求失败；未自动重试。'
  }
}

function sendJson(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
    'cross-origin-resource-policy': 'same-origin', 'x-content-type-options': 'nosniff' })
  res.end(JSON.stringify(value))
}

function appendSynthetic(session, commandId, text) {
  session.append('command/run', { commandId, name: COMMAND, source: { kind: 'user' } })
  session.append('command/done', { commandId, kind: 'success', text })
}

function mirror(session, result, errorText, elapsedMs) {
  const text = result.output.filter((block) => block.type === 'text').map((block) => block.text).join('\n')
  const thought = typeof result.thought === 'string' && result.thought.trim() ? result.thought : ''
  const thoughts = Array.isArray(result.thoughts)
    ? result.thoughts.filter((item) => item && typeof item.text === 'string' && item.text.trim())
    : []
  const needsThoughts = thoughts.length > 1 || (thoughts.length === 1 && thoughts[0].afterTools > 0)
  const tools = Array.isArray(result.tools) ? result.tools : []
  const droppedTools = Number.isInteger(result.droppedTools) && result.droppedTools > 0 ? result.droppedTools : 0
  const status = result.unconfirmedExit ? 'unconfirmed-exit' : result.stopReason
  const retryCount = Number.isSafeInteger(result.retryCount) && result.retryCount >= 0 ? result.retryCount : undefined
  const retries = retryCount === undefined ? {} : { retryCount }
  if (result.stopReason === 'aborted') {
    const payload = {
      v: 1, status: 'aborted', ...retries,
      ...(errorText ? { diagnostic: errorText } : {}),
      ...(tools.length ? { tools, cwd: result.cwd } : {}),
      ...(droppedTools ? { droppedTools } : {}),
      ...(thought ? { thought } : {}),
      ...(needsThoughts ? { thoughts } : {}),
    }
    appendSynthetic(session, `${ACTIVITY_PREFIX}${randomUUID()}`, JSON.stringify(payload))
    return
  }
  const needsActivity = Boolean(text) || tools.length > 0 || Boolean(errorText) || Boolean(thought) || thoughts.length > 0
    || result.metrics || ['unconfirmed-exit', 'max-tokens', 'refusal'].includes(status)
  if (needsActivity) {
    const payload = {
      v: 1, status, ...retries,
      ...(errorText ? { diagnostic: errorText } : {}),
      ...(tools.length ? { tools, cwd: result.cwd } : {}),
      ...(droppedTools ? { droppedTools } : {}),
      ...(thought ? { thought } : {}),
      ...(needsThoughts ? { thoughts } : {}),
      ...(text ? { elapsedMs } : {}),
      ...(!text && result.metrics ? { metrics: result.metrics } : {}),
    }
    appendSynthetic(session, `${ACTIVITY_PREFIX}${randomUUID()}`, JSON.stringify(payload))
  }
  if (text) {
    const payload = {
      v: 1, text,
      ...(status !== 'completed' ? { status } : {}),
      ...(result.metrics ? { metrics: result.metrics } : {}),
    }
    const id = randomUUID()
    appendSynthetic(session, `${REPLY_PREFIX}${id}`, JSON.stringify(payload))
    appendSynthetic(session, `${FOOTER_PREFIX}${id}`, '')
  }
}

export async function apply(ctx, config) {
  const retryDelayMs = typeof config?.retryDelayMs === 'number' && Number.isFinite(config.retryDelayMs) && config.retryDelayMs >= 0
    ? config.retryDelayMs : undefined
  const configChatTimeoutMs = typeof config?.chatTimeoutMs === 'number' && Number.isFinite(config.chatTimeoutMs) && config.chatTimeoutMs > 0
    ? config.chatTimeoutMs : undefined
  const configIdleTimeoutMs = typeof config?.idleTimeoutMs === 'number' && Number.isFinite(config.idleTimeoutMs) && config.idleTimeoutMs >= 0
    ? config.idleTimeoutMs : undefined
  const configQuestionTimeoutMs = typeof config?.questionTimeoutMs === 'number' && Number.isFinite(config.questionTimeoutMs) && config.questionTimeoutMs > 0
    ? config.questionTimeoutMs : undefined
  const statsReady = ctx.sessionProjections.register(agyStatsProjection)
  let externalTurnHandle
  const externalTurnReady = Promise.resolve(ctx.sessionProjections.register(agyExternalTurnProjection))
    .then((handle) => { externalTurnHandle = handle; return handle })
  const owned = new AsyncLocalStorage()
  const lifetime = new AbortController()
  const active = new Map()
  const notices = []
  let noticeSeq = 0
  const fallbackTitles = new Map()
  const unconfirmed = new Set()
  const running = new Set()
  let catalogRequest
  let catalogBlocked = false
  let quotaRequest
  let quotaRequestGen = 0
  let quotaGeneration = 0
  let quotaCache = null
  let storage
  let settingsStorage
  let currentSettings = { ...DEFAULT_SETTINGS }
  let settingsLoaded = false

  function recordNotice(session, status, body) {
    if (!session?.id) return
    let title = ''
    try { title = ctx.get('sessionTitle')?.get(session)?.title ?? '' } catch {}
    notices.push({
      seq: ++noticeSeq,
      sessionId: session.id,
      ...(title ? { title } : {}),
      status,
      body: cleanNoticeBody(body),
      time: Date.now(),
    })
    if (notices.length > NOTICE_LIMIT) notices.splice(0, notices.length - NOTICE_LIMIT)
  }

  function isRoot(agent) {
    if (!agent || typeof agent.id !== 'string' || agent.session?.id !== agent.id || agent.session.header?.origin === 'subagent') return false
    if (ctx.agents.get(agent.id) !== agent) return false
    try { return ctx.subagents.rootOf(agent) === agent } catch { return false }
  }

  function tracked(operation) {
    const promise = Promise.resolve().then(operation)
    running.add(promise)
    void promise.then(() => running.delete(promise), () => running.delete(promise))
    return promise
  }

  function getSettingsStorage() {
    settingsStorage ??= Promise.resolve().then(() => ctx.storageDomain.open({
      name: 'agy_model_menu_settings', version: 1, layout: 'per-record',
      tables: { settings: { valueSchema: settingsSchema } },
    }))
    return settingsStorage
  }

  async function ensureSettings() {
    if (settingsLoaded) return currentSettings
    try {
      const table = (await getSettingsStorage()).table('settings')
      const stored = table.get('global')
      if (stored) {
        const parsed = settingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...stored })
        if (parsed.success) currentSettings = parsed.data
      }
      settingsLoaded = true
    } catch {
      // Storage unavailable or read-only: keep defaults without blocking chat.
    }
    return currentSettings
  }

  async function updateSettings(patch) {
    const validatedPatch = settingsPatchSchema.safeParse(patch)
    if (!validatedPatch.success) throw new UserError('插件设置参数无效或超出允许范围。')
    await ensureSettings()
    const merged = settingsSchema.safeParse({ ...currentSettings, ...validatedPatch.data })
    if (!merged.success) throw new UserError('插件设置参数无效或超出允许范围。')
    const table = (await getSettingsStorage()).table('settings')
    await table.put('global', merged.data)
    currentSettings = merged.data
    settingsLoaded = true
    quotaCache = null
    return currentSettings
  }

  function getStorage() {
    storage ??= Promise.resolve().then(() => ctx.storageDomain.open({
      name: 'agy_model_menu_sessions', version: 1, layout: 'per-record',
      tables: { sessions: { valueSchema: savedSchema } },
    }))
    return storage
  }

  function canAutoTitle(session) {
    try {
      const titles = ctx.get('sessionTitle')
      if (!titles) return false
      const current = titles.get(session)
      if (!current) return true
      const fallback = fallbackTitles.get(session.id)
      return fallback !== undefined && current.title === fallback
    } catch { return false }
  }

  function applyAutoTitle(session, rawTitle, isFallback = false) {
    try {
      const titles = ctx.get('sessionTitle')
      if (!titles || !canAutoTitle(session)) return false
      if (isFallback && titles.get(session)) return false
      const title = isFallback ? makeFallbackTitle(rawTitle) : cleanTitleText(rawTitle, TITLE_MAX_BYTES)
      if (!title) return false
      const snapshot = titles.rename(session, title)
      if (isFallback) fallbackTitles.set(session.id, snapshot?.title ?? title)
      else fallbackTitles.delete(session.id)
      return true
    } catch { return false }
  }

  ctx.effect(() => async () => {
    lifetime.abort()
    await Promise.allSettled(running)
    fallbackTitles.clear()
    if (storage) {
      try { await (await storage).close() } catch { ctx.logger?.warn?.('agy-model-menu: session storage close failed') }
    }
    if (settingsStorage) {
      try { await (await settingsStorage).close() } catch { ctx.logger?.warn?.('agy-model-menu: settings storage close failed') }
    }
  }, 'agy-model-menu: lifetime')

  ctx.effect(() => ctx.subagents.registerProvider({
    name: PROVIDER,
    capabilities: { agentOptions: false, agentPreset: false, outputSchema: false, depthLimit: false },
    inheritsParentContext: false,
    async start(request) {
      const run = owned.getStore()
      if (!run || run.started || active.get(request.parent?.id) !== run || request.parent !== run.parent
        || request.cwd !== run.directory.cwd || request.prompt !== run.prompt || !run.isOwner()) {
        throw new UserError('agy 只接受当前会话的显式 /agy-chat 命令。')
      }
      run.started = true
      if (!sameWorkspace(workspace(request.cwd), run.directory)) throw new UserError('agy 工作目录已变化；未发送消息。')
      return startAgy(ctx, request, run)
    },
  }), 'agy-model-menu: caller-only ACP provider')

  async function chat({ commandId, rawInput, agent, attachments, signal: source }) {
    let selection
    try { selection = parseCommand(rawInput) } catch (error) { return commandError(diagnostic(error)) }
    if (!selection.text.trim() && !attachments.length) return commandError('请输入消息或添加附件。')
    if (!isRoot(agent)) return commandError('只有当前打开的主会话可使用 /agy-chat。')
    const parentId = agent.id
    if (agent.status === 'running') return commandError('请等主会话当前回复结束后再发送给 agy。')
    if (unconfirmed.has(parentId)) return commandError('上次 agy 进程退出未确认，已暂停此会话。')
    if (active.has(parentId)) return commandError('请等本会话的 agy 回复结束后再发送。')
    const prompt = Object.freeze([
      ...(selection.text.trim() ? [Object.freeze({ type: 'text', text: selection.text })] : []), ...attachments,
    ])
    const effective = currentSettings
    const chatTimeoutMs = configChatTimeoutMs ?? (effective.chatTimeoutMin * 60_000)
    const idleTimeoutMs = configIdleTimeoutMs ?? (effective.idleTimeoutMin * 60_000)
    const questionTimeoutMs = configQuestionTimeoutMs ?? (effective.questionTimeoutMin * 60_000)
    const maxRetries = effective.maxRetries
    const retryBaseDelayMs = effective.retryBaseDelaySec * 1000
    const cancelController = new AbortController()
    const startedAt = performance.now()
    const budget = executionDeadline(chatTimeoutMs)
    const deadline = budget.signal
    const signal = AbortSignal.any([cancelController.signal, lifetime.signal, deadline])
    const admission = Promise.withResolvers()
    let petWork, task = null, waiting = 0
    const publishPet = (state, text) => {
      try { petWork?.update(state, text) } catch {} // optional integration must not interrupt ACP
    }
    const refreshPet = () => {
      if (!signal.aborted && run.isOwner()) publishPet(petWorkState(run.live, waiting), task)
    }
    const whileWaiting = async (operation) => {
      waiting++
      refreshPet()
      try { return await operation() } finally { waiting--; refreshPet() }
    }
    const pauseAndAsk = (request) => {
      const service = ctx.get('userQuestions')
      if (typeof service?.ask !== 'function') return undefined
      const resume = budget.pause()
      return whileWaiting(() => service.ask({ ...request, agent })).finally(resume)
    }
    const run = { parent: agent, commandId, prompt, selection, signal, cancelController, deadline,
      retryDelayMs, retryBaseDelayMs, maxRetries, idleTimeoutMs,
      admitted: admission.promise, started: false, prompted: false,
      live: { commandId, thought: '', thoughts: [], tools: [], droppedTools: 0, hasText: false },
      isOwner: () => !lifetime.signal.aborted && isRoot(agent),
      permissionMode: () => resolveAgyPermission(ctx, agent.session),
      ask: typeof ctx.get('userQuestions')?.ask === 'function' ? pauseAndAsk : undefined,
      async askForm(request) {
        const service = ctx.get('userQuestions')
        if (typeof service?.ask !== 'function') return undefined
        const resume = budget.pause()
        const wait = AbortSignal.any([request.signal, AbortSignal.timeout(questionTimeoutMs)])
        let onAbort
        const aborted = new Promise((_, reject) => {
          const fail = () => reject(Object.assign(new Error('question timed out or aborted'), { code: 'ASK_ABORTED' }))
          if (wait.aborted) { fail(); return }
          onAbort = fail
          wait.addEventListener('abort', onAbort, { once: true })
        })
        aborted.catch(() => {})
        try {
          const answer = await whileWaiting(() => Promise.race([
            Promise.resolve().then(() => service.ask({ ...request, agent, signal: wait })),
            aborted,
          ]))
          if (wait.aborted) throw Object.assign(new Error('question timed out or aborted'), { code: 'ASK_ABORTED' })
          return answer
        } finally {
          if (onAbort) wait.removeEventListener('abort', onAbort)
          resume()
        }
      },
      onProgress: (snapshot) => { run.live = { commandId, ...snapshot }; refreshPet() },
      onPlan(todos) {
        if (!run.isOwner() || signal.aborted) return
        task = petTask(todos)
        refreshPet()
        try {
          // A task list is UI state, not a DSH /goal that can schedule model turns.
          agent.session.append('todo/write', { todos })
        } catch {
          ctx.logger?.warn?.('agy-model-menu: failed to write plan to DSH session log')
        }
      },
      needsTitle: () => run.isOwner() && canAutoTitle(agent.session),
      onTitle: (title) => { if (run.isOwner()) applyAutoTitle(agent.session, title, false) },
      onPrompt: () => { run.prompted = true }, onUnconfirmedExit: () => unconfirmed.add(parentId),
    }
    active.set(parentId, run) // synchronous admission before the first await
    let table
    let key
    try {
      source?.throwIfAborted()
      signal.throwIfAborted()
      run.command = findAgy()
      if (!run.command) throw new UserError('未找到 agy 原生可执行文件。')
      key = createHash('sha256').update(parentId).digest('hex')
      try { table = (await getStorage()).table('sessions'); run.saved = table.get(key) } catch {
        throw new UserError('agy 会话状态不可用；未发送消息。')
      }
      source?.throwIfAborted()
      signal.throwIfAborted()
      if (!run.isOwner() || agent.status === 'running') throw new UserError('当前 DSH 会话不可发送 agy 消息。')
      const current = workspace(ctx.workingDirectory.get(agent.session))
      if (run.saved && (!sameWorkspace(run.saved, current) || run.saved.command !== run.command)) {
        throw new UserError('agy 原对话的目录或可执行文件已变化；请恢复原目录，或在新的 DSH 会话中开始对话。')
      }
      run.directory = current
    } catch (error) {
      budget.close()
      admission.resolve()
      active.delete(parentId)
      if (source?.aborted || signal.aborted) return commandError('agy 操作已取消。')
      return commandError(diagnostic(error))
    }

    // Fast-admit: return immediately so DSH clears the composer input and does
    // not hold an HTTP command RPC open for a multi-minute ACP turn.
    void tracked(async () => {
      let activation
      let onAbort
      let savedThisRun = false
      let petTerminal
      try { petWork = ctx.get('petSession7340', false)?.open(parentId) } catch {}
      refreshPet()
      run.save = async (sessionId) => {
        try {
          await table.put(key, { ...run.directory, sessionId, command: run.command })
          savedThisRun = true
        } catch {
          throw new UserError('未能保存 agy 原生会话；未发送消息。')
        }
      }
      try {
        activation = await owned.run(run, () => ctx.subagents.startActivation({
          provider: PROVIDER, parent: agent, cwd: run.directory.cwd, label: 'agy', prompt, signal, delivery: 'caller',
        }))
        onAbort = () => { void activation.dispose().catch(() => {}) }
        signal.addEventListener('abort', onAbort, { once: true })
        if (signal.aborted) onAbort()
        admission.resolve()
        const result = await activation.result
        let errorText
        if (deadline.aborted) errorText = `agy 回复达到总时限，已停止；已发起 ${result.retryCount ?? 0} 次自动重试，不再重发。`
        else if (result.stopReason === 'aborted') errorText = 'agy 回复已取消。'
        else if (result.stopReason === 'error') errorText = result.diagnostic || 'agy 未能完成此次回复。'
        if (run.isOwner()) {
          if (run.prompted && canAutoTitle(agent.session)) applyAutoTitle(agent.session, selection.text, true)
          try { mirror(agent.session, result, errorText, Math.round(performance.now() - startedAt)) } catch {
            ctx.logger?.warn?.('agy-model-menu: failed to write reply to DSH session log')
          }
          const notifyStatus = deadline.aborted || result.unconfirmedExit ? 'error' : result.stopReason
          if (notifyStatus === 'completed') petTerminal = 'success'
          else if (notifyStatus !== 'aborted') petTerminal = 'error'
          if (notifyStatus !== 'aborted') {
            const replyText = result.output.filter((block) => block.type === 'text').map((block) => block.text).join(' ')
            recordNotice(agent.session, notifyStatus, errorText || replyText)
          }
        }
      } catch (error) {
        const errorText = deadline.aborted ? 'agy 操作达到总时限，已停止，不再重发。'
          : signal.aborted ? 'agy 操作已取消。' : diagnostic(error)
        if (run.isOwner()) {
          try {
            mirror(agent.session, {
              stopReason: signal.aborted ? 'aborted' : 'error',
              retryCount: 0,
              output: [],
            }, errorText)
          } catch {}
          if (deadline.aborted || !signal.aborted) {
            petTerminal = 'error'
            recordNotice(agent.session, 'error', errorText)
          }
        }
      } finally {
        admission.resolve()
        if (onAbort) signal.removeEventListener('abort', onAbort)
        if (activation) await activation.dispose().catch(() => {})
        if (savedThisRun && !run.prompted) {
          try { await table.delete(key) } catch { unconfirmed.add(parentId) }
        }
        if (run.prompted) { quotaCache = null; quotaGeneration++ }
        if (petTerminal && run.isOwner()) publishPet(petTerminal, null)
        else { try { petWork?.dispose() } catch {} }
        budget.close()
        active.delete(parentId)
      }
    })
    const attachmentMeta = attachments.length
      ? JSON.stringify({ v: 1, attachments: attachments.map((block) => ({ type: block.type, attachment: block.attachment })) })
      : undefined
    return attachmentMeta ? { kind: 'success', text: attachmentMeta } : { kind: 'success' }
  }

  ctx.effect(() => ctx.commands.register({
    definitionId: COMMAND_DEFINITION, name: COMMAND, description: '将消息直接发送给当前会话的 Google Antigravity',
    input: { hint: '<模型|-> <强度|->，换行后输入消息', attachments: true }, recordInput: true,
    handler: (invocation) => tracked(() => chat(invocation)),
  }), 'agy-model-menu: native composer command')

  function fetchQuotaValue(force = false) {
    const ttlMs = (currentSettings.quotaCacheTtlSec ?? (QUOTA_TTL / 1000)) * 1000
    if (!force && quotaCache && Date.now() - quotaCache.updatedAt < ttlMs) {
      return Promise.resolve(quotaCache)
    }
    if (quotaRequest && (!force || quotaRequestGen === quotaGeneration)) {
      return quotaRequest
    }
    const gen = quotaGeneration
    const pending = tracked(async () => {
      try {
        const command = findAgy()
        if (!command) return null
        const cwd = workspace(process.cwd()).cwd
        const value = await loadQuota(ctx, command, cwd, lifetime.signal)
        if (value && gen === quotaGeneration) quotaCache = value
        return value
      } catch {
        return null
      } finally { if (quotaRequest === pending) quotaRequest = undefined }
    })
    quotaRequest = pending
    quotaRequestGen = gen
    return pending
  }

  ctx.inject(['petApi7340'], (scope) => {
    const balance = scope.petApi7340.balance
    if (typeof balance?.register !== 'function') return
    scope.effect(() => balance.register(createPetBalanceProvider(fetchQuotaValue,
      () => [...active.values()].some(run => run.prompted && !run.signal.aborted && run.isOwner()))), 'agy-model-menu: dsh-pet balance')
  })

  ctx.inject(['sessionController'], (scope) => {
    scope.effect(() => patchSessionController(scope, scope.sessionController, () => externalTurnHandle),
      'agy-model-menu: external turn session controller')
  })

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path: CATALOG,
    async handler(req, res) {
      const admission = ctx.connection.admit(req)
      const site = req.headers?.['sec-fetch-site']
      if (admission.peer?.principal?.kind !== 'owner' || (site && !['same-origin', 'none'].includes(site))) {
        return sendJson(res, admission.rejection ?? 403, { ok: false, error: { code: 'forbidden', message: 'Owner access required' } })
      }
      if (req.method !== 'GET') {
        res.setHeader('allow', 'GET')
        return sendJson(res, 405, { ok: false, error: { code: 'method', message: 'Method not allowed' } })
      }
      catalogRequest ??= tracked(async () => {
        try {
          const command = findAgy()
          if (catalogBlocked || !command) throw new Error(catalogBlocked ? 'catalog process unavailable' : 'agy executable missing')
          const cwd = workspace(process.cwd()).cwd
          const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(CATALOG_TIMEOUT)])
          const [value, quota] = await Promise.all([
            loadCatalog(ctx, command, cwd, signal, () => { catalogBlocked = true }),
            fetchQuotaValue(false).catch(() => null),
          ])
          if (quota && Array.isArray(value?.groups)) {
            for (const group of value.groups) {
              for (const model of group.models ?? []) {
                const q = resolveModelQuota(quota, model)
                if (q) model.quota = q
              }
            }
          }
          return { ok: true, value }
        } catch (error) {
          return { ok: false, error: { code: 'catalog', reason: failureReason(error), message: 'Model catalog is unavailable' } }
        } finally { catalogRequest = undefined }
      })
      sendJson(res, 200, await catalogRequest)
    },
  }), 'agy-model-menu: authenticated model catalog')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path: QUOTA,
    async handler(req, res) {
      const admission = ctx.connection.admit(req)
      const site = req.headers?.['sec-fetch-site']
      if (admission.peer?.principal?.kind !== 'owner' || (site && !['same-origin', 'none'].includes(site))) {
        return sendJson(res, admission.rejection ?? 403, { ok: false, error: { code: 'forbidden', message: 'Owner access required' } })
      }
      if (req.method !== 'GET') {
        res.setHeader('allow', 'GET')
        return sendJson(res, 405, { ok: false, error: { code: 'method', message: 'Method not allowed' } })
      }
      let force = false
      try { force = new URL(req.url ?? QUOTA, 'http://localhost').searchParams.get('force') === '1' } catch {}
      const value = await fetchQuotaValue(force)
      sendJson(res, 200, { ok: true, value })
    },
  }), 'agy-model-menu: authenticated model quota')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path: LIVE,
    async handler(req, res) {
      const admission = ctx.connection.admit(req)
      const site = req.headers?.['sec-fetch-site']
      if (admission.peer?.principal?.kind !== 'owner' || (site && !['same-origin', 'none'].includes(site))) {
        return sendJson(res, admission.rejection ?? 403, { ok: false, error: { code: 'forbidden', message: 'Owner access required' } })
      }
      if (req.method !== 'GET') {
        res.setHeader('allow', 'GET')
        return sendJson(res, 405, { ok: false, error: { code: 'method', message: 'Method not allowed' } })
      }
      let sessionId = ''
      let all = false
      let sinceParam = null
      try {
        const parsed = new URL(req.url ?? LIVE, 'http://localhost')
        sessionId = parsed.searchParams.get('sessionId') ?? ''
        all = parsed.searchParams.get('all') === '1'
        sinceParam = parsed.searchParams.get('since')
      } catch {}
      if (all) {
        if (sinceParam === null) return sendJson(res, 200, { ok: true, value: [...active.keys()] })
        const since = sinceParam === 'init' ? noticeSeq : Number(sinceParam)
        const pendingNotices = Number.isSafeInteger(since) && since >= 0
          ? notices.filter((entry) => entry.seq > since)
          : []
        return sendJson(res, 200, { ok: true, value: [...active.keys()], cursor: noticeSeq, notices: pendingNotices })
      }
      const run = sessionId ? active.get(sessionId) : undefined
      sendJson(res, 200, { ok: true, value: run?.live ?? null })
    },
  }), 'agy-model-menu: authenticated live progress')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path: SETTINGS,
    async handler(req, res) {
      const admission = ctx.connection.admit(req)
      const site = req.headers?.['sec-fetch-site']
      if (admission.peer?.principal?.kind !== 'owner' || (site && !['same-origin', 'none'].includes(site))) {
        return sendJson(res, admission.rejection ?? 403, { ok: false, error: { code: 'forbidden', message: 'Owner access required' } })
      }
      if (req.method === 'GET') {
        const value = await ensureSettings()
        return sendJson(res, 200, { ok: true, value, defaults: DEFAULT_SETTINGS })
      }
      if (req.method === 'PUT') {
        try {
          const body = await readJsonBody(req)
          const value = await updateSettings(body)
          return sendJson(res, 200, { ok: true, value, defaults: DEFAULT_SETTINGS })
        } catch (error) {
          const message = error instanceof UserError ? error.message : '保存插件设置失败。'
          return sendJson(res, error instanceof UserError ? 400 : 500, { ok: false, error: { code: 'settings', message } })
        }
      }
      res.setHeader('allow', 'GET, PUT')
      return sendJson(res, 405, { ok: false, error: { code: 'method', message: 'Method not allowed' } })
    },
  }), 'agy-model-menu: authenticated plugin settings')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path: CANCEL,
    async handler(req, res) {
      const admission = ctx.connection.admit(req)
      const site = req.headers?.['sec-fetch-site']
      if (admission.peer?.principal?.kind !== 'owner' || (site && !['same-origin', 'none'].includes(site))) {
        return sendJson(res, admission.rejection ?? 403, { ok: false, error: { code: 'forbidden', message: 'Owner access required' } })
      }
      if (req.method !== 'POST') {
        res.setHeader('allow', 'POST')
        return sendJson(res, 405, { ok: false, error: { code: 'method', message: 'Method not allowed' } })
      }
      let sessionId = ''
      try { sessionId = new URL(req.url ?? CANCEL, 'http://localhost').searchParams.get('sessionId') ?? '' } catch {}
      const run = sessionId ? active.get(sessionId) : undefined
      if (run) run.cancelController.abort()
      sendJson(res, 200, { ok: true, cancelled: Boolean(run) })
    },
  }), 'agy-model-menu: authenticated cancel')
  await Promise.all([statsReady, externalTurnReady, ensureSettings()])
}
