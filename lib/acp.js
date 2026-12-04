/* ACP SDK transport and lifecycle adapted from @kiritoko1029/dsh-multi-agent (MIT).
 * See MIT-NOTICES.txt. This plugin deliberately exposes no client fs, terminal,
 * MCP, authentication, or delegated-tool endpoints to agy. Native human
 * interaction is limited to permission and session-scoped question forms.
 */
import { randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import { isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'
import { PROTOCOL_VERSION, client, methods, ndJsonStream } from '@agentclientprotocol/sdk'
import { UserError, failureReason, safeId } from './contract.js'
import { requestPermission } from './permission.js'
import { requestElicitation } from './elicitation.js'
import { createActivity } from './activity.js'
import { createPlanTracker } from './plan.js'
import { idleWatch } from './deadline.js'
import { readContext, readUsage } from './stats.js'

const EOF_MS = 1500
const TERMINATE_MS = 3500
const TITLE_GRACE_MS = 4000
const MAX_PROMPT_RETRIES = 5
const RETRY_BASE_DELAY_MS = 1000
const RETRY_MAX_DELAY_MS = 5000
const CONTINUE_PROMPT = '上一步请求因临时错误中断，请从中断处继续完成刚才的任务。'
const OUTPUT_LIMIT = 256 * 1024
const THOUGHT_LIMIT = 64 * 1024
const IMAGE_LIMIT = 16 * 1024 * 1024
const MAX_MODELS = 64
const { initialize, session: rpc } = methods.agent

function cleanInline(value, limit) {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, limit)
    : ''
}

function cleanBlock(value) {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, '')
    : ''
}

function connect(ctx, command, cwd, signal, bind) {
  signal.throwIfAborted()
  const child = ctx.subprocess.spawn({
    argv: [command, 'acp'], cwd,
    stdio: { stdin: 'pipe', stdout: 'pipe', stderr: 'ignore' },
    graceMs: 1500,
  })
  const connection = new AbortController()
  let closePromise
  const close = () => closePromise ??= (async () => {
    try { child.stdin?.end() } catch { /* terminate below */ }
    try { if (await child.waitForExit(AbortSignal.timeout(EOF_MS))) return } catch { /* terminate below */ }
    child.terminate()
    if (!await child.waitForExit(AbortSignal.timeout(TERMINATE_MS))) throw new UserError('未能确认 agy 进程已退出。')
  })()
  let rejectAbort
  const aborted = new Promise((_, reject) => { rejectAbort = reject })
  const onAbort = () => rejectAbort(signal.reason)
  signal.addEventListener('abort', onAbort, { once: true })
  if (signal.aborted) onAbort()
  // Observe child exit even when setup fails before the first wire request.
  const exited = child.done.then(() => { connection.abort(); throw new Error('ACP subprocess exited') })
  const stop = Promise.race([aborted, exited])
  stop.catch(() => {})
  const dispose = async () => {
    signal.removeEventListener('abort', onAbort)
    connection.abort()
    await close()
  }
  try {
    if (!child.stdin || !child.stdout) throw new Error('ACP pipe unavailable')
    // Error/destroy during an abort must not become a process-level exception.
    child.stdin.on('error', () => {})
    child.stdout.on('error', () => {})
    const output = new WritableStream({
      write(chunk) {
        if (connection.signal.aborted || child.stdin.writableEnded || child.stdin.destroyed) return
        return new Promise((resolve, reject) => {
          child.stdin.write(chunk, (err) => {
            if (!err || connection.signal.aborted || child.stdin.writableEnded || child.stdin.destroyed) resolve()
            else reject(err)
          })
        })
      },
    })
    const agent = bind(client({ name: 'dsh-agy-model-menu' }), connection.signal)
      .connect(ndJsonStream(output, Readable.toWeb(child.stdout))).agent
    const use = (operation) => {
      signal.throwIfAborted()
      return Promise.race([operation(), stop])
    }
    return { agent, use, dispose }
  } catch (error) {
    return Promise.reject(dispose().then(() => { throw error }))
  }
}

async function open(ctx, command, cwd, signal, bind = (builder) => builder) {
  return await connect(ctx, command, cwd, signal, bind)
}

function option(session, id) {
  if (!Array.isArray(session?.configOptions)) return undefined
  return session.configOptions.find((item) => item?.id === id && item?.category === id)
}

