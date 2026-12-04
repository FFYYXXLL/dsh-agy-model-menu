import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, renameSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { PassThrough } from 'node:stream'
import { setImmediate, setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { test } from 'node:test'
import { apply } from '../index.js'
import { detectAgyOutputError, isRetryableAgyError } from '../lib/acp.js'
import { ACTIVITY_PREFIX, CANCEL, CATALOG, DEFAULT_SETTINGS, LIVE, PROVIDER, QUOTA, REPLY_PREFIX, SETTINGS, parseCommand } from '../lib/contract.js'

const ok = { kind: 'success' }
const temp = (t) => {
  const base = mkdtempSync(join(tmpdir(), 'agy-host-test-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  return realpathSync(base)
}

function harness(t, shared = new Map(), flags = {}) {
  const calls = []
  const disposers = []
  const agents = new Map()
  const workers = []
  const routes = new Map()
  const projections = new Map()
  let command, provider
  let commandSeq = 0
  let ids = 0
  const waitFor = async (predicate) => {
    for (let i = 0; i < 500; i++) {
      const found = calls.find(predicate)
      if (found) return found
      await setImmediate()
    }
    throw new Error('fixture did not receive expected ACP call')
  }
  const ctx = {
    effect(cb) { disposers.push(cb()) },
    inject(names, cb) {
      if (names.includes('petApi7340') && flags.petBalance) cb({ effect: ctx.effect, petApi7340: { balance: flags.petBalance } })
    },
    get(name) {
      if (name === 'petSession7340') return flags.petWork
      if (name === 'userQuestions' && flags.ask) return { ask: flags.ask }
      if (name === 'attachments') return flags.attachments
      if (name === 'sessionTitle' && flags.sessionTitle) return flags.sessionTitle
      if (flags.permissions?.[name]) return flags.permissions[name]
      return undefined
    },
    agents,
    sessionProjections: { register(definition) {
      projections.set(definition.key, definition)
      disposers.push(() => projections.delete(definition.key))
      return Promise.resolve({})
    } },
    workingDirectory: { get: (session) => session.cwd },
    subagents: {
      rootOf: (agent) => agent,
      registerProvider(entry) { provider = entry; return () => { provider = undefined } },
      async startActivation(spec) {
        assert.equal(spec.provider, PROVIDER)
        assert.equal(spec.delivery, 'caller')
        assert.equal(spec.childId, undefined)
        assert.equal(spec.agentOptions, undefined)
        const ctl = new AbortController()
        const run = await provider.start({ ...spec, signal: AbortSignal.any([spec.signal, ctl.signal]) })
        return { childId: run.id, result: run.result, dispose() { ctl.abort(); return run.dispose() } }
      },
    },
    commands: { register(entry) { command = entry; return () => { command = undefined } } },
    webServer: { register(entry) { routes.set(entry.path, entry); return () => { routes.delete(entry.path) } } },
    connection: {
      admit(req) {
        if (req.headers.origin && req.headers.origin !== 'http://localhost:12345') return { rejection: 403 }
        if (!req.headers.auth) return { rejection: 401 }
        return { peer: { principal: { kind: req.headers.auth } } }
      },
    },
    storageDomain: { async open(spec) {
      assert.ok(['agy_model_menu_sessions', 'agy_model_menu_settings'].includes(spec.name))
      assert.equal(spec.layout, 'per-record')
      const bucket = spec.name === 'agy_model_menu_settings' ? (flags.settingsStore ??= new Map()) : shared
      const schema = spec.name === 'agy_model_menu_settings' ? spec.tables.settings.valueSchema : spec.tables.sessions.valueSchema
      return {
        table() { return { get: key => bucket.get(key), async put(key, value) {
          if (spec.name === 'agy_model_menu_sessions') await flags.beforeWrite?.()
          bucket.set(key, schema.parse(value))
        }, async delete(key) { return bucket.delete(key) } } },
        async close() {},
      }
    } },
    subprocess: {
      spawn(spec) {
        if (spec.argv[1] === '--print') {
          assert.deepEqual(spec.argv, [process.execPath, '--print', '/usage', '--output-format', 'json'])
          const stdout = new PassThrough()
          const done = Promise.withResolvers()
          const payload = flags.usagePayload
          setImmediate().then(() => {
            if (payload) stdout.end(typeof payload === 'string' ? payload : JSON.stringify(payload))
            else stdout.end()
            done.resolve({ exitCode: payload ? 0 : 1, signal: null })
          })
          return { stdout, done: done.promise, terminate() { stdout.end() }, waitForExit: async () => true }
        }
        assert.deepEqual(spec.argv, [process.execPath, 'acp'])
        assert.ok(!spec.env)
        const stdin = new PassThrough()
        const stdout = new PassThrough()
        const input = createInterface({ input: stdin })
        const done = Promise.withResolvers()
        let nativeId, model = 'alpha', effort = 'light', exited = false
        const worker = { spec, exited: () => exited, terminated: 0 }
        workers.push(worker)
        const finish = () => {
          if (exited) return
          exited = true
          input.close()
          stdout.end()
          done.resolve({ exitCode: 0, signal: null })
        }
        stdin.on('end', () => { if (!flags.ignoreEof) finish() })
        const send = (payload) => { if (!exited) stdout.write(JSON.stringify({ jsonrpc: '2.0', ...payload }) + '\n') }
        const config = () => [
          { id: 'model', category: 'model', name: 'Model', type: 'select', currentValue: model,
            options: [{ value: 'alpha', name: 'Alpha' }, { value: 'beta', name: 'Beta' }, { value: 'bad id', name: 'Invalid' }] },
          { id: 'thought_level', category: 'thought_level', name: 'Effort', type: 'select', currentValue: effort,
            options: model === 'alpha' ? [{ value: 'light', name: 'Light' }] : [{ value: 'heavy', name: 'Heavy' }] },
        ]
        const update = (text, who = 'agent', sessionId = nativeId) => send({ method: 'session/update', params: {
          sessionId, update: { sessionUpdate: `${who}_message_chunk`, content: { type: 'text', text } },
        } })
        const rawUpdate = (payload, sessionId = nativeId) => send({ method: 'session/update', params: { sessionId, update: payload } })
        let pendingPrompt
        const replyToPrompt = () => {
          if (flags.onPrompt) flags.onPrompt({ rawUpdate, update, send, pendingPrompt, nativeId, worker, finish })
          if (!flags.skipDefaultReply) {
            update('reply: ')
            update(pendingPrompt.params.prompt.find((block) => block.type === 'text')?.text ?? '[attachment]')
            send({ id: pendingPrompt.id, result: { stopReason: 'end_turn' } })
          }
        }
        input.on('line', (line) => {
          const packet = JSON.parse(line)
          const { id, method, params } = packet
          calls.push({ ...packet, worker })
          const answer = (result) => send({ id, result })
          if (method === 'initialize') {
            if (flags.initError) send({ id, error: { code: -32000, message: flags.initError } })
            else answer({ protocolVersion: 1, agentCapabilities: { loadSession: !flags.noLoadCapability, promptCapabilities: { image: true } } })
          } else if (method === 'session/new') {
            nativeId = `native-${t.name}-${++ids}`
            answer({ sessionId: nativeId, configOptions: config() })
          } else if (method === 'session/load') {
            nativeId = params.sessionId
            if (flags.onLoad) flags.onLoad({ rawUpdate, update, send, nativeId })
            if (!flags.noHistory) {
              update('OLD HISTORY', 'user', flags.foreignHistory ? 'other' : nativeId)
              if (flags.historyActivity) {
                rawUpdate({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'OLD THOUGHT' } })
                rawUpdate({ sessionUpdate: 'tool_call', toolCallId: 'old-tool', title: 'Old tool', kind: 'read', status: 'completed' })
              }
            }
            answer({ ...(flags.wrongId ? { sessionId: 'wrong' } : {}), configOptions: config() })
          } else if (method === 'session/set_config_option') {
            if (!flags.badConfirmation) {
              if (params.configId === 'model') { model = params.value; effort = model === 'alpha' ? 'light' : 'heavy' }
              else effort = params.value
            }
            answer({ configOptions: config() })
          } else if (method === 'session/prompt') {
            pendingPrompt = packet
            if (flags.permissionChoices) send({ id: 20_000, method: 'session/request_permission', params: {
              sessionId: flags.wrongPermissionSession ? 'other' : nativeId,
              options: flags.permissionChoices,
              toolCall: { toolCallId: 'action-1', title: 'Read sample file', kind: 'read', locations: [{ path: '/sample' }] },
            } })
            else if (!flags.holdPrompt) replyToPrompt()
          } else if (id === 20_000) {
            replyToPrompt()
          } else if (!method && flags.onClientResponse) {
            flags.onClientResponse({ packet, rawUpdate, update, send, pendingPrompt, nativeId, worker, finish })
          }
        })
        return { stdin, stdout, done: done.promise, terminate() { worker.terminated++; finish() },
          async waitForExit(signal) {
            if (flags.fastEofTimeout && flags.ignoreEof && !exited) return false
            return await Promise.race([done.promise.then(() => true), new Promise((resolve) => {
              if (signal.aborted) resolve(false)
              else signal.addEventListener('abort', () => resolve(false), { once: true })
            })])
          } }
      },
    },
  }
  const originalCommand = process.env.AGY_COMMAND
  process.env.AGY_COMMAND = process.execPath // never launch the installed real agy
  const pluginConfig = {}
  if (flags.retryDelayMs !== undefined) pluginConfig.retryDelayMs = flags.retryDelayMs
  if (flags.chatTimeoutMs !== undefined) pluginConfig.chatTimeoutMs = flags.chatTimeoutMs
  if (flags.idleTimeoutMs !== undefined) pluginConfig.idleTimeoutMs = flags.idleTimeoutMs
  if (flags.questionTimeoutMs !== undefined) pluginConfig.questionTimeoutMs = flags.questionTimeoutMs
  const ready = apply(ctx, Object.keys(pluginConfig).length ? pluginConfig : undefined)
  const close = async () => { await ready; while (disposers.length) await disposers.pop()() }
  t.after(async () => {
    await close()
    if (originalCommand === undefined) delete process.env.AGY_COMMAND
    else process.env.AGY_COMMAND = originalCommand
  })
  const agent = (id, cwd) => {
    const events = []
    const session = { id, cwd, header: {}, append(type, data) {
      events.push({ type, seq: events.length, time: Date.now(), data })
    } }
    const owner = { id, session, status: 'idle', events }
    agents.set(id, owner)
    return owner
  }
  async function execute(agent, rawInput, { signal = new AbortController().signal, attachments = [], wait = true } = {}) {
    assert.equal(command.name, 'agy-chat')
    assert.equal(command.recordInput, true)
    assert.equal(command.input.attachments, true)
    const commandId = `cmd-native-${++commandSeq}`
    agent.session.append('command/run', { commandId, name: 'agy-chat', args: rawInput, source: { kind: 'user' } })
    const result = await command.handler({ commandId, rawInput, agent, signal, attachments })
    agent.session.append('command/done', { commandId, ...result })
    if (wait && result.kind === 'success') await waitIdle(agent.id)
    return result
  }
  async function waitIdle(sessionId) {
    for (let i = 0; i < 400; i++) {
      const res = await live(sessionId)
      if (res.json?.value == null) return
      if (i < 50) await setImmediate()
      else await delay(5)
    }
    throw new Error(`session ${sessionId} did not become idle`)
  }
  async function callRoute(path, { method = 'GET', headers = { auth: 'owner' }, url = path, body } = {}) {
    const route = routes.get(path)
    assert.ok(route, `missing route ${path}`)
    assert.equal(route.kind, 'exact')
    const response = { headers: {} }
    await route.handler({ method, headers, url, ...(body !== undefined ? { body } : {}) }, {
      setHeader(key, value) { response.headers[key] = value },
      writeHead(status, values) { response.status = status; Object.assign(response.headers, values) },
      end(json) { response.json = JSON.parse(json) },
    })
    return response
  }
  const catalog = (method = 'GET', headers = { auth: 'owner' }) => callRoute(CATALOG, { method, headers })
  const live = (sessionId, method = 'GET', headers = { auth: 'owner' }) =>
    callRoute(LIVE, { method, headers, url: sessionId ? `${LIVE}?sessionId=${encodeURIComponent(sessionId)}` : LIVE })
  const liveAll = (since, method = 'GET', headers = { auth: 'owner' }) =>
    callRoute(LIVE, { method, headers, url: since === undefined ? `${LIVE}?all=1` : `${LIVE}?all=1&since=${encodeURIComponent(String(since))}` })
  const cancel = (sessionId, method = 'POST', headers = { auth: 'owner' }) =>
    callRoute(CANCEL, { method, headers, url: sessionId ? `${CANCEL}?sessionId=${encodeURIComponent(sessionId)}` : CANCEL })
  const quota = (force = false, method = 'GET', headers = { auth: 'owner' }) =>
    callRoute(QUOTA, { method, headers, url: force ? `${QUOTA}?force=1` : QUOTA })
  const settings = (method = 'GET', body, headers = { auth: 'owner' }) =>
    callRoute(SETTINGS, { method, headers, body })
  return { agent, execute, waitIdle, calls, catalog, live, liveAll, cancel, quota, settings, waitFor, workers, close, ctx, flags, projections, get provider() { return provider } }
}

const mirrored = (agent) => agent.events.filter((event) => event.type === 'command/done' && event.data.commandId.startsWith(REPLY_PREFIX))
const activities = (agent) => agent.events.filter((event) => event.type === 'command/done' && event.data.commandId.startsWith(ACTIVITY_PREFIX))
const replyOf = (event) => JSON.parse(event.data.text)
const prompts = (host) => host.calls.filter((call) => call.method === 'session/prompt')
const changes = (host, worker) => host.calls.filter((call) => call.worker === worker && call.method === 'session/set_config_option')
  .map(({ params }) => [params.configId, params.value])

test('dsh-pet shares AGY quota reads and tracks the correct conversation through completion', async (t) => {
  let provider
  let releaseAnswer
  const work = []
  const host = harness(t, new Map(), {
    usagePayload: { command: { data: { groups: [{ name: 'Gemini', buckets: [
      { window: '5h', remaining_fraction: 0 }, { window: 'weekly', remaining_fraction: 0.75 },
    ] }] } } },
    petBalance: { register(value) { provider = value; return () => { provider = undefined } } },
    petWork: { open(id) { return { update: (state, task) => work.push([id, state, task]), dispose: () => work.push([id, 'idle']) } } },
    skipDefaultReply: true,
    onPrompt({ rawUpdate, update, send, pendingPrompt }) {
      rawUpdate({ sessionUpdate: 'plan', entries: [{ status: 'in_progress', content: 'Review draft', priority: 'high' }] })
      rawUpdate({ sessionUpdate: 'tool_call', toolCallId: 'read', title: 'Look at draft', status: 'in_progress', kind: 'read' })
      releaseAnswer = () => { update('Done'); send({ id: pendingPrompt.id, result: { stopReason: 'end_turn' } }) }
    },
  })
  assert.equal(provider.id, 'agy')
  assert.equal(provider.active(), false)
  const balance = await provider.fetch({ provider: 'agy' })
  assert.equal(balance.shape, 'custom')
  assert.match(JSON.stringify(balance), /5 小时 剩余 0%/)
  assert.match(JSON.stringify(balance), /每周 剩余 75%/)
  const owner = host.agent('pet-owner', temp(t))
  const other = host.agent('pet-other', temp(t))
  await host.execute(owner, '- -\nreview', { wait: false })
  for (let i = 0; i < 100 && !work.some(([, state]) => state === 'working'); i++) await setImmediate()
  assert.equal(provider.active(), true)
  assert.ok(work.some(([id, state, task]) => id === owner.id && state === 'working' && task === 'Review draft'))
  assert.ok(!work.some(([id]) => id === other.id))
  releaseAnswer()
  await host.waitIdle(owner.id)
  assert.deepEqual(work.at(-1), [owner.id, 'success', null])
  assert.equal(provider.active(), false)
  await host.close()
  assert.equal(provider, undefined)
})

test('AGY update_steps and ACP plan write native todos live, on the owning session only', async (t) => {
  let round = 0
  let release
  const old = { content: 'Historical task', status: 'completed' }
  const first = [
    { content: 'Pick a title', status: 'in_progress' },
    { content: 'List colors', status: 'pending' },
    { content: 'Write a closing line', status: 'pending' },
  ]
  const next = first.map((item, i) => ({ ...item, status: i ? 'in_progress' : 'completed' }))
  const host = harness(t, new Map(), { skipDefaultReply: true,
    onLoad({ rawUpdate }) { rawUpdate({ sessionUpdate: 'plan', entries: [old] }) },
    onPrompt({ rawUpdate, send, pendingPrompt, update }) {
      const plan = (entries, id) => rawUpdate({ sessionUpdate: 'plan', entries: entries.map(item => ({ ...item, priority: 'medium' })) }, id)
      const start = (id, steps) => rawUpdate({ sessionUpdate: 'tool_call', toolCallId: id,
        title: 'Run update_steps', name: 'update_steps', kind: 'other', status: 'in_progress', rawInput: { steps } })
      const settle = (id, status) => rawUpdate({ sessionUpdate: 'tool_call_update', toolCallId: id, status })
      const finish = () => { update('Done'); send({ id: pendingPrompt.id, result: { stopReason: 'end_turn' } }) }
      if (++round === 1) {
        plan([old], 'unrelated-session')
        start('first-plan', first.map(({ content, status }) => ({ title: content, status })))
        settle('first-plan', 'completed')
        release = () => {
          start('failed-clear', [])
          settle('failed-clear', 'failed')
          plan(next)
          plan(next) // repeated whole snapshot should not grow the log
          settle('first-plan', 'completed') // stale duplicate must not reinstate the old list
          finish()
        }
      } else {
        start('clear', [])
        settle('clear', 'completed')
        finish()
      }
    },
  })
  const owner = host.agent('plan-owner', temp(t)), other = host.agent('plan-other', temp(t))
  const todos = agent => agent.events.filter(event => event.type === 'todo/write').map(event => event.data.todos)
  assert.equal((await host.execute(owner, '- -\nmake a plan', { wait: false })).kind, 'success')
  for (let i = 0; i < 100 && !todos(owner).length; i++) await setImmediate()
  assert.deepEqual(todos(owner), [first])
  assert.deepEqual(todos(other), [])
  assert.equal(mirrored(owner).length, 0, 'native todo event arrives before the ACP reply')
  release()
  await host.waitIdle(owner.id)
  assert.deepEqual(todos(owner), [first, next])
  assert.ok(activities(owner).every(event => (replyOf(event).tools ?? []).every(tool => tool.source !== 'plan')))
  if (process.env.DSH_INSTALL_DIR) {
    const pkg = name => import(pathToFileURL(resolve(process.env.DSH_INSTALL_DIR, '..', name, 'lib', 'index.js')))
    const { Session, KNOWN_SESSION_EVENT_TYPES } = await pkg('dsh-session')
    const { assertReleasedV4Relationships } = await pkg('dsh-session-format-v3-to-v4')
    const nativeTodo = await pkg('dsh-tool-todo')
    let projection
    await nativeTodo.apply({ sessionProjections: { register(value) { projection = value } }, tools: { register() {} } },
      { allowParallelInProgress: true })
    const header = { version: 4, id: owner.id, createdAt: Date.now(), cwd: owner.session.cwd, isSeeded: false }
    assertReleasedV4Relationships({ header, events: owner.events, inheritedEventCount: 0 }, KNOWN_SESSION_EVENT_TYPES)
    const restored = Session.fromRestore(owner.id, owner.events, header, 0, 'detached')
    const state = restored.snapshotEvents().reduce(projection.apply, projection.init())
    assert.deepEqual(projection.wire.view(state), next)
    assert.equal(projection.apply(state, { type: 'turn/start' }), null)
    t.diagnostic('Plan replays through the installed DSH session format and native todos projection')
  }
  assert.equal((await host.execute(owner, '- -\nclear it')).kind, 'success')
  assert.deepEqual(todos(owner), [first, next, []])
})

test('ACP 轮末用量和上下文进入同一会话投影，忽略其它会话和旧记录', async (t) => {
  let turns = 0
  const host = harness(t, new Map(), { skipDefaultReply: true,
    onLoad({ rawUpdate }) { rawUpdate({ sessionUpdate: 'usage_update', used: 999, size: 1000 }) },
    onPrompt({ rawUpdate, update, send, pendingPrompt }) {
      turns++
      const used = turns === 1 ? 100 : 120
      const cached = turns === 1 ? 0 : 80
      rawUpdate({ sessionUpdate: 'usage_update', used, size: 1000, cost: { amount: 2, currency: 'USD' } })
      rawUpdate({ sessionUpdate: 'usage_update', used: 999, size: 1000 }, 'unrelated-session')
      update('OK')
      send({ id: pendingPrompt.id, result: { stopReason: 'end_turn', usage: {
        totalTokens: used, inputTokens: used - cached - 10, outputTokens: 10,
        cachedReadTokens: cached, cachedWriteTokens: 0,
      } } })
    },
  })
  const a = host.agent('metrics-A', temp(t)), b = host.agent('metrics-B', temp(t))
  const projection = host.projections.get('agyModelMenuStats')
  const replay = owner => projection.wire.view(owner.events.reduce((state, event) => projection.apply(state, event), projection.init()))
  assert.equal(projection.wire.summary, false)
  assert.equal(replay(a), null)
  for (let i = 0; i < 2; i++) assert.deepEqual(await host.execute(a, ' - -\nTest'), ok)
  assert.equal(replay(b), null)
  assert.equal(mirrored(a).length, 2)
  assert.deepEqual(replyOf(mirrored(a)[1]).metrics, {
    context: { used: 120, size: 1000 },
    usage: { totalTokens: 120, inputTokens: 30, cachedReadTokens: 80, cachedWriteTokens: 0 },
  })
  assert.deepEqual(projection.wire.viewSchema.parse(replay(a)), {
    rounds: 2, totalTokens: 220, cacheInput: 200, cacheRead: 80, cacheRounds: 2,
    context: { used: 120, size: 1000 },
  })
})

test('输入语法：安全 ID、默认值、保留消息缩进以及兼容行内发送', () => {
  assert.deepEqual(parseCommand(' alpha beta\r\n  字段\n二行 '), { model: 'alpha', effort: 'beta', text: '  字段\n二行 ' })
  assert.deepEqual(parseCommand(' - - 简短内容'), { model: undefined, effort: undefined, text: '简短内容' })
  assert.equal(parseCommand(' - -').text, '')
  for (const raw of [' ;foo -\n字', ' alpha --bad\n字', ' alpha -\u200B\n字', 'alpha\nlight 消息', `${'a'.repeat(129)} -\n字`]) {
    assert.throws(() => parseCommand(raw), /用法/)
  }
})

test('并发会话各自配置模型及强度；原生用户事件与合成回复正确分离，可跨 Host 续接', async (t) => {
  const cwd = temp(t)
  const otherDir = join(cwd, '其他 目录')
  mkdirSync(otherDir)
  const saved = new Map()
  const host = harness(t, saved)
  const A = host.agent('session-A', cwd)
  const B = host.agent('session-B', otherDir)
  const pA = host.execute(A, ' alpha light\nHello A', { wait: false })
  const pB = host.execute(B, ' beta heavy\nHello B', { wait: false })
  assert.deepEqual(await Promise.all([pA, pB]), [ok, ok])
  assert.match((await host.execute(A, ' - -\n重复', { wait: false })).text, /等本会话/)
  await Promise.all([host.waitIdle(A.id), host.waitIdle(B.id)])
  const runs = Object.fromEntries(prompts(host).map((p) => [p.params.prompt[0].text, p]))
  assert.notEqual(runs['Hello A'].params.sessionId, runs['Hello B'].params.sessionId)
  assert.equal(runs['Hello A'].worker.spec.cwd, cwd)
  assert.equal(runs['Hello B'].worker.spec.cwd, otherDir)
  assert.deepEqual(changes(host, runs['Hello A'].worker), [['model', 'alpha'], ['thought_level', 'light']])
  assert.deepEqual(changes(host, runs['Hello B'].worker), [['model', 'beta'], ['thought_level', 'heavy']])
  const checkMirror = (agent, message) => {
    assert.equal(mirrored(agent).length, 1)
    const user = agent.events[0]
    const done = mirrored(agent)[0]
    const run = agent.events.find((event) => event.type === 'command/run' && event.data.commandId === done.data.commandId)
    assert.equal(user.data.args.endsWith(`\n${message}`), true)
    assert.ok(!user.data.commandId.startsWith(REPLY_PREFIX))
    assert.ok(run.seq > user.seq && run.seq < done.seq)
    assert.ok(run.data.commandId.startsWith(REPLY_PREFIX))
    assert.equal(run.data.commandId, done.data.commandId)
    assert.equal(run.data.args, undefined)
    assert.deepEqual(replyOf(done), { v: 1, text: `reply: ${message}` })
    assert.equal(agent.events.every((event) => event.type.startsWith('command/') && !event.surfaceOp), true)
  }
  checkMirror(A, 'Hello A')
  checkMirror(B, 'Hello B')
  if (process.env.DSH_INSTALL_DIR) {
    const pkg = (name) => import(pathToFileURL(resolve(process.env.DSH_INSTALL_DIR, '..', name, 'lib', 'index.js')))
    const { Session, KNOWN_SESSION_EVENT_TYPES } = await pkg('dsh-session')
    const { assertReleasedV4Relationships } = await pkg('dsh-session-format-v3-to-v4')
    const header = { version: 4, id: A.id, createdAt: Date.now(), cwd, isSeeded: false }
    assertReleasedV4Relationships({ header, events: A.events, inheritedEventCount: 0 }, KNOWN_SESSION_EVENT_TYPES)
    Session.fromRestore(A.id, A.events, header, 0, 'detached')
    t.diagnostic('已通过安装版 DSH 的存储关系与 Session.fromRestore 校验')
  }
  await host.close()
  const reloaded = harness(t, saved)
  const restored = reloaded.agent(A.id, cwd)
  assert.deepEqual(await reloaded.execute(restored, ' - -\nnext A'), ok)
  assert.equal(reloaded.calls.find((call) => call.method === 'session/load').params.sessionId, runs['Hello A'].params.sessionId)
  assert.deepEqual(changes(reloaded, reloaded.workers[0]), [])
  assert.deepEqual(replyOf(mirrored(restored)[0]), { v: 1, text: 'reply: next A' })
  const recoveredB = reloaded.agent(B.id, otherDir)
  assert.deepEqual(await reloaded.execute(recoveredB, ' - -\nnext B'), ok)
  assert.equal(prompts(reloaded)[1].params.sessionId, runs['Hello B'].params.sessionId)
  assert.ok([...host.workers, ...reloaded.workers].every((worker) => worker.exited()))
})

test('不支持、回包不确认、续接错 ID/空历史/缺能力、工作目录替换均不 prompt', async (t) => {
  const cwd = temp(t)
  const sameName = join(cwd, 'workspace')
  mkdirSync(sameName)
  const flags = { badConfirmation: true }
  const host = harness(t, new Map(), flags)
  const agent = host.agent('session', sameName)
  const lastActivity = () => JSON.parse(activities(agent).at(-1).data.text)
  assert.deepEqual(await host.execute(agent, ' beta heavy\ntext'), ok)
  assert.match(lastActivity().diagnostic, /未确认所选模型/)
  flags.badConfirmation = false
  assert.deepEqual(await host.execute(agent, ' alpha heavy\ntext'), ok)
  assert.match(lastActivity().diagnostic, /未确认所选推理强度/)
  assert.equal(prompts(host).length, 0)
  assert.deepEqual(await host.execute(agent, ' beta heavy\nfirst'), ok)
  for (const flag of ['noHistory', 'foreignHistory', 'wrongId', 'noLoadCapability']) {
    flags[flag] = true
    assert.deepEqual(await host.execute(agent, ' - -\nsecond'), ok)
    assert.equal(lastActivity().status, 'error')
    flags[flag] = false
  }
  const original = join(cwd, 'old')
  renameSync(sameName, original)
  mkdirSync(sameName)
  assert.match((await host.execute(agent, ' - -\ncontinue')).text, /目录或可执行文件已变化/)
  assert.equal(prompts(host).length, 1)
  assert.equal(mirrored(agent).length, 1)
})

test('无私有许可不能直接调用 Provider；忙、委派和失效 DSH 会话不能启动', async (t) => {
  const cwd = temp(t)
  const host = harness(t)
  const agent = host.agent('a', cwd)
  await assert.rejects(host.provider.start({ cwd, parent: agent }), /显式/)
  agent.status = 'running'
  assert.equal((await host.execute(agent, ' - -\ntext')).kind, 'error')
  agent.status = 'idle'
  agent.session.header.origin = 'subagent'
  assert.equal((await host.execute(agent, ' - -\ntext')).kind, 'error')
  agent.session.header.origin = undefined
  host.ctx.agents.delete(agent.id)
  assert.equal((await host.execute(agent, ' - -\ntext')).kind, 'error')
  assert.equal(host.workers.length, 0)
})

test('目录仅接受同源 Owner GET，并合并并发探测，不向聊天 session 发送请求', async (t) => {
  const host = harness(t)
  assert.equal((await host.catalog('GET', {})).status, 401)
  assert.equal((await host.catalog('GET', { auth: 'other' })).status, 403)
  assert.equal((await host.catalog('GET', { auth: 'owner', 'sec-fetch-site': 'cross-site' })).status, 403)
  assert.equal((await host.catalog('GET', { auth: 'owner', 'sec-fetch-site': 'same-site' })).status, 403)
  assert.equal((await host.catalog('GET', { auth: 'owner', origin: 'https://example.test' })).status, 403)
  assert.equal((await host.catalog('POST')).status, 405)
  assert.equal(host.workers.length, 0)
  const [res, other] = await Promise.all([host.catalog(), host.catalog('GET', { auth: 'owner', origin: 'http://localhost:12345' })])
  assert.deepEqual(res, other)
  assert.equal(res.headers['cache-control'], 'no-store')
  assert.deepEqual(res.json, { ok: true, value: { groups: [{ id: 'agy', name: 'Google Antigravity', models: [
    { id: 'alpha', name: 'Alpha', reasoning: { efforts: [{ id: 'light', name: 'Light' }], defaultEffort: 'light' } },
    { id: 'beta', name: 'Beta', reasoning: { efforts: [{ id: 'heavy', name: 'Heavy' }], defaultEffort: 'heavy' } },
  ] }], failures: [] } })
  assert.equal(host.workers.length, 1)
  assert.equal(prompts(host).length, 0)
  assert.equal(host.workers[0].exited(), true)
  host.flags.initError = 'authentication required secret=REDACT-ME'
  const failed = await host.catalog()
  assert.equal(failed.json.error.reason, 'auth')
  assert.doesNotMatch(JSON.stringify(failed), /REDACT-ME/)
})

const permissionOptions = [
  { optionId: 'always', name: 'Always allow', kind: 'allow_always' },
  { optionId: 'deny', name: 'Deny once', kind: 'reject_once' },
  { optionId: 'once', name: 'Allow once', kind: 'allow_once' },
]

test('权限只接受当前原生活动的明确一次人审；非交互、always-only、错 ID 一律拒绝', async (t) => {
  const cwd = temp(t)
  const flags = { permissionChoices: permissionOptions }
  const host = harness(t, new Map(), flags)
  const agent = host.agent('a', cwd)
  const chosen = () => host.calls.filter((call) => call.id === 20_000).at(-1).result?.outcome
  assert.deepEqual(await host.execute(agent, ' - -\nno answerer'), ok)
  assert.deepEqual(chosen(), { outcome: 'selected', optionId: 'deny' })
  let asked = 0
  flags.ask = async ({ agent: owner, questions }) => {
    asked++
    assert.equal(owner, agent)
    const [question] = questions
    assert.deepEqual(question.options.map(({ label }) => label), ['本次允许', '拒绝'])
    assert.match(question.detail, /\/sample/)
    return { answers: [{ id: question.id, selected: ['本次允许'] }] }
  }
  assert.deepEqual(await host.execute(agent, ' - -\nhuman'), ok)
  assert.deepEqual(chosen(), { outcome: 'selected', optionId: 'once' })
  flags.permissionChoices = permissionOptions.slice(0, 2)
  assert.deepEqual(await host.execute(agent, ' - -\nunsafe options'), ok)
  assert.deepEqual(chosen(), { outcome: 'selected', optionId: 'deny' })
  flags.wrongPermissionSession = true
  flags.permissionChoices = permissionOptions
  assert.deepEqual(await host.execute(agent, ' - -\nwrong session'), ok)
  assert.deepEqual(chosen(), { outcome: 'cancelled' })
  assert.equal(asked, 1)
})

test('快速受理后 HTTP 取消不中断后台；显式 cancel 发送 ACP cancel，EOF 不退出时终止，不回显回复', async (t) => {
  const host = harness(t, new Map(), { holdPrompt: true, ignoreEof: true, fastEofTimeout: true })
  const agent = host.agent('a', temp(t))
  const rpcCtl = new AbortController()
  // Fast-admit returns immediately so composer clears; aborting rpcCtl afterwards does NOT kill the background run.
  assert.deepEqual(await host.execute(agent, ' - -\nheld', { signal: rpcCtl.signal, wait: false }), ok)
  rpcCtl.abort()
  const call = await host.waitFor((p) => p.method === 'session/prompt')
  assert.deepEqual((await host.liveAll()).json, { ok: true, value: [agent.id] })
  assert.equal((await host.cancel(agent.id, 'GET')).status, 405)
  assert.equal((await host.cancel(agent.id, 'POST', {})).status, 401)
  const cancelled = await host.cancel(agent.id)
  assert.deepEqual(cancelled.json, { ok: true, cancelled: true })
  await host.waitIdle(agent.id)
  assert.deepEqual((await host.liveAll()).json, { ok: true, value: [] })
  // User cancel must not record a completion notification
  assert.deepEqual((await host.liveAll(0)).json, { ok: true, value: [], cursor: 0, notices: [] })
  assert.equal(host.calls.find((p) => p.method === 'session/cancel').params.sessionId, call.params.sessionId)
  assert.equal(host.workers[0].terminated, 1)
  assert.equal(host.workers[0].exited(), true)
  assert.equal(mirrored(agent).length, 0)
  assert.equal(JSON.parse(activities(agent).at(-1).data.text).status, 'aborted')
})

test('附件经原生命令进入 ACP，使用受信任的存储 URI 或已验证的图片字节', async (t) => {
  const cwd = temp(t)
  const file = join(cwd, '上传 附件.txt')
  const photo = { attachmentId: 'img', bytes: 2, mediaType: 'image/png' }
  const attachment = { attachmentId: 'file', bytes: 42, name: '上传 附件.txt' }
  const host = harness(t, new Map(), { attachments: {
    fileHostPath(ref) { assert.equal(ref, attachment); return file },
    async readImage(ref) { assert.equal(ref, photo); return { ref, data: Uint8Array.of(1, 2) } },
  } })
  const agent = host.agent('a', cwd)
  const res = await host.execute(agent, ' - -\n', { attachments: [
    { type: 'file', attachment }, { type: 'image', attachment: photo },
  ] })
  assert.equal(res.kind, 'success')
  assert.deepEqual(JSON.parse(res.text), {
    v: 1,
    attachments: [
      { type: 'file', attachment },
      { type: 'image', attachment: photo },
    ],
  })
  assert.deepEqual(prompts(host)[0].params.prompt, [
    { type: 'resource_link', name: attachment.name, uri: pathToFileURL(file).href, size: 42, mimeType: 'application/octet-stream' },
    { type: 'image', data: 'AQI=', mimeType: 'image/png' },
  ])
  assert.deepEqual(replyOf(mirrored(agent)[0]), { v: 1, text: 'reply: [attachment]' })
  if (process.env.DSH_INSTALL_DIR) {
    const pkg = (name) => import(pathToFileURL(resolve(process.env.DSH_INSTALL_DIR, '..', name, 'lib', 'index.js')))
    const { Session, KNOWN_SESSION_EVENT_TYPES } = await pkg('dsh-session')
    const { assertReleasedV4Relationships } = await pkg('dsh-session-format-v3-to-v4')
    const header = { version: 4, id: agent.id, createdAt: Date.now(), cwd, isSeeded: false }
    assertReleasedV4Relationships({ header, events: agent.events, inheritedEventCount: 0 }, KNOWN_SESSION_EVENT_TYPES)
    Session.fromRestore(agent.id, agent.events, header, 0, 'detached')
  }
})

test('ACP requestPermission 接入当前会话实时权限：完全权限免弹窗，降级生效且两会话不串', async (t) => {
  const cwd = temp(t)
  const policyBySession = new Map()
  let asked = 0
  const flags = {
    permissionChoices: permissionOptions,
    ask: async ({ questions: [q] }) => { asked++; return { answers: [{ id: q.id, selected: ['本次允许'] }] } },
    permissions: {
      permissionPresets: { current: (session) => policyBySession.get(session.id)?.preset ?? 'custom' },
      approval: { overrideOf: (session) => policyBySession.get(session.id)?.policy ?? 'ask', config: { policy: 'ask' } },
      sandboxPolicy: { resolve: ({ session }) => ({ mode: policyBySession.get(session.id)?.sandbox ?? 'workspace-write' }) },
    },
  }
  const host = harness(t, new Map(), flags)
  const A = host.agent('session-full', cwd)
  const B = host.agent('session-ask', cwd)
  policyBySession.set(A.id, { preset: 'danger-full-access', policy: 'never', sandbox: 'danger-full-access' })
  policyBySession.set(B.id, { preset: 'custom', policy: 'ask', sandbox: 'workspace-write' })

  const lastOutcome = () => host.calls.filter((call) => call.id === 20_000).at(-1).result?.outcome

  // Session A: full access -> auto-approved allow_once without prompting
  assert.deepEqual(await host.execute(A, ' - -\nfull'), ok)
  assert.deepEqual(lastOutcome(), { outcome: 'selected', optionId: 'once' })
  assert.equal(asked, 0)

  // Session B: ask -> prompts human, unaffected by Session A's full access
  assert.deepEqual(await host.execute(B, ' - -\nask'), ok)
  assert.deepEqual(lastOutcome(), { outcome: 'selected', optionId: 'once' })
  assert.equal(asked, 1)

  // Downgrade Session A to Auto -> NOT full access, must prompt on next request
  policyBySession.set(A.id, { preset: 'auto', policy: 'never', sandbox: 'danger-full-access' })
  assert.deepEqual(await host.execute(A, ' - -\nauto'), ok)
  assert.deepEqual(lastOutcome(), { outcome: 'selected', optionId: 'once' })
  assert.equal(asked, 2)

  // Downgrade Session A to never + workspace-write -> denied without prompting
  policyBySession.set(A.id, { preset: 'custom', policy: 'never', sandbox: 'workspace-write' })
  assert.deepEqual(await host.execute(A, ' - -\nrestricted'), ok)
  assert.deepEqual(lastOutcome(), { outcome: 'selected', optionId: 'deny' })
  assert.equal(asked, 2)
})

test('ACP 思考、工具活动合并脱敏、实时状态与 v4 回放隔离历史', async (t) => {
  const cwd = temp(t)
  const saved = new Map()
  const flags = {
    historyActivity: true,
    onPrompt({ rawUpdate }) {
      rawUpdate({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Plan: ' } })
      rawUpdate({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'inspect workspace.' } })
      rawUpdate({
        sessionUpdate: 'tool_call', toolCallId: 'tool-1', title: 'Read config', kind: 'read', status: 'in_progress',
        locations: [{ path: '/workspace/a.js', line: 12 }], rawInput: { secret: 'DO_NOT_STORE' },
      })
      rawUpdate({
        sessionUpdate: 'tool_call_update', toolCallId: 'tool-1', status: 'completed',
        content: [{ type: 'content', content: { type: 'text', text: 'First line\r\n  Token Bearer abcdefgh\x1b[31mijklmnop123456\x1b[0m ok\n\tlast line' } }],
        rawOutput: { output: 'raw result kept for details', password: 'DO_NOT_STORE_OUT' },
      })
    },
  }
  const host = harness(t, saved, flags)
  const agent = host.agent('session-act', cwd)

  // Unauthenticated live endpoint is rejected
  assert.equal((await host.live(agent.id, 'GET', {})).status, 401)
  assert.equal((await host.live(agent.id, 'POST')).status, 405)

  assert.deepEqual(await host.execute(agent, ' - -\ncheck'), ok)
  // After completion, live state is cleared
  assert.deepEqual((await host.live(agent.id)).json, { ok: true, value: null })

  assert.equal(activities(agent).length, 1)
  assert.equal(mirrored(agent).length, 1)
  const act = JSON.parse(activities(agent)[0].data.text)
  const rep = replyOf(mirrored(agent)[0])
  assert.equal(act.v, 1)
  assert.equal(act.status, 'completed')
  assert.equal(act.tools.length, 1)
  assert.equal(act.tools[0].id, 'tool-1')
  assert.equal(act.tools[0].title, 'Read config')
  assert.equal(act.tools[0].kind, 'read')
  assert.equal(act.tools[0].status, 'completed')
  assert.deepEqual(act.tools[0].locations, ['/workspace/a.js:12'])
  assert.equal(act.tools[0].summary, 'First line\n  Token Bearer [REDACTED] ok\n\tlast line')
  assert.deepEqual(JSON.parse(act.tools[0].input), { secret: '[REDACTED]' })
  assert.deepEqual(JSON.parse(act.tools[0].output), { output: 'raw result kept for details', password: '[REDACTED]' })
  assert.doesNotMatch(activities(agent)[0].data.text, /DO_NOT_STORE|abcdefghijklmnop123456/)
  assert.deepEqual(rep, { v: 1, text: 'reply: check' })
  assert.equal(act.thought, 'Plan: inspect workspace.')
  assert.ok(Number.isSafeInteger(act.elapsedMs) && act.elapsedMs >= 0)
  const firstReply = mirrored(agent)[0]
  const footer = agent.events.find(event => event.type === 'command/done'
    && event.data.commandId === firstReply.data.commandId.replace('agy-reply-v1-', 'agy-footer-v1-'))
  assert.ok(activities(agent)[0].seq < firstReply.seq && firstReply.seq < footer.seq)
  assert.equal(footer.data.text, '') // no second copy of the assistant's text in the log

  // Second turn loads history (which emits OLD THOUGHT and old-tool during session/load) -> must NOT leak into turn 2
  flags.onPrompt = undefined
  assert.deepEqual(await host.execute(agent, ' - -\nsecond'), ok)
  assert.equal(activities(agent).length, 2) // second reply has a duration line, not reloaded activity
  const second = replyOf(activities(agent)[1])
  assert.equal(second.thought, undefined)
  assert.equal(second.tools, undefined)
  assert.ok(Number.isSafeInteger(second.elapsedMs))
  assert.deepEqual(replyOf(mirrored(agent)[1]), { v: 1, text: 'reply: second' })

  if (process.env.DSH_INSTALL_DIR) {
    const pkg = (name) => import(pathToFileURL(resolve(process.env.DSH_INSTALL_DIR, '..', name, 'lib', 'index.js')))
    const { Session, KNOWN_SESSION_EVENT_TYPES } = await pkg('dsh-session')
    const { assertReleasedV4Relationships } = await pkg('dsh-session-format-v3-to-v4')
    const header = { version: 4, id: agent.id, createdAt: Date.now(), cwd, isSeeded: false }
    assertReleasedV4Relationships({ header, events: agent.events, inheritedEventCount: 0 }, KNOWN_SESSION_EVENT_TYPES)
    Session.fromRestore(agent.id, agent.events, header, 0, 'detached')
    t.diagnostic('新版本活动/回复日志已通过安装版 DSH v4 关系与 Session.fromRestore 校验')
  }
})

test('ACP 穿插思考按工具进度分段记录并保留合并 thought 字段', async (t) => {
  const cwd = temp(t)
  const saved = new Map()
  const flags = {
    onPrompt({ rawUpdate }) {
      rawUpdate({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'First ' } })
      rawUpdate({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'thought.' } })
      rawUpdate({ sessionUpdate: 'tool_call', toolCallId: 'tool-1', title: 'Read A', kind: 'read', status: 'in_progress' })
      rawUpdate({ sessionUpdate: 'tool_call_update', toolCallId: 'tool-1', status: 'completed' })
      rawUpdate({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Middle thought.' } })
      rawUpdate({ sessionUpdate: 'tool_call', toolCallId: 'tool-2', title: 'Edit A', kind: 'edit', status: 'in_progress' })
      rawUpdate({ sessionUpdate: 'tool_call_update', toolCallId: 'tool-2', status: 'completed' })
      rawUpdate({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Closing thought.' } })
    },
  }
  const host = harness(t, saved, flags)
  const agent = host.agent('session-interleaved', cwd)
  assert.deepEqual(await host.execute(agent, ' - -\ninterleave'), ok)
  const act = JSON.parse(activities(agent)[0].data.text)
  assert.equal(act.thought, 'First thought.\n\nMiddle thought.\n\nClosing thought.')
  assert.deepEqual(act.thoughts, [
    { id: 'thought-0', text: 'First thought.', afterTools: 0 },
    { id: 'thought-1', text: 'Middle thought.', afterTools: 1 },
    { id: 'thought-2', text: 'Closing thought.', afterTools: 2 },
  ])
})

test('额度接口仅接受同源 Owner GET，解析 5h 额度并附着到模型目录', async (t) => {
  const usagePayload = {
    command: {
      name: 'usage',
      data: {
        groups: [{
          name: 'Gemini Models',
          description: 'Models within this group: Alpha',
          buckets: [{ id: 'gemini-5h', window: '5h', remaining_fraction: 0.76, reset_time: '2026-12-02T10:38:56Z' }],
        }],
      },
    },
  }
  const host = harness(t, new Map(), { usagePayload })
  assert.equal((await host.quota(false, 'GET', {})).status, 401)
  assert.equal((await host.quota(false, 'POST')).status, 405)
  const q = await host.quota()
  assert.equal(q.status, 200)
  assert.equal(q.json.ok, true)
  assert.equal(q.json.value.groups[0].remainingPct, 76)
  const cat = await host.catalog()
  assert.equal(cat.json.ok, true)
  assert.equal(cat.json.value.groups[0].models[0].quota.remainingPct, 76)
  assert.equal(cat.json.value.groups[0].models[1].quota, undefined)
})

test('对话标题优先使用 ACP session_info_update 总结结果，无标题时回退并在续接时升级，不覆盖用户手动重命名', async (t) => {
  const cwd = temp(t)
  const saved = new Map()
  const titleStore = new Map()
  const sessionTitle = {
    get: (session) => titleStore.get(session.id),
    rename: (session, title) => {
      const snapshot = { title, messageSeqs: [], source: { kind: 'user' } }
      titleStore.set(session.id, snapshot)
      session.append('session/title', snapshot)
      return snapshot
    },
  }
  const flags = {
    sessionTitle,
    onPrompt({ rawUpdate }) {
      rawUpdate({ sessionUpdate: 'session_info_update', title: '(untitled)' })
      rawUpdate({ sessionUpdate: 'session_info_update', title: 'Fix Quota Display' })
    },
  }
  const host = harness(t, saved, flags)
  const A = host.agent('title-a', cwd)
  assert.deepEqual(await host.execute(A, ' - -\n这是一段很长的用户输入内容，不应该被原样直接当成对话标题显示在侧栏里'), ok)
  assert.equal(sessionTitle.get(A.session)?.title, 'Fix Quota Display')

  // Delayed session_info_update arriving shortly after end_turn is captured in grace window
  flags.onPrompt = ({ rawUpdate, update, send, pendingPrompt }) => {
    update('reply: fast')
    send({ id: pendingPrompt.id, result: { stopReason: 'end_turn' } })
    void setImmediate().then(() => setImmediate()).then(() => rawUpdate({ sessionUpdate: 'session_info_update', title: 'Delayed Summary' }))
  }
  flags.skipDefaultReply = true
  const B = host.agent('title-b', cwd)
  assert.deepEqual(await host.execute(B, ' - -\n快速回复的原始长输入文本测试'), ok)
  assert.equal(sessionTitle.get(B.session)?.title, 'Delayed Summary')
  flags.skipDefaultReply = false

  // User-renamed session must never be overwritten by ACP session_info_update
  flags.onPrompt = ({ rawUpdate }) => {
    rawUpdate({ sessionUpdate: 'session_info_update', title: 'Should Not Overwrite' })
  }
  const C = host.agent('title-c', cwd)
  sessionTitle.rename(C.session, '用户自定义标题')
  assert.deepEqual(await host.execute(C, ' - -\n随便说点什么'), ok)
  assert.equal(sessionTitle.get(C.session)?.title, '用户自定义标题')

  // Fallback on turn 1 when no title arrives, upgraded on turn 2 via session/load session_info_update
  flags.onPrompt = undefined
  const D = host.agent('title-d', cwd)
  // Trigger an aborted turn after prompt to avoid 4s wait while still verifying fallback + turn-2 upgrade
  flags.skipDefaultReply = true
  flags.onPrompt = ({ send, pendingPrompt }) => {
    send({ id: pendingPrompt.id, result: { stopReason: 'max_tokens' } })
  }
  assert.deepEqual(await host.execute(D, ' - -\none two three four five six seven eight'), ok)
  assert.equal(sessionTitle.get(D.session)?.title, 'one two three four five')
  flags.skipDefaultReply = false
  flags.onPrompt = undefined
  flags.onLoad = ({ rawUpdate }) => {
    rawUpdate({ sessionUpdate: 'session_info_update', title: 'Upgraded Summary Title' })
  }
  assert.deepEqual(await host.execute(D, ' - -\ncontinue'), ok)
  assert.equal(sessionTitle.get(D.session)?.title, 'Upgraded Summary Title')

  if (process.env.DSH_INSTALL_DIR) {
    const pkg = (name) => import(pathToFileURL(resolve(process.env.DSH_INSTALL_DIR, '..', name, 'lib', 'index.js')))
    const { Session, KNOWN_SESSION_EVENT_TYPES } = await pkg('dsh-session')
    const { assertReleasedV4Relationships } = await pkg('dsh-session-format-v3-to-v4')
    for (const ag of [A, B, C, D]) {
      const header = { version: 4, id: ag.id, createdAt: Date.now(), cwd, isSeeded: false }
      assertReleasedV4Relationships({ header, events: ag.events, inheritedEventCount: 0 }, KNOWN_SESSION_EVENT_TYPES)
      Session.fromRestore(ag.id, ag.events, header, 0, 'detached')
    }
    t.diagnostic('标题事件已通过安装版 DSH v4 关系与 Session.fromRestore 校验')
  }
})

test('上游 API 错误识别与最多 5 次自动重试：404 恢复、5 次耗尽报错、400/401 不重试、重试等待可取消', async (t) => {
  assert.deepEqual(detectAgyOutputError('\n⚠ NOT_FOUND (code 404): Requested entity was not found.\n'), {
    message: 'NOT_FOUND (code 404): Requested entity was not found.', cleanOutput: '',
  })
  assert.deepEqual(detectAgyOutputError('前半段回复\n\n⚠ INTERNAL (code 500): Backend failed\n'), {
    message: 'INTERNAL (code 500): Backend failed', cleanOutput: '前半段回复',
  })
  assert.equal(detectAgyOutputError('正常回复里提到 NOT_FOUND (code 404) 不会误判'), null)
  assert.equal(isRetryableAgyError('NOT_FOUND (code 404): Requested entity was not found.'), true)
  assert.equal(isRetryableAgyError('RESOURCE_EXHAUSTED (code 429): Quota exceeded'), true)
  assert.equal(isRetryableAgyError('INTERNAL (code 500): Server error'), true)
  assert.equal(isRetryableAgyError('FAILED_PRECONDITION (code 400): User location is not supported for the API use.'), false)
  assert.equal(isRetryableAgyError('UNAUTHENTICATED (code 401): Invalid token'), false)
  assert.equal(isRetryableAgyError('PERMISSION_DENIED (code 403): Forbidden'), false)

  const cwd = temp(t)
  const saved = new Map()
  let attempt = 0
  const flags = {
    retryDelayMs: 0,
    skipDefaultReply: true,
    onPrompt({ rawUpdate, update, send, pendingPrompt }) {
      attempt++
      if (attempt === 1) {
        rawUpdate({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Step 1 thought.' } })
        rawUpdate({ sessionUpdate: 'tool_call', toolCallId: 't-1', title: 'Inspect file', kind: 'read', status: 'completed' })
        update('\n⚠ NOT_FOUND (code 404): Requested entity was not found.\n')
        send({ id: pendingPrompt.id, result: { stopReason: 'end_turn' } })
      } else if (attempt === 2) {
        update('\n⚠ UNAVAILABLE (code 503): Service unavailable\n')
        send({ id: pendingPrompt.id, result: { stopReason: 'end_turn' } })
      } else {
        rawUpdate({ sessionUpdate: 'tool_call', toolCallId: 't-2', title: 'Apply edit', kind: 'edit', status: 'completed' })
        update('Recovered answer')
        send({ id: pendingPrompt.id, result: { stopReason: 'end_turn' } })
      }
    },
  }
  const host = harness(t, saved, flags)
  const A = host.agent('retry-recover', cwd)
  assert.deepEqual(await host.execute(A, ' alpha light\n请完成修改'), ok)
  assert.equal(attempt, 3)
  assert.equal(prompts(host).length, 3)
  assert.equal(prompts(host)[0].params.prompt[0].text, '请完成修改')
  assert.match(prompts(host)[1].params.prompt[0].text, /继续/)
  assert.equal(mirrored(A).length, 1)
  assert.deepEqual(replyOf(mirrored(A)[0]), { v: 1, text: 'Recovered answer' })
  assert.equal(replyOf(activities(A)[0]).thought, 'Step 1 thought.')
  assert.equal(activities(A).length, 1)
  const actA = JSON.parse(activities(A)[0].data.text)
  assert.equal(actA.status, 'completed')
  assert.equal(actA.retryCount, 2)
  assert.deepEqual(actA.tools.map((tool) => tool.id), ['t-1', 't-2'])

  // Exhaust all 5 retries (6 total attempts): must report error diagnostic, no fake settled reply
  let exhaustedAttempts = 0
  flags.onPrompt = ({ update, send, pendingPrompt }) => {
    exhaustedAttempts++
    update('\n⚠ NOT_FOUND (code 404): Requested entity was not found.\n')
    send({ id: pendingPrompt.id, result: { stopReason: 'end_turn' } })
  }
  const B = host.agent('retry-exhaust', cwd)
  assert.deepEqual(await host.execute(B, ' - -\n一直404'), ok)
  assert.equal(exhaustedAttempts, 6)
  assert.equal(mirrored(B).length, 0)
  assert.equal(activities(B).length, 1)
  const actB = JSON.parse(activities(B)[0].data.text)
  assert.equal(actB.status, 'error')
  assert.equal(actB.retryCount, 5)
  assert.match(actB.diagnostic, /已自动重试 5 次仍失败：NOT_FOUND \(code 404\): Requested entity was not found\./)

  // Non-retryable 400 error fails immediately on attempt 1 (0 retries)
  let nonRetryAttempts = 0
  flags.onPrompt = ({ update, send, pendingPrompt }) => {
    nonRetryAttempts++
    update('\n⚠ FAILED_PRECONDITION (code 400): User location is not supported for the API use.\n')
    send({ id: pendingPrompt.id, result: { stopReason: 'end_turn' } })
  }
  const C = host.agent('retry-400', cwd)
  assert.deepEqual(await host.execute(C, ' - -\n地区不支持'), ok)
  assert.equal(nonRetryAttempts, 1)
  assert.equal(mirrored(C).length, 0)
  const actC = JSON.parse(activities(C)[0].data.text)
  assert.equal(actC.status, 'error')
  assert.equal(actC.retryCount, 0)
  assert.match(actC.diagnostic, /FAILED_PRECONDITION \(code 400\)/)
  assert.doesNotMatch(actC.diagnostic, /已自动重试/)

  // Cancel during retry backoff stops immediately without starting retry 1
  const backoffHost = harness(t, new Map(), {
    retryDelayMs: 60_000,
    skipDefaultReply: true,
    onPrompt({ update, send, pendingPrompt }) {
      update('\n⚠ NOT_FOUND (code 404): Requested entity was not found.\n')
      send({ id: pendingPrompt.id, result: { stopReason: 'end_turn' } })
    },
  })
  const D = backoffHost.agent('retry-cancel', cwd)
  assert.deepEqual(await backoffHost.execute(D, ' - -\n退避中取消', { wait: false }), ok)
  for (let i = 0; i < 200; i++) {
    const res = await backoffHost.live(D.id)
    if (res.json?.value?.retry?.attempt === 1) break
    await setImmediate()
  }
  assert.deepEqual((await backoffHost.live(D.id)).json?.value?.retry, { attempt: 1, max: 5 })
  assert.deepEqual((await backoffHost.cancel(D.id)).json, { ok: true, cancelled: true })
  await backoffHost.waitIdle(D.id)
  assert.equal(prompts(backoffHost).length, 1)
  const actD = JSON.parse(activities(D)[0].data.text)
  assert.equal(actD.status, 'aborted')
  assert.equal(actD.retryCount, 0)
  assert.ok([...host.workers, ...backoffHost.workers].every((worker) => worker.exited()))
})

test('ACP elicitation/create 端到端：能力宣告、原生提问作答续跑、错 ID/跨会话隔离、取消/超时/无 provider、预算暂停', async (t) => {
  const cwd = temp(t)
  // Without userQuestions, initialize must NOT advertise elicitation
  const noAskHost = harness(t, new Map())
  const noAskAgent = noAskHost.agent('no-ask', cwd)
  assert.deepEqual(await noAskHost.execute(noAskAgent, ' - -\nhi'), ok)
  assert.deepEqual(noAskHost.calls.find(c => c.method === 'initialize').params.clientCapabilities, {})

  // With userQuestions, initialize advertises form elicitation; elicitation/create pauses inside same session/prompt
  const askedOwners = []
  let elicitResponses = []
  const agySchema = {
    type: 'object',
    properties: {
      q1: { type: 'string', title: 'Pick a color', oneOf: [{ const: '1', title: 'Blue' }, { const: '2', title: 'Green' }] },
      q1_other: { type: 'string', title: 'Other', description: 'Optional free-form answer to: Pick a color' },
      q2: { type: 'array', title: 'Pick traits', items: { anyOf: [{ const: '1', title: 'Fast' }, { const: '2', title: 'Safe' }] } },
      q2_other: { type: 'string', title: 'Other', description: 'Optional free-form answer to: Pick traits' },
    },
  }
  const flags = {
    chatTimeoutMs: 120,
    idleTimeoutMs: 40,
    questionTimeoutMs: 5000,
    skipDefaultReply: true,
    async ask({ agent, questions, signal }) {
      askedOwners.push(agent.id)
      // Wait longer than chatTimeoutMs (120ms) to prove execution deadline is paused while user answers
      await new Promise((resolve) => setTimeout(resolve, 180))
      assert.equal(signal.aborted, false)
      assert.equal(questions.length, 2)
      return {
        answers: [
          { id: questions[0].id, selected: [], custom: 'Purple' },
          { id: questions[1].id, selected: ['Fast'], custom: 'Reliable' },
        ],
      }
    },
    onPrompt({ rawUpdate, send, nativeId }) {
      rawUpdate({ sessionUpdate: 'tool_call', toolCallId: 'ask-1', name: 'ask_question', title: 'Run ask_question', kind: 'other', status: 'in_progress' })
      // First send a wrong-session elicitation (must return cancel without calling ask)
      send({ id: 30_001, method: 'elicitation/create', params: { sessionId: 'foreign-sess', mode: 'form', message: 'Wrong', requestedSchema: agySchema } })
      send({ id: 30_002, method: 'elicitation/create', params: { sessionId: nativeId, toolCallId: 'ask-1', mode: 'form', message: 'The agent has 2 questions.', requestedSchema: agySchema } })
    },
    onClientResponse({ packet, update, send, pendingPrompt }) {
      elicitResponses.push(packet)
      if (packet.id === 30_002) {
        update(`got:${JSON.stringify(packet.result)}`)
        send({ id: pendingPrompt.id, result: { stopReason: 'end_turn' } })
      }
    },
  }
  const host = harness(t, new Map(), flags)
  const A = host.agent('elicit-A', cwd)
  assert.deepEqual(await host.execute(A, ' - -\nask me'), ok)
  assert.deepEqual(host.calls.find(c => c.method === 'initialize').params.clientCapabilities, { elicitation: { form: {} } })
  assert.equal(prompts(host).length, 1)
  assert.deepEqual(askedOwners, ['elicit-A'])
  assert.deepEqual(elicitResponses.find(r => r.id === 30_001).result, { action: 'cancel' })
  assert.deepEqual(elicitResponses.find(r => r.id === 30_002).result, {
    action: 'accept', content: { q1_other: 'Purple', q2: ['1'], q2_other: 'Reliable' },
  })
  assert.deepEqual(replyOf(mirrored(A)[0]), {
    v: 1, text: 'got:{"action":"accept","content":{"q1_other":"Purple","q2":["1"],"q2_other":"Reliable"}}',
  })

  // Cross-session isolation: concurrent A & B route elicitation only to their own owner
  const pairSeen = new Map()
  const isoHost = harness(t, new Map(), {
    skipDefaultReply: true,
    async ask({ agent, questions }) {
      pairSeen.set(agent.id, questions[0].question)
      return { answers: [{ id: questions[0].id, selected: [], custom: `ans-${agent.id}` }] }
    },
    onPrompt({ send, nativeId, pendingPrompt }) {
      const label = pendingPrompt.params.prompt[0].text
      send({ id: 31_000, method: 'elicitation/create', params: {
        sessionId: nativeId, mode: 'form', message: label,
        requestedSchema: { type: 'object', properties: { reply: { type: 'string', title: label } }, required: ['reply'] },
      } })
    },
    onClientResponse({ packet, update, send, pendingPrompt }) {
      if (packet.id === 31_000) {
        update(packet.result.content.reply)
        send({ id: pendingPrompt.id, result: { stopReason: 'end_turn' } })
      }
    },
  })
  const isoA = isoHost.agent('iso-A', cwd), isoB = isoHost.agent('iso-B', cwd)
  await Promise.all([isoHost.execute(isoA, ' - -\nQ-A'), isoHost.execute(isoB, ' - -\nQ-B')])
  assert.equal(pairSeen.get('iso-A'), 'Q-A')
  assert.equal(pairSeen.get('iso-B'), 'Q-B')
  assert.equal(replyOf(mirrored(isoA)[0]).text, 'ans-iso-A')
  assert.equal(replyOf(mirrored(isoB)[0]).text, 'ans-iso-B')

  // NO_PROVIDER declines cleanly without crashing prompt
  let declinedResult
  const noProvHost = harness(t, new Map(), {
    skipDefaultReply: true,
    async ask() { throw Object.assign(new Error('no answerer'), { code: 'NO_PROVIDER' }) },
    onPrompt({ send, nativeId }) {
      send({ id: 32_000, method: 'elicitation/create', params: { sessionId: nativeId, mode: 'form', message: 'Q', requestedSchema: agySchema } })
    },
    onClientResponse({ packet, update, send, pendingPrompt }) {
      if (packet.id === 32_000) {
        declinedResult = packet.result
        update('fallback after decline')
        send({ id: pendingPrompt.id, result: { stopReason: 'end_turn' } })
      }
    },
  })
  const np = noProvHost.agent('no-prov', cwd)
  assert.deepEqual(await noProvHost.execute(np, ' - -\nno provider'), ok)
  assert.deepEqual(declinedResult, { action: 'decline' })
  assert.equal(replyOf(mirrored(np)[0]).text, 'fallback after decline')

  // Cancel while question card is open aborts ask signal (closing card) and ignores late answer
  let cardSignal
  let resolveLateCancel
  const cancelHost = harness(t, new Map(), {
    skipDefaultReply: true,
    ask({ signal, questions }) {
      cardSignal = signal
      return new Promise((resolve) => {
        resolveLateCancel = () => resolve({ answers: [{ id: questions[0].id, selected: ['Blue'] }, { id: questions[1].id, selected: ['Fast'] }] })
      })
    },
    onPrompt({ send, nativeId }) {
      send({ id: 33_000, method: 'elicitation/create', params: { sessionId: nativeId, mode: 'form', message: 'Wait', requestedSchema: agySchema } })
    },
  })
  const cAgent = cancelHost.agent('elicit-cancel', cwd)
  assert.deepEqual(await cancelHost.execute(cAgent, ' - -\ncancel me', { wait: false }), ok)
  for (let i = 0; i < 200 && !cardSignal; i++) await setImmediate()
  assert.ok(cardSignal)
  assert.equal(cardSignal.aborted, false)
  assert.deepEqual((await cancelHost.cancel(cAgent.id)).json, { ok: true, cancelled: true })
  await cancelHost.waitIdle(cAgent.id)
  assert.equal(cardSignal.aborted, true)
  resolveLateCancel?.()
  assert.equal(mirrored(cAgent).length, 0)
  assert.equal(JSON.parse(activities(cAgent)[0].data.text).status, 'aborted')

  // Subprocess exit while question card is open aborts ask signal (closing card)
  let exitCardSignal
  let exitWorker
  const exitHost = harness(t, new Map(), {
    retryDelayMs: 0,
    skipDefaultReply: true,
    ask({ signal }) {
      exitCardSignal = signal
      return new Promise(() => {})
    },
    onPrompt({ send, nativeId, finish }) {
      exitWorker = finish
      send({ id: 33_500, method: 'elicitation/create', params: { sessionId: nativeId, mode: 'form', message: 'Exit', requestedSchema: agySchema } })
    },
  })
  const eAgent = exitHost.agent('elicit-exit', cwd)
  assert.deepEqual(await exitHost.execute(eAgent, ' - -\nexit worker', { wait: false }), ok)
  for (let i = 0; i < 200 && !exitCardSignal; i++) await setImmediate()
  assert.ok(exitCardSignal)
  assert.equal(exitCardSignal.aborted, false)
  exitWorker()
  await exitHost.waitIdle(eAgent.id)
  assert.equal(exitCardSignal.aborted, true)

  // Question timeout rejects late answer and returns cancel to AGY
  let timeoutResponse
  let resolveLateTimeout
  const qTimeoutHost = harness(t, new Map(), {
    questionTimeoutMs: 40,
    skipDefaultReply: true,
    ask({ questions }) {
      return new Promise((resolve) => {
        resolveLateTimeout = () => resolve({ answers: [{ id: questions[0].id, selected: ['Blue'] }, { id: questions[1].id, selected: ['Fast'] }] })
      })
    },
    onPrompt({ send, nativeId }) {
      send({ id: 34_000, method: 'elicitation/create', params: { sessionId: nativeId, mode: 'form', message: 'Timeout', requestedSchema: agySchema } })
    },
    onClientResponse({ packet, update, send, pendingPrompt }) {
      if (packet.id === 34_000) {
        timeoutResponse = packet.result
        update('timed out question')
        send({ id: pendingPrompt.id, result: { stopReason: 'end_turn' } })
      }
    },
  })
  const qt = qTimeoutHost.agent('elicit-timeout', cwd)
  assert.deepEqual(await qTimeoutHost.execute(qt, ' - -\ntimeout q'), ok)
  assert.deepEqual(timeoutResponse, { action: 'cancel' })
  resolveLateTimeout?.()
  assert.equal(replyOf(mirrored(qt)[0]).text, 'timed out question')

  // Active execution deadline aborts with accurate retryCount=0 and does not retry
  const deadlineHost = harness(t, new Map(), { chatTimeoutMs: 50, holdPrompt: true })
  const dl = deadlineHost.agent('exec-deadline', cwd)
  assert.deepEqual(await deadlineHost.execute(dl, ' - -\nslow'), ok)
  assert.equal(prompts(deadlineHost).length, 1)
  const dlAct = JSON.parse(activities(dl)[0].data.text)
  assert.equal(dlAct.status, 'aborted')
  assert.equal(dlAct.retryCount, 0)
  assert.match(dlAct.diagnostic, /达到总时限.*已发起 0 次自动重试/)
  // Deadline timeout records an error notice; normal completion records a completed notice
  const dlNotices = (await deadlineHost.liveAll(0)).json
  assert.equal(dlNotices.notices.length, 1)
  assert.equal(dlNotices.notices[0].sessionId, dl.id)
  assert.equal(dlNotices.notices[0].status, 'error')
  const doneNotices = (await host.liveAll(0)).json
  assert.equal(doneNotices.notices.length, 1)
  assert.equal(doneNotices.notices[0].sessionId, A.id)
  assert.equal(doneNotices.notices[0].status, 'completed')
  assert.deepEqual((await host.liveAll('init')).json.notices, [])
})

test('重试边界：无标记/多行/超截断错误、RPC 永久拒绝、未验证历史不重放、恢复 worker 仍宣告表单', async (t) => {
  // Unit checks for bare, multi-line, and prose non-error
  assert.deepEqual(detectAgyOutputError('NOT_FOUND (code 404): Requested entity was not found.\n'), {
    message: 'NOT_FOUND (code 404): Requested entity was not found.', cleanOutput: '',
  })
  assert.deepEqual(detectAgyOutputError('Agent execution terminated due to error.\n'), {
    message: 'Agent execution terminated due to error.', cleanOutput: '',
  })
  assert.deepEqual(detectAgyOutputError('前半段\n\n⚠ INTERNAL (code 500): Backend failed\n  Details: upstream reset\n  Request ID: req-1\n'), {
    message: 'INTERNAL (code 500): Backend failed Details: upstream reset Request ID: req-1', cleanOutput: '前半段',
  })
  assert.equal(detectAgyOutputError('说明如下：\nNOT_FOUND (code 404): Requested entity was not found.\n'), null)

  const cwd = temp(t)

  // 1) Bare error + multi-line error + warning past 256 KiB OUTPUT_LIMIT + recovery worker still advertises form
  let step = 0
  let recoveryAsked = 0
  const host = harness(t, new Map(), {
    retryDelayMs: 0,
    skipDefaultReply: true,
    async ask({ questions: [q] }) {
      recoveryAsked++
      return { answers: [{ id: q.id, selected: [], custom: 'confirmed' }] }
    },
    onPrompt({ update, send, pendingPrompt, nativeId }) {
      step++
      if (step === 1) {
        update('NOT_FOUND (code 404): Requested entity was not found.\n')
        send({ id: pendingPrompt.id, result: { stopReason: 'end_turn' } })
      } else if (step === 2) {
        update('part-2\n\n⚠ INTERNAL (code 500): Backend failed\n  Details: upstream reset\n')
        send({ id: pendingPrompt.id, result: { stopReason: 'end_turn' } })
      } else if (step === 3) {
        // Emit >256 KiB followed by a warning trailer beyond OUTPUT_LIMIT
        update('x'.repeat(265 * 1024))
        update('\n⚠ UNAVAILABLE (code 503): Service unavailable\n')
        send({ id: pendingPrompt.id, result: { stopReason: 'end_turn' } })
      } else {
        // Recovery worker asks a form question and continues
        send({ id: 35_000, method: 'elicitation/create', params: {
          sessionId: nativeId, mode: 'form', message: 'After retry',
          requestedSchema: { type: 'object', properties: { note: { type: 'string', title: 'Note' } }, required: ['note'] },
        } })
      }
    },
    onClientResponse({ packet, update, send, pendingPrompt }) {
      if (packet.id === 35_000) {
        update(`done:${packet.result.content.note}`)
        send({ id: pendingPrompt.id, result: { stopReason: 'end_turn' } })
      }
    },
  })
  const A = host.agent('retry-edge', cwd)
  assert.deepEqual(await host.execute(A, ' - -\nedge test'), ok)
  assert.equal(step, 4)
  assert.equal(recoveryAsked, 1)
  // Every worker (including recovery workers) advertised elicitation form capability
  const inits = host.calls.filter(c => c.method === 'initialize')
  assert.equal(inits.length, 4)
  assert.ok(inits.every(c => c.params.clientCapabilities?.elicitation?.form !== undefined))
  assert.equal(mirrored(A).length, 1)

  // 2) RPC permanent rejections (403, -32602, FAILED_PRECONDITION) must NOT retry
  for (const [label, rpcErr] of [
    ['rpc-403', { code: 403, message: 'Forbidden' }],
    ['rpc-invalid-params', { code: -32602, message: 'Invalid params' }],
    ['rpc-region', { code: -32000, message: 'FAILED_PRECONDITION (code 400): User location is not supported' }],
    ['rpc-data-403', { code: -32603, message: 'Upstream failure', data: { status: 'PERMISSION_DENIED', code: 403 } }],
  ]) {
    let calls = 0
    const permHost = harness(t, new Map(), {
      retryDelayMs: 0,
      skipDefaultReply: true,
      onPrompt({ send, pendingPrompt }) {
        calls++
        send({ id: pendingPrompt.id, error: rpcErr })
      },
    })
    const ag = permHost.agent(label, cwd)
    assert.deepEqual(await permHost.execute(ag, ' - -\ntest'), ok)
    assert.equal(calls, 1, `${label} should not retry`)
    const act = JSON.parse(activities(ag)[0].data.text)
    assert.equal(act.status, 'error')
    assert.equal(act.retryCount, 0)
    assert.doesNotMatch(act.diagnostic, /已自动重试/)
  }

  // 3) Unverified history after unknown-outcome RPC error must NOT open newSession or replay original prompt
  const unverifiedHost = harness(t, new Map(), {
    retryDelayMs: 0,
    skipDefaultReply: true,
    onPrompt({ send, pendingPrompt }) {
      send({ id: pendingPrompt.id, error: { code: -32000, message: '503 Service Unavailable' } })
    },
  })
  const uv = unverifiedHost.agent('unverified-rpc', cwd)
  assert.deepEqual(await unverifiedHost.execute(uv, ' - -\nrun side-effect command'), ok)
  assert.equal(unverifiedHost.calls.filter(c => c.method === 'session/new').length, 1)
  assert.equal(prompts(unverifiedHost).length, 1)
  const uvAct = JSON.parse(activities(uv)[0].data.text)
  assert.equal(uvAct.status, 'error')
  assert.equal(uvAct.retryCount, 0)
  assert.match(uvAct.diagnostic, /无法确认本轮消息已送达/)

  // 4) Verified history after unknown-outcome RPC error DOES continue via CONTINUE_PROMPT (not replaying original)
  let verAttempt = 0
  const verifiedHost = harness(t, new Map(), {
    retryDelayMs: 0,
    skipDefaultReply: true,
    noHistory: true,
    onLoad({ update }) {
      update('verify me', 'user')
    },
    onPrompt({ update, send, pendingPrompt }) {
      verAttempt++
      if (verAttempt === 1) {
        send({ id: pendingPrompt.id, error: { code: -32000, message: '503 Service Unavailable' } })
      } else {
        update('continued safely')
        send({ id: pendingPrompt.id, result: { stopReason: 'end_turn' } })
      }
    },
  })
  const ver = verifiedHost.agent('verified-rpc', cwd)
  assert.deepEqual(await verifiedHost.execute(ver, ' - -\nverify me'), ok)
  assert.equal(verAttempt, 2)
  assert.equal(verifiedHost.calls.filter(c => c.method === 'session/new').length, 1)
  assert.equal(prompts(verifiedHost)[0].params.prompt[0].text, 'verify me')
  assert.match(prompts(verifiedHost)[1].params.prompt[0].text, /继续/)
  assert.equal(replyOf(mirrored(ver)[0]).text, 'continued safely')

  // 5) Attachment prompt with unknown-outcome RPC error fails closed even if text caption appears in history
  const attachFile = join(cwd, 'payload.txt')
  const attHost = harness(t, new Map(), {
    retryDelayMs: 0,
    skipDefaultReply: true,
    noHistory: true,
    attachments: { fileHostPath: () => attachFile },
    onLoad({ update }) { update('with file', 'user') },
    onPrompt({ send, pendingPrompt }) {
      send({ id: pendingPrompt.id, error: { code: -32000, message: '503 Service Unavailable' } })
    },
  })
  const attAg = attHost.agent('attach-unknown', cwd)
  const attRes = await attHost.execute(attAg, ' - -\nwith file', {
    attachments: [{ type: 'file', attachment: { attachmentId: 'f1', bytes: 10, name: 'payload.txt' } }],
  })
  assert.equal(attRes.kind, 'success')
  assert.equal(prompts(attHost).length, 1)
  assert.equal(JSON.parse(activities(attAg)[0].data.text).retryCount, 0)
})

test('空闲超时检测：持续活动不断开、真正无进展卡死触发续跑重试、未确认送达的静默卡死不重放', async (t) => {
  const cwd = temp(t)

  // 1) Continuous ACP activity resets idleWatch so long active turns finish without false stall
  const activeHost = harness(t, new Map(), {
    idleTimeoutMs: 55,
    skipDefaultReply: true,
    onPrompt({ rawUpdate, update, send, pendingPrompt }) {
      let tick = 0
      const interval = setInterval(() => {
        tick++
        rawUpdate({ sessionUpdate: 'tool_call', toolCallId: `step-${tick}`, title: `Step ${tick}`, kind: 'read', status: 'completed' })
        if (tick >= 5) {
          clearInterval(interval)
          update('long active turn ok')
          send({ id: pendingPrompt.id, result: { stopReason: 'end_turn' } })
        }
      }, 25)
    },
  })
  const activeAg = activeHost.agent('idle-active', cwd)
  assert.deepEqual(await activeHost.execute(activeAg, ' - -\nlong task'), ok)
  assert.equal(prompts(activeHost).length, 1)
  assert.equal(replyOf(mirrored(activeAg)[0]).text, 'long active turn ok')
  assert.equal(JSON.parse(activities(activeAg)[0].data.text).tools.length, 5)

  // 2) Stall after tool activity triggers cancel + verified-session retry and recovers
  let stallAttempt = 0
  const stallHost = harness(t, new Map(), {
    idleTimeoutMs: 40,
    retryDelayMs: 0,
    skipDefaultReply: true,
    onPrompt({ rawUpdate, update, send, pendingPrompt }) {
      stallAttempt++
      if (stallAttempt === 1) {
        rawUpdate({ sessionUpdate: 'tool_call', toolCallId: 'before-stall', title: 'Initial work', kind: 'execute', status: 'completed' })
        // Hang silently without finishing prompt
      } else {
        rawUpdate({ sessionUpdate: 'tool_call', toolCallId: 'after-stall', title: 'Resumed work', kind: 'edit', status: 'completed' })
        update('recovered from stall')
        send({ id: pendingPrompt.id, result: { stopReason: 'end_turn' } })
      }
    },
  })
  const stallAg = stallHost.agent('idle-recover', cwd)
  assert.deepEqual(await stallHost.execute(stallAg, ' - -\nstall then recover'), ok)
  assert.equal(stallAttempt, 2)
  assert.equal(prompts(stallHost).length, 2)
  assert.match(prompts(stallHost)[1].params.prompt[0].text, /继续/)
  assert.ok(stallHost.calls.some(c => c.method === 'session/cancel'))
  assert.equal(replyOf(mirrored(stallAg)[0]).text, 'recovered from stall')
  const stallAct = JSON.parse(activities(stallAg)[0].data.text)
  assert.equal(stallAct.status, 'completed')
  assert.equal(stallAct.retryCount, 1)
  assert.deepEqual(stallAct.tools.map(x => x.id), ['before-stall', 'after-stall'])

  // 3) Long-running in_progress tool call pauses idleWatch and is NOT falsely killed/retried;
  //    once it finishes, a subsequent hang DOES trigger stall retry and clears live.retry upon progress
  let toolRetryAttempt = 0
  let liveRetryDuringProgress
  const longToolHost = harness(t, new Map(), {
    idleTimeoutMs: 40,
    retryDelayMs: 0,
    skipDefaultReply: true,
    onPrompt({ rawUpdate, update, send, pendingPrompt }) {
      toolRetryAttempt++
      if (toolRetryAttempt === 1) {
        rawUpdate({ sessionUpdate: 'tool_call', toolCallId: 'long-cmd', title: 'Run installer', kind: 'execute', status: 'in_progress' })
        // Sleep >3x idleTimeoutMs while tool is in_progress (must NOT be killed!)
        setTimeout(() => {
          rawUpdate({ sessionUpdate: 'tool_call_update', toolCallId: 'long-cmd', status: 'completed' })
          // Now hang silently after tool completed -> idleWatch resumes and triggers stall retry
        }, 140)
      } else {
        rawUpdate({ sessionUpdate: 'tool_call', toolCallId: 'after-long', title: 'Verify install', kind: 'read', status: 'in_progress' })
        setTimeout(async () => {
          liveRetryDuringProgress = (await longToolHost.live(longToolAg.id)).json?.value?.retry
          rawUpdate({ sessionUpdate: 'tool_call_update', toolCallId: 'after-long', status: 'completed' })
          update('installer finished and resumed')
          send({ id: pendingPrompt.id, result: { stopReason: 'end_turn' } })
        }, 30)
      }
    },
  })
  const longToolAg = longToolHost.agent('idle-long-tool', cwd)
  assert.deepEqual(await longToolHost.execute(longToolAg, ' - -\nrun long installer'), ok)
  assert.equal(toolRetryAttempt, 2)
  assert.equal(liveRetryDuringProgress, undefined)
  assert.equal(replyOf(mirrored(longToolAg)[0]).text, 'installer finished and resumed')
  const longToolAct = JSON.parse(activities(longToolAg)[0].data.text)
  assert.equal(longToolAct.retryCount, 1)
  assert.deepEqual(longToolAct.tools.map(x => [x.id, x.status]), [['long-cmd', 'completed'], ['after-long', 'completed']])

  // 4) Silent stall on attempt 0 with unverified history fails closed (0 retries, no newSession)
  const silentHost = harness(t, new Map(), {
    idleTimeoutMs: 40,
    retryDelayMs: 0,
    holdPrompt: true,
  })
  const silentAg = silentHost.agent('idle-silent-unverified', cwd)
  assert.deepEqual(await silentHost.execute(silentAg, ' - -\nsilent hang'), ok)
  assert.equal(silentHost.calls.filter(c => c.method === 'session/new').length, 1)
  assert.equal(prompts(silentHost).length, 1)
  const silentAct = JSON.parse(activities(silentAg)[0].data.text)
  assert.equal(silentAct.status, 'error')
  assert.equal(silentAct.retryCount, 0)
  assert.match(silentAct.diagnostic, /无法确认本轮消息已送达/)
})

test('插件设置接口：同源 Owner 鉴权、参数校验、持久化与实时生效（调整重试上限）', async (t) => {
  const cwd = temp(t)
  const settingsStore = new Map()
  let attempts = 0
  const host = harness(t, new Map(), {
    settingsStore,
    retryDelayMs: 0,
    skipDefaultReply: true,
    onPrompt({ update, send, pendingPrompt }) {
      attempts++
      update('\n⚠ NOT_FOUND (code 404): Requested entity was not found.\n')
      send({ id: pendingPrompt.id, result: { stopReason: 'end_turn' } })
    },
  })
  assert.equal((await host.settings('GET', undefined, {})).status, 401)
  assert.equal((await host.settings('DELETE')).status, 405)
  const initial = await host.settings('GET')
  assert.equal(initial.status, 200)
  assert.deepEqual(initial.json.value, DEFAULT_SETTINGS)

  // Invalid bounds rejected without changing saved values
  const invalid = await host.settings('PUT', { maxRetries: 99 })
  assert.equal(invalid.status, 400)
  assert.equal(invalid.json.ok, false)

  // Valid update persists and takes effect immediately on the next chat
  const updated = await host.settings('PUT', { maxRetries: 2, quotaPollActiveSec: 10, notifyWhenFocused: true })
  assert.equal(updated.status, 200)
  assert.equal(updated.json.value.maxRetries, 2)
  assert.equal(updated.json.value.quotaPollActiveSec, 10)
  assert.equal(updated.json.value.notifyWhenFocused, true)

  const ag = host.agent('settings-retry', cwd)
  assert.deepEqual(await host.execute(ag, ' - -\nretry cap 2'), ok)
  assert.equal(attempts, 3) // 1 initial + 2 retries
  const act = JSON.parse(activities(ag)[0].data.text)
  assert.equal(act.retryCount, 2)
  assert.match(act.diagnostic, /已自动重试 2 次仍失败/)

  // Reloading Host preserves persisted settings
  await host.close()
  const reloaded = harness(t, new Map(), { settingsStore })
  const persisted = await reloaded.settings('GET')
  assert.equal(persisted.json.value.maxRetries, 2)
  assert.equal(persisted.json.value.quotaPollActiveSec, 10)
  assert.equal(persisted.json.value.notifyWhenFocused, true)
})