async function configure(acp, sessionId, session, id, value) {
  const fail = id === 'model' ? 'agy 未确认所选模型，请重新选择。' : 'agy 未确认所选推理强度，请重新选择。'
  const setting = option(session, id)
  if (!Array.isArray(setting?.options) || !setting.options.some((entry) => entry?.value === value)) throw new UserError(fail)
  const result = await acp.use(() => acp.agent.request(rpc.setConfigOption, { sessionId, configId: id, value }))
  if (option(result, id)?.currentValue !== value) throw new UserError(fail)
  return result
}

function initializeAcp(acp, questions = false) {
  return acp.use(async () => {
    const clientCapabilities = questions ? { elicitation: { form: {} } } : {}
    const result = await acp.agent.request(initialize, { protocolVersion: PROTOCOL_VERSION, clientCapabilities })
    if (result.protocolVersion !== PROTOCOL_VERSION) throw new UserError('agy ACP 协议版本不兼容。')
    return result.agentCapabilities ?? {}
  })
}

function newSession(acp, cwd) {
  return acp.use(() => acp.agent.request(rpc.new, { cwd, mcpServers: [] }))
}

function validSessionId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= 1024 && !/[\u0000-\u001f\u007f]/u.test(id)
}

async function toPrompt(ctx, prompt, capabilities, signal) {
  const blocks = []
  let imageBytes = 0
  for (const block of prompt) {
    signal.throwIfAborted()
    if (block.type === 'text') { blocks.push({ type: 'text', text: block.text }); continue }
    const store = ctx.get('attachments')
    if (!store) throw new UserError('当前会话的附件存储不可用。')
    const ref = block.attachment
    if (block.type === 'image' && capabilities?.image === true) {
      imageBytes += ref.bytes
      if (imageBytes > IMAGE_LIMIT) throw new UserError('agy 图片附件总量超过 16 MiB。')
      const image = await store.readImage(ref, signal)
      blocks.push({ type: 'image', data: Buffer.from(image.data).toString('base64'), mimeType: image.ref.mediaType })
    } else {
      // ResourceLink is part of ACP's baseline prompt contract. Use only a
      // location issued by the verified DSH attachment store, never user text.
      const path = block.type === 'image' ? store.imageHostPath(ref) : store.fileHostPath(ref)
      if (typeof path !== 'string' || !isAbsolute(path)) throw new UserError('agy 无法访问此附件。')
      blocks.push({ type: 'resource_link', uri: pathToFileURL(path).href, name: ref.name || 'image', size: ref.bytes,
        mimeType: ref.mediaType || 'application/octet-stream' })
    }
  }
  return blocks
}

const ERROR_TAIL_LIMIT = 8 * 1024
const ERROR_DETAIL_LIMIT = 4
const RAW_ERROR_NAMES = new Set([
  'UNKNOWN', 'INVALID_ARGUMENT', 'DEADLINE_EXCEEDED', 'NOT_FOUND', 'ALREADY_EXISTS', 'PERMISSION_DENIED',
  'RESOURCE_EXHAUSTED', 'FAILED_PRECONDITION', 'ABORTED', 'OUT_OF_RANGE', 'UNIMPLEMENTED', 'INTERNAL',
  'UNAVAILABLE', 'DATA_LOSS', 'UNAUTHENTICATED',
])
const PERMANENT_RPC_CODE = /^(?:400|401|403)$/u
const PERMANENT_JSONRPC_CODES = new Set([-32600, -32601, -32602])
const PERMANENT_ERROR_NAME = /^(?:UNAUTHENTICATED|PERMISSION_DENIED|FAILED_PRECONDITION|INVALID_ARGUMENT)\b/u
const PERMANENT_RPC_TEXT = /\b(?:UNAUTHENTICATED|PERMISSION_DENIED|FAILED_PRECONDITION|INVALID_ARGUMENT)\b|user location is not supported|region not supported/iu

function findAgyOutputError(output, allowBare) {
  const body = output.trimEnd()
  let end = body.length
  // A trailer may contain a few indented/labeled detail lines. Do not scan
  // arbitrary prose for mentions of HTTP status codes or error names.
  for (let details = 0; end > 0 && details <= ERROR_DETAIL_LIMIT; details++) {
    const start = body.lastIndexOf('\n', end - 1) + 1
    const line = body.slice(start, end).trimEnd()
    const heading = line.trimStart()
    const marker = /^⚠\uFE0F?[ \t]*/u.exec(heading)
    const bare = allowBare && !body.slice(0, start).trim() && !/^[ \t]{2}|^\t/u.test(line)
    if (marker || bare) {
      const first = heading.slice(marker?.[0].length ?? 0)
      const structured = /^([A-Z][A-Z0-9_]{2,})[ \t]*\(code[ \t]+[45]\d\d\):[ \t]*(.*)$/u.exec(first)
      if ((structured && (marker || RAW_ERROR_NAMES.has(structured[1])) && (structured[2] || details))
        || (!details && /^Agent execution terminated due to error\.?$/u.test(first))) {
        const detail = body.slice(end).trim()
        return { message: cleanInline(detail ? `${first} ${detail}` : first, 240), start }
      }
    }
    if (!/^(?:[ \t]{2,}\S|\t\S|(?:Details?|Request ID|Reason):[ \t]+\S)/iu.test(line) || !start) break
    end = start - 1
  }
  return null
}

export function detectAgyOutputError(output) {
  if (typeof output !== 'string' || !output.trim()) return null
  const detected = findAgyOutputError(output, true)
  return detected ? { message: detected.message, cleanOutput: output.slice(0, detected.start).trimEnd() } : null
}

export function isRetryableAgyError(message) {
  if (typeof message !== 'string') return true
  const heading = message.trimStart().replace(/^⚠\uFE0F?\s*/u, '')
  return !PERMANENT_ERROR_NAME.test(heading) && !/^[A-Z][A-Z0-9_]{2,}\s*\(code\s+(?:400|401|403)\):/u.test(heading)
}

function isRetryableRpcError(error) {
  if (error?.name === 'RequestError') {
    if (PERMANENT_JSONRPC_CODES.has(error.code)) return false
    // ACP's negative JSON-RPC codes are distinct from upstream HTTP codes.
    // Some peers carry the latter on the envelope, others in data/message.
    for (const payload of [error, error.data, error.data?.error]) {
      if (typeof payload === 'string') {
        if (!isRetryableAgyError(payload) || PERMANENT_RPC_TEXT.test(payload)) return false
        continue
      }
      if ([payload?.code, payload?.status, payload?.statusCode].some((code) => (
        (typeof code === 'number' || typeof code === 'string') && PERMANENT_RPC_CODE.test(String(code))
      ))) return false
      if (typeof payload?.status === 'string' && PERMANENT_ERROR_NAME.test(payload.status)) return false
      if (typeof payload?.message === 'string') {
        const text = payload.message.trim()
        if (!isRetryableAgyError(text) || PERMANENT_RPC_TEXT.test(text)
          || /^(?:(?:HTTP(?:\/\d(?:\.\d)?)?|status(?: code)?)\s*[:=]?\s*)?(?:400|401|403)(?=\s|:|$)/iu.test(text)) return false
      }
    }
  }
  const reason = failureReason(error)
  return reason !== 'auth' && reason !== 'missing'
}

function comparablePrompt(blocks) {
  // ACP history cannot prove that an attachment was received just by replaying
  // its caption. Fail closed for non-text prompts with an uncertain outcome.
  const text = blocks.length === 1 && blocks[0].type === 'text' ? blocks[0].text : undefined
  return typeof text === 'string' && text.trim() && text.length <= ERROR_TAIL_LIMIT ? text : undefined
}

function loadHistoryTracker(originalPrompt) {
  const counts = new Map([[CONTINUE_PROMPT, 0]])
  const original = comparablePrompt(originalPrompt)
  if (original !== undefined) counts.set(original, 0)
  let text = ''
  let inUserTurn = false
  let comparable = true
  let lastUser
  const finishUserTurn = () => {
    if (!inUserTurn) return
    lastUser = comparable && counts.has(text) ? text : undefined
    if (lastUser !== undefined) counts.set(lastUser, counts.get(lastUser) + 1)
    text = ''
    inUserTurn = false
    comparable = true
  }
  return {
    push(update) {
      if (update.sessionUpdate === 'user_message_chunk') {
        inUserTurn = true
        if (!comparable) return
        if (update.content?.type !== 'text' || typeof update.content.text !== 'string'
          || text.length + update.content.text.length > ERROR_TAIL_LIMIT) {
          comparable = false
          return
        }
        text += update.content.text
      } else if (['agent_message_chunk', 'agent_thought_chunk', 'tool_call', 'tool_call_update'].includes(update.sessionUpdate)) {
        finishUserTurn()
      }
    },
    finish() { finishUserTurn(); return { counts, lastUser } },
  }
}

function waitRetryDelay(attempt, signal, customDelayMs, baseDelayMs = RETRY_BASE_DELAY_MS) {
  const base = typeof baseDelayMs === 'number' && Number.isFinite(baseDelayMs) && baseDelayMs >= 0
    ? baseDelayMs : RETRY_BASE_DELAY_MS
  const maxDelay = Math.max(RETRY_MAX_DELAY_MS, base * 3)
  const ms = typeof customDelayMs === 'number' && Number.isFinite(customDelayMs) && customDelayMs >= 0
    ? customDelayMs
    : Math.min(maxDelay, base * attempt)
  if (ms <= 0) {
    signal.throwIfAborted()
    return Promise.resolve()
  }
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return }
    const onAbort = () => { clearTimeout(timer); reject(signal.reason) }
    const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve() }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

export async function startAgy(ctx, request, run) {
  const controller = new AbortController()
  const signal = AbortSignal.any([request.signal, run.signal, controller.signal])
  let activeAcp = null
  let id
  let loading = null
  let activeIdle = null
  let hasHistory = false
  let loadedHistory
  let collecting = false
  let priorOutput = ''
  let attemptOutput = ''
  let attemptTail = ''
  let attemptLength = 0
  let tailStartsAtLine = true
  const detectAttemptError = () => {
    const offset = tailStartsAtLine ? 0 : attemptTail.indexOf('\n') + 1
    if (!tailStartsAtLine && !offset) return null
    const start = attemptLength - attemptTail.length + offset
    const error = findAgyOutputError(attemptTail.slice(offset), start === 0)
    return error && { ...error, start: start + error.start }
  }
  let truncated = false
  const thoughtSegments = []
  let thoughtLength = 0
  let thoughtTruncated = false
  let nextThoughtId = 0
  let breakThought = false
  const buildThoughts = () => {
    const items = thoughtSegments
      .filter((seg) => seg.text.trim().length > 0)
      .map((seg) => ({ id: seg.id, text: seg.text, afterTools: seg.afterTools }))
    if (thoughtTruncated && items.length) {
      items[items.length - 1] = {
        ...items[items.length - 1],
        text: `${items[items.length - 1].text}\n[思考过长，已截断]`,
      }
    }
    return items
  }
  const joinThoughts = (items) => items.map((seg) => seg.text).join('\n\n')
  const activity = createActivity()
  const plan = createPlanTracker()
  const updatePlan = update => {
    const todos = plan.update(update)
    if (todos !== undefined) run.onPlan(todos)
  }
  const activeTools = activity.active
  let pauseToolIdle = null
  let asking = false
  let receivedTitle = false
  let titleWaiter = null
  let retryState = null
  let context
  let usage
  const notifyProgress = () => {
    if (!run.onProgress) return
    const thoughts = buildThoughts()
    run.onProgress({
      thought: joinThoughts(thoughts),
      ...(thoughts.length ? { thoughts } : {}),
      tools: activity.snapshot(),
      droppedTools: activity.dropped,
      cwd: run.directory.cwd,
      hasText: priorOutput.length > 0 || attemptOutput.length > 0,
      ...(retryState ? { retry: retryState } : {}),
      ...(context ? { context } : {}),
    })
  }
  const syncToolIdle = () => {
    if (activeTools.size > 0) {
      if (!pauseToolIdle && activeIdle) pauseToolIdle = activeIdle.pause()
    } else if (pauseToolIdle) {
      const resume = pauseToolIdle
      pauseToolIdle = null
      resume()
    }
  }
  const bindClient = (builder, connectionSignal) => builder
    .onNotification(methods.client.session.update, ({ params }) => {
      if (params.sessionId !== id) return Promise.resolve()
      const update = params.update
      if (update.sessionUpdate === 'session_info_update' && typeof update.title === 'string') {
        const nextTitle = cleanInline(update.title, 160)
        if (nextTitle && !/^\(?untitled\)?$/iu.test(nextTitle)) {
          receivedTitle = true
          run.onTitle?.(nextTitle)
          titleWaiter?.()
        }
        return Promise.resolve()
      }
      if (loading) {
        loading.push(update)
        if ((update.sessionUpdate === 'agent_message_chunk' || update.sessionUpdate === 'user_message_chunk')
          && update.content?.type === 'text' && update.content.text?.trim()) hasHistory = true
      }
      if (!collecting) return Promise.resolve()
      if (update.sessionUpdate === 'usage_update') {
        activeIdle?.touch()
        const sample = readContext(update)
        if (sample) { retryState = null; context = sample; notifyProgress() }
      } else if (update.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text') {
        activeIdle?.touch()
        retryState = null
        const text = update.content.text
        const combinedLength = attemptTail.length + text.length
        const evicted = combinedLength - ERROR_TAIL_LIMIT
        if (evicted > 0) {
          const boundary = evicted - 1
          tailStartsAtLine = (boundary < attemptTail.length ? attemptTail[boundary] : text[boundary - attemptTail.length]) === '\n'
          attemptTail = text.length >= ERROR_TAIL_LIMIT ? text.slice(-ERROR_TAIL_LIMIT) : attemptTail.slice(evicted) + text
        } else { attemptTail += text }
        attemptLength += text.length
        const remaining = OUTPUT_LIMIT - priorOutput.length - attemptOutput.length
        if (text.length > remaining) truncated = true
        if (remaining > 0) attemptOutput += text.slice(0, remaining)
        notifyProgress()
      } else if (update.sessionUpdate === 'agent_thought_chunk' && update.content?.type === 'text') {
        activeIdle?.touch()
        retryState = null
        const text = cleanBlock(update.content.text)
        const remaining = THOUGHT_LIMIT - thoughtLength
        if (text.length > remaining) thoughtTruncated = true
        const chunk = remaining > 0 ? text.slice(0, remaining) : ''
        if (chunk.length > 0) {
          const afterTools = activity.snapshot().length
          const last = thoughtSegments.at(-1)
          if (!last || breakThought || last.afterTools !== afterTools) {
            if (chunk.trim().length > 0) {
              thoughtSegments.push({ id: `thought-${nextThoughtId++}`, text: chunk, afterTools })
              thoughtLength += chunk.length
              breakThought = false
            }
          } else {
            last.text += chunk
            thoughtLength += chunk.length
          }
        }
        notifyProgress()
      } else if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
        activeIdle?.touch()
        retryState = null
        updatePlan(update)
        if (activity.update(update)) {
          syncToolIdle()
          notifyProgress()
        }
      } else if (update.sessionUpdate === 'plan') {
        activeIdle?.touch()
        retryState = null
        updatePlan(update)
        notifyProgress()
      }
      return Promise.resolve()
    })
    .onRequest(methods.client.elicitation.create, async ({ params, signal: incoming }) => {
      if (asking || !collecting || params?.sessionId !== id) return { action: 'cancel' }
      asking = true
      const resumeIdle = activeIdle?.pause()
      try {
        return await requestElicitation(params, {
          sessionId: id, isActive: () => collecting, isOwner: run.isOwner,
          signal: AbortSignal.any([signal, incoming, connectionSignal]), ask: run.ask ? run.askForm : undefined,
        })
      } finally { asking = false; resumeIdle?.() }
    })
    .onRequest(methods.client.session.requestPermission, async ({ params, signal: incoming }) => {
      if (asking) return { outcome: { outcome: 'cancelled' } }
      asking = true
      const resumeIdle = activeIdle?.pause()
      try {
        const ask = run.ask && ((prompt) => {
          activity.permission(params)
          syncToolIdle()
          notifyProgress()
          return run.ask(prompt)
        })
        const result = await requestPermission(params, {
          sessionId: id, isActive: () => collecting, isOwner: run.isOwner,
          signal: AbortSignal.any([signal, incoming, connectionSignal]), ask, mode: run.permissionMode,
        })
        if (collecting && params?.sessionId === id) {
          activity.permission(params, result)
          notifyProgress()
        }
        return result
      } finally { asking = false; resumeIdle?.() }
    })
  const onAbort = () => {
    if (activeAcp && id !== undefined) activeAcp.agent.notify(rpc.cancel, { sessionId: id }).catch(() => {})
  }
  signal.addEventListener('abort', onAbort, { once: true })
  if (signal.aborted) onAbort()
  try {
    activeAcp = await open(ctx, run.command, run.directory.cwd, signal, bindClient)
    const capabilities = await initializeAcp(activeAcp, Boolean(run.ask))
    let session
    if (run.saved) {
      if (capabilities.loadSession !== true) throw new UserError('agy 未提供原生续接能力；未发送消息。')
      id = run.saved.sessionId
      hasHistory = false
      const tracker = loadHistoryTracker(request.prompt)
      loading = tracker
      try {
        session = await activeAcp.use(() => activeAcp.agent.request(rpc.load, { sessionId: id, cwd: run.directory.cwd, mcpServers: [] }))
      } finally { loading = null }
      loadedHistory = tracker.finish()
      if ((session?.sessionId !== undefined && session.sessionId !== id) || !hasHistory) {
        throw new UserError('agy 未验证原对话历史；未发送消息，也未另开对话。')
      }
    } else {
      session = await newSession(activeAcp, run.directory.cwd)
      id = session?.sessionId
      if (!validSessionId(id)) { id = undefined; throw new Error('Invalid native session ID') }
      loadedHistory = loadHistoryTracker(request.prompt).finish()
    }
    if (run.selection.model !== undefined) session = await configure(activeAcp, id, session, 'model', run.selection.model)
    if (run.selection.effort !== undefined) session = await configure(activeAcp, id, session, 'thought_level', run.selection.effort)
    // Effort may change the active variant, but must not silently change the selected model family.
    if (run.selection.model !== undefined && option(session, 'model')?.currentValue !== run.selection.model) {
      throw new UserError('agy 未确认所选模型，请重新选择。')
    }
    const prompt = await activeAcp.use(() => toPrompt(ctx, request.prompt, capabilities.promptCapabilities, signal))
    const result = (async () => {
      let stopReason = 'error'
      let diagnostic
      let unconfirmedExit = false
      let retryCount = 0
      const disposeCurrent = async () => {
        const current = activeAcp
        activeAcp = null
        if (!current) return true
        try {
          await current.dispose()
          return true
        } catch {
          run.onUnconfirmedExit()
          unconfirmedExit = true
          diagnostic = '未能确认 agy 进程已退出；为防止重复运行，已停止此会话的新请求。'
          stopReason = 'error'
          return false
        }
      }
      try {
        await activeAcp.use(() => run.admitted)
        if (!run.saved) await run.save(id)
        if (!run.isOwner()) throw new UserError('当前 DSH 会话已关闭；未发送消息。')
        const originalText = comparablePrompt(prompt)
        const maxRetries = Number.isInteger(run.maxRetries) && run.maxRetries >= 0 ? run.maxRetries : MAX_PROMPT_RETRIES
        let currentPrompt = prompt
        let attemptNum = 0
        let turnConfirmed = false
        let lastErrorText = ''
        while (true) {
          attemptOutput = ''
          attemptTail = ''
          attemptLength = 0
          tailStartsAtLine = true
          pauseToolIdle = null
          context = undefined
          usage = undefined
          const toolsBefore = activity.size
          const planBefore = plan.revision
          const thoughtBefore = thoughtLength
          let promptAccepted = false
          let retryable = false
          try {
            if (attemptNum > 0) {
              retryState = { attempt: attemptNum, max: maxRetries }
              notifyProgress()
              await waitRetryDelay(attemptNum, signal, run.retryDelayMs, run.retryBaseDelayMs)
              if (!run.isOwner()) throw new UserError('当前 DSH 会话已关闭；未发送消息。')
              activeAcp = await open(ctx, run.command, run.directory.cwd, signal, bindClient)
              const retryCaps = await initializeAcp(activeAcp, Boolean(run.ask))
              if (!id || retryCaps.loadSession !== true) {
                throw new UserError('agy 未提供原生续接能力；为避免重复执行，未自动重试，也未另开对话。')
              }
              hasHistory = false
              const tracker = loadHistoryTracker(prompt)
              loading = tracker
              let retrySession
              try {
                retrySession = await activeAcp.use(() => activeAcp.agent.request(rpc.load, { sessionId: id, cwd: run.directory.cwd, mcpServers: [] }))
              } finally { loading = null }
              const reloaded = tracker.finish()
              if ((retrySession?.sessionId !== undefined && retrySession.sessionId !== id) || !hasHistory) {
                throw new UserError('agy 未验证原对话历史；为避免重复执行，未自动重试，也未另开对话。')
              }
              if (!turnConfirmed) {
                const verified = originalText !== undefined
                  && reloaded.lastUser === originalText
                  && (reloaded.counts.get(originalText) ?? 0) > (loadedHistory?.counts.get(originalText) ?? 0)
                if (!verified) {
                  throw new UserError('agy 请求中断且原对话历史无法确认本轮消息已送达；为避免重复执行，未自动重试。')
                }
                loadedHistory = reloaded
                turnConfirmed = true
              }
              currentPrompt = [{ type: 'text', text: CONTINUE_PROMPT }]
              if (run.selection.model !== undefined) retrySession = await configure(activeAcp, id, retrySession, 'model', run.selection.model)
              if (run.selection.effort !== undefined) retrySession = await configure(activeAcp, id, retrySession, 'thought_level', run.selection.effort)
              if (run.selection.model !== undefined && option(retrySession, 'model')?.currentValue !== run.selection.model) {
                throw new UserError('agy 未确认所选模型，请重新选择。')
              }
            }
            const response = await activeAcp.use(() => {
              run.onPrompt()
              if (attemptNum > 0) retryCount++
              collecting = true
              const stalled = new Promise((_, reject) => {
                activeIdle = idleWatch(run.idleTimeoutMs, () => {
                  if (activeAcp && id !== undefined) activeAcp.agent.notify(rpc.cancel, { sessionId: id }).catch(() => {})
                  reject(new Error('agy 长时间无响应（已超过空闲时限）。'))
                })
              })
              stalled.catch(() => {})
              const promptReq = activeAcp.agent.request(rpc.prompt, { sessionId: id, prompt: currentPrompt })
              promptReq.catch(() => {})
              return Promise.race([promptReq, stalled])
            })
            activeIdle?.stop()
            activeIdle = null
            pauseToolIdle = null
            collecting = false
            promptAccepted = true
            turnConfirmed = true
            usage = readUsage(response.usage)
            stopReason = ({ end_turn: 'completed', max_tokens: 'max-tokens', refusal: 'refusal', cancelled: 'aborted' })[response.stopReason] ?? 'error'
            activity.finish(stopReason === 'aborted' ? 'cancelled' : 'interrupted')
            if (response.stopReason === 'end_turn') {
              const detected = detectAttemptError()
              if (detected) {
                stopReason = 'error'
                lastErrorText = detected.message
                const clean = attemptOutput.slice(0, Math.min(detected.start, attemptOutput.length)).trimEnd()
                if (clean) priorOutput = priorOutput ? `${priorOutput}\n\n${clean}` : clean
                attemptOutput = ''
                retryable = isRetryableAgyError(detected.message)
              } else {
                retryState = null
                if (!receivedTitle && !signal.aborted && run.needsTitle?.()) {
                  let timer
                  let done
                  try {
                    await activeAcp.use(() => new Promise((resolve) => {
                      done = resolve
                      timer = setTimeout(resolve, TITLE_GRACE_MS)
                      titleWaiter = resolve
                    }))
                  } catch {
                    // Best-effort wait; abort or early exit simply proceeds to reply delivery.
                  } finally {
                    clearTimeout(timer)
                    if (titleWaiter === done) titleWaiter = null
                  }
                }
                break
              }
            } else if (stopReason !== 'error') {
              break
            } else {
              lastErrorText = 'agy 未能完成此次回复。'
              retryable = true
            }
          } catch (error) {
            activeIdle?.stop()
            activeIdle = null
            pauseToolIdle = null
            collecting = false
            if (signal.aborted) {
              stopReason = 'aborted'
              retryable = false
            } else if (error instanceof UserError) {
              stopReason = 'error'
              lastErrorText = error.message
              retryable = false
            } else {
              stopReason = 'error'
              const reason = failureReason(error)
              const rawMsg = cleanInline(error?.message, 240)
              lastErrorText = reason === 'auth' ? 'agy 原生登录未通过；请在 Antigravity 中检查登录状态。'
                : reason === 'missing' ? '未找到 agy 原生可执行文件。'
                  : (rawMsg || 'agy 暂不可用或 ACP 请求失败。')
              retryable = isRetryableRpcError(error)
            }
          }
          activity.finish(stopReason === 'aborted' ? 'cancelled' : 'interrupted')
          if (!await disposeCurrent()) break
          const observed = promptAccepted || activity.size > toolsBefore || plan.revision !== planBefore
             || thoughtLength > thoughtBefore || attemptLength > 0
          if (observed) turnConfirmed = true
          if (stopReason === 'error' && retryable && !signal.aborted && run.isOwner() && attemptNum < maxRetries) {
            const detected = detectAttemptError()
            const partial = detected
              ? attemptOutput.slice(0, Math.min(detected.start, attemptOutput.length)).trimEnd()
              : attemptOutput.trimEnd()
            if (partial && attemptOutput.trim()) priorOutput = priorOutput ? `${priorOutput}\n\n${partial}` : partial
            attemptOutput = ''
            breakThought = true
            activity.nextAttempt()
            plan.nextAttempt()
            attemptNum++
            continue
          }
          if (stopReason === 'error') {
            diagnostic = retryCount > 0 && lastErrorText
              ? `已自动重试 ${retryCount} 次仍失败：${lastErrorText}`
              : (lastErrorText || 'agy 未能完成此次回复。')
          }
          break
        }
      } catch (error) {
        stopReason = signal.aborted ? 'aborted' : 'error'
        if (error instanceof UserError) diagnostic = error.message
      } finally {
        activeIdle?.stop()
        activeIdle = null
        pauseToolIdle = null
        activity.finish(stopReason === 'aborted' ? 'cancelled' : 'interrupted')
        collecting = false
        retryState = null
        signal.removeEventListener('abort', onAbort)
        controller.abort() // withdraw any still-pending permission/question card
        await disposeCurrent()
      }
      const combined = [priorOutput, attemptOutput].filter((part) => typeof part === 'string' && part.length > 0).join('\n\n')
      const text = truncated ? `${combined}\n[回复过长，已截断]` : combined
      const finalThoughts = buildThoughts()
      const finalThought = joinThoughts(finalThoughts)
      const finalTools = activity.snapshot()
      return {
        stopReason,
        ...(retryCount > 0 || stopReason === 'error' || stopReason === 'aborted' ? { retryCount } : {}),
        ...(unconfirmedExit ? { unconfirmedExit: true } : {}),
        output: text ? [{ type: 'text', text }] : [],
        ...(!unconfirmedExit && ['completed', 'max-tokens', 'refusal'].includes(stopReason) && (context || usage)
          ? { metrics: { ...(context ? { context } : {}), ...(usage ? { usage } : {}) } } : {}),
        ...(finalThought.trim() ? { thought: finalThought } : {}),
        ...(finalThoughts.length ? { thoughts: finalThoughts } : {}),
        ...(finalTools.length ? { tools: finalTools } : {}),
        ...(activity.dropped ? { droppedTools: activity.dropped } : {}),
        cwd: run.directory.cwd,
        ...(diagnostic ? { diagnostic } : {}),
      }
    })()
    return { id: randomUUID(), result, async dispose() { controller.abort(); await result } }
  } catch (error) {
    signal.removeEventListener('abort', onAbort)
    if (activeAcp) {
      try { await activeAcp.dispose() } catch { run.onUnconfirmedExit() }
    }
    throw error
  }
}

function displayText(value, limit) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, ' ').trim().slice(0, limit) : ''
}

export async function loadCatalog(ctx, command, cwd, signal, onUnconfirmedExit) {
  // Separate agy process and ACP session; never loads a chat or sends a prompt.
  const acp = await open(ctx, command, cwd, signal)
  try {
    await initializeAcp(acp)
    let session = await newSession(acp, cwd)
    const id = session?.sessionId
    if (!validSessionId(id)) throw new Error('Invalid catalog session')
    const advertised = option(session, 'model')?.options
    if (!Array.isArray(advertised)) throw new Error('No advertised models')
    const ids = [...new Set(advertised.map((entry) => entry?.value).filter(safeId))]
    if (!ids.length || ids.length > MAX_MODELS) throw new Error('Invalid catalog model count')
    const models = []
    for (const value of ids) {
      const picked = advertised.find((entry) => entry?.value === value)
      let effort
      if (!signal.aborted) {
        try {
          session = await configure(acp, id, session, 'model', value)
          effort = option(session, 'thought_level')
        } catch {
          // The initial model advertisement remains usable. A failed optional
          // probe cannot remove other model rows or invent effort choices.
        }
      }
      const efforts = Array.isArray(effort?.options) ? effort.options.filter((entry) => safeId(entry?.value)).slice(0, 64).map((entry) => ({
        id: entry.value, name: displayText(entry.name, 160) || entry.value,
        ...(typeof entry.description === 'string' ? { description: displayText(entry.description, 500) } : {}),
      })) : undefined
      models.push({ id: value, name: displayText(picked?.name, 160) || value, ...(efforts ? { reasoning: {
        efforts, ...(efforts.some((entry) => entry.id === effort.currentValue) ? { defaultEffort: effort.currentValue } : {}),
      } } : {}) })
    }
    return { groups: [{ id: 'agy', name: 'Google Antigravity', models }], failures: [] }
  } finally {
    try { await acp.dispose() } catch (error) { onUnconfirmedExit(); throw error }
  }
}
