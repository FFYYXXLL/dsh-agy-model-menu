import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import { build } from '../client/build.mjs'

const artifact = await readFile(new URL('../client.js', import.meta.url), 'utf8')
const source = await readFile(new URL('../client/core.js', import.meta.url), 'utf8')
const core = runInNewContext(`${source}; ({ observable, createRoutes, createCatalog, createQuota, createSettingsStore, normalizeSettings, DEFAULT_SETTINGS, createActiveSessions, formatSessionNotice, resolveQuotaFromState, groupsOf, filterGroups,
  commandBody, commandLine, normalizeCatalog, normalizeFileLinks, parseLocation, replayDefinitions, bindComposer, sendClaim, stripExplicitRoute, ROUTE_TOKEN, sameNative, chooseNativeRoute, statsReadings, contextTone, capsulePosition, toolDetail })`,
{ AbortController, setTimeout, clearTimeout, queueMicrotask, console })
const json = value => JSON.parse(JSON.stringify(value))
const agy = (model = 'gemini-pro', effort = 'high') => ({ kind: 'agy', model, effort })
const remote = execute => ({ commands: { execute } })
const tick = () => new Promise(resolve => queueMicrotask(resolve))

function localStorage() {
  const data = new Map()
  return { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) }
}

function mockContext(viewer = false) {
  const slots = new Map(), definitions = [], sources = [], disposals = [], listeners = new Map()
  let mod, calls = []
  const window = { localStorage: localStorage(), __ModuleLoader__: { load(entry) { mod = entry } } }
  if (viewer) window.__DSH_LIVESHARE_VIEWER__ = {}
  runInNewContext(artifact, { window, AbortController, setTimeout, clearTimeout, queueMicrotask, console })
  assert.equal(mod.id, 'dsh-agy-model-menu')
  const plugin = mod.factory(name => {
    calls.push(name)
    if (name === 'react') return { createElement: (...args) => args }
    if (name === 'react-dom') return { createPortal: () => null }
    if (name === '@deepseek-ai/dsh-client-ui-primitives') return { StateDot: () => null }
    assert.fail(`Unexpected runtime import ${name}`)
  })
  assert.deepEqual(calls, ['react', 'react-dom', '@deepseek-ai/dsh-client-ui-primitives'])
  const ctx = {
    effect(fn) { disposals.push(fn()) },
    locale: { register: () => () => {}, bind: () => x => x },
    on(event, fn) { listeners.set(event, fn) },
    slots: { inject: (_key, fn) => fn(), register(opts, component) {
      const key = opts.key === undefined ? opts.name : `${opts.name}:${opts.key}`
      slots.set(key, { opts, component })
      return () => slots.delete(key)
    } },
    uiConversation: { events: { entries: () => definitions, register(d) { definitions.push(d); return () => definitions.splice(definitions.indexOf(d), 1) } } },
    inputTriggers: { registerSource(source) { sources.push(source); return () => sources.splice(sources.indexOf(source), 1) } },
    sessions: { binding: () => undefined, subagentAddress: () => undefined },
  }
  plugin.apply(ctx)
  return { plugin, ctx, slots, definitions, sources, listeners, storage: window.localStorage, dispose: () => disposals.reverse().forEach(fn => fn()) }
}

test('precompiled factory is reproducible, scoped and below the viewer override', async () => {
  assert.equal(artifact, await build())
  const env = mockContext()
  assert.ok(env.plugin.inject.includes('modelDirectories'))
  assert.ok(env.plugin.inject.includes('commandUi'))
  for (const key of ['conversation.input.model', 'conversation.input.activity']) {
    const seat = env.slots.get(key)
    assert.ok(seat.opts.priority > -10 && seat.opts.priority < -5)
    assert.equal(seat.opts.children, undefined)
  }
  const quotaSeat = env.slots.get('conversation.input.right')
  assert.equal(quotaSeat?.opts.id, 'agy-model-menu-quota')
  assert.equal(quotaSeat?.opts.order, 14)
  const statsSeat = env.slots.get('conversation.composer.dock')
  assert.equal(statsSeat?.opts.id, 'agy-model-menu-stats')
  assert.equal(statsSeat?.opts.order, 2)
  const sidebarSeat = env.slots.get('sidebar.session.row.leading')
  assert.equal(sidebarSeat?.opts.id, 'agy-model-menu-running')
  assert.equal(sidebarSeat?.opts.order, 10)
  assert.equal(env.slots.get('settings.section')?.opts.id, 'agy-model-menu')
  assert.equal(env.slots.get('settings.section.icon')?.opts.id, 'agy-model-menu')
  assert.equal(env.slots.get('plugins.bundle.config:dsh-agy-model-menu')?.opts.key, 'dsh-agy-model-menu')
  assert.equal(env.sources.length, 1)
  assert.equal(env.sources[0].name, 'dsh-agy-model-menu')
  assert.equal(await env.sources[0].matchEnter({ sessionId: 'one' }, '/model'), undefined)
  assert.equal(env.definitions.length, 5)
  assert.ok(env.slots.has('conversation.chat.node:agy-model-menu-footer'))
  env.dispose()
  assert.equal(env.slots.size, 0)
  assert.equal(env.sources.length, 0)
  assert.equal(env.definitions.length, 0)
  const viewer = mockContext(true)
  assert.equal(viewer.slots.has('conversation.input.model'), false)
  assert.equal(viewer.slots.has('conversation.input.right'), false)
  assert.equal(viewer.slots.has('conversation.composer.dock'), false)
  assert.equal(viewer.slots.has('conversation.input.activity'), false)
  assert.equal(viewer.slots.has('sidebar.session.row.leading'), false)
  assert.equal(viewer.slots.has('settings.section'), false)
  assert.equal(viewer.slots.has('plugins.bundle.config:dsh-agy-model-menu'), false)
  assert.equal(viewer.sources.length, 0)
  viewer.dispose()
})

test('tool details split complete terminal envelopes and preserve literal output', () => {
  const head = 'Created At: 2026-12-02T22:02:18+08:00 Completed At: 2026-12-02T22:02:31+08:00'
  const parse = (summary, kind = 'execute') => json(core.toolDetail({ kind, summary }))
  const multiline = `${head}\nCommand exited with code 0.\nCommand output:\n  PID USER\n    1 root\n<img src=x>`
  assert.deepEqual(parse(multiline), { output: '  PID USER\n    1 root\n<img src=x>', exitCode: 0, elapsed: 13000 })
  assert.deepEqual(parse(`${head} Command exited with code 1. Command output: PID USER 1 root`), {
    output: 'PID USER 1 root', exitCode: 1, elapsed: 13000,
  })
  assert.deepEqual(parse(`${head} Command exited with code 0.`), { output: '', exitCode: 0, elapsed: 13000 })
  assert.deepEqual(parse(`${head} Command exited with…`), { output: `${head} Command exited with…` })
  assert.deepEqual(parse(multiline, 'read'), { output: multiline })
})

test('AGY footer reads live context over replayed context and omits unreported metrics', () => {
  const result = (state, live) => json(core.statsReadings(state, live))
  assert.deepEqual(result(null), { rounds: null, tokens: null, cache: null, context: null })
  const stats = { rounds: 2, totalTokens: 2500, cacheRead: 10, cacheInput: 40, context: { used: 80, size: 100 } }
  assert.deepEqual(result(stats), { rounds: 2, tokens: 2500, cache: 25, context: { used: 80, size: 100, percent: 80 } })
  assert.equal(result(stats, { used: 10, size: 100 }).context.percent, 10)
  assert.equal(result(stats, { used: 200, size: 100 }).context.percent, 100)
  assert.equal(result({ ...stats, cacheRead: 0 }).cache, 0)
})

test('AGY context warnings use the 75% and 90% thresholds without rounding up', () => {
  for (const [used, percent, tone] of [
    [749, 74, undefined], [750, 75, 'warning'], [899, 89, 'warning'], [900, 90, 'critical'], [1200, 100, 'critical'],
  ]) {
    const { context } = core.statsReadings(null, { used, size: 1000 })
    assert.equal(context.percent, percent)
    assert.equal(core.contextTone(context), tone)
  }
  assert.equal(core.contextTone(null), undefined)
})

test('AGY capsule prefers above the composer and clamps to the viewport', () => {
  const viewport = { width: 400, height: 700 }, pop = { width: 320, height: 140 }
  assert.deepEqual(json(core.capsulePosition({ top: 500, bottom: 526, left: 130, width: 140 }, pop, viewport)), { top: 354, left: 40 })
  assert.deepEqual(json(core.capsulePosition({ top: 20, bottom: 46, left: 0, width: 70 }, pop, viewport)), { top: 52, left: 12 })
  assert.deepEqual(json(core.capsulePosition({ top: 100, bottom: 126, left: 350, width: 50 }, pop, viewport)), { top: 132, left: 68 })
  assert.deepEqual(json(core.capsulePosition({ top: 80, bottom: 106, left: 25, width: 150 }, { width: 176, height: 176 }, { width: 200, height: 200 })), { top: 12, left: 12 })
})

test('agy prompt delegates to the native DSH user content factory', () => {
  const env = mockContext()
  const { component: renderPrompt } = env.slots.get('conversation.chat.node:agy-model-menu-input')
  const text = '第一行\n\nSecond line https://example.com/'
  const node = { data: { text } }
  const loadImage = () => assert.fail('Text-only prompts do not load images')
  const nativeOutput = Symbol('native content')
  let calls = 0
  const row = renderPrompt({ node, loadImage, renderFactorySlot(name, props, options) {
    calls++
    assert.equal(name, 'conversation.chat.user.content')
    assert.deepEqual(json(props.content), { text, attachments: [], extraBlocks: [] })
    assert.equal(props.loadImage, loadImage)
    assert.deepEqual(json(props.facts), {})
    assert.equal(props.interactive, false)
    assert.equal(options.fallback[2], text)
    return nativeOutput
  } })
  assert.equal(calls, 1)
  assert.equal(row[1].className, 'agym-user-row')
  assert.equal(row[2], nativeOutput)
  assert.equal(renderPrompt({ node })[2][2], text)
  assert.equal(renderPrompt({ node: { data: { text: '' } } }), null)
  const photo = { attachmentId: 'img-1', bytes: 42, mediaType: 'image/png' }
  const doc = { attachmentId: 'file-1', bytes: 12, name: 'note.txt' }
  let seenWithAttachments
  renderPrompt({
    node: { data: { text: '', attachments: [{ type: 'image', image: { attachment: photo } }, { type: 'file', file: doc }] } },
    loadImage,
    renderFactorySlot(_name, props) { seenWithAttachments = props; return nativeOutput },
  })
  assert.deepEqual(json(seenWithAttachments.content), {
    text: '',
    attachments: [{ type: 'image', image: { attachment: photo } }, { type: 'file', file: doc }],
    extraBlocks: [],
  })
  env.dispose()
})

test('route is keyed by session, validated, reloads locally, and unset returns to native', () => {
  const storage = localStorage()
  let routes = core.createRoutes(() => storage)
  routes.set('A', agy('gemini-pro', 'high'))
  routes.set('B', agy('claude-opus', 'low'))
  assert.equal(routes.set('C', agy('bad id', 'low')), false)
  assert.equal(routes.forSession('C').getSnapshot(), null)
  assert.deepEqual(json(routes.forSession('A').getSnapshot()), agy())
  assert.deepEqual(json(routes.forSession('B').getSnapshot()), agy('claude-opus', 'low'))
  routes.dispose()
  routes = core.createRoutes(() => storage)
  assert.equal(routes.forSession('A').getSnapshot().effort, 'high')
  routes.set('A', null)
  assert.equal(routes.forSession('A').getSnapshot(), null)
  assert.equal(routes.forSession('B').getSnapshot().effort, 'low')
  assert.equal(core.createRoutes(() => storage).forSession('A').getSnapshot(), null)
})

test('unified groups retain multiple native providers with the same model id', () => {
  const model = { id: 'same', name: 'Gemini Pro' }
  const groups = core.groupsOf([
    { id: 'third', name: 'Third', models: [model] }, { id: 'deepseek-official', name: 'Official', models: [model] },
    { id: 'deepseek-account', name: 'Account', models: [model] }, { id: 'agy', name: 'Native agy', models: [model] },
  ], [{ id: 'agy', name: 'Antigravity', models: [model] }], g => g.name)
  assert.deepEqual(json(groups.map(g => g.name)), ['Account', 'Official', 'Third', 'Native agy', 'Antigravity'])
  assert.equal(new Set(groups.flatMap(g => g.rows.map(r => r.key))).size, 5)
  assert.equal(core.filterGroups(groups, 'gpro').length, 5)
  assert.equal(core.filterGroups(groups, 'zz').length, 0)
  assert.ok(core.sameNative({ provider: 'third', model: 'same' }, { provider: 'third', model: 'same', reasoningEffort: 'high' }))
  assert.equal(core.sameNative({ provider: 'agy', model: 'same' }, { provider: 'third', model: 'same' }), false)
})

test('native same-choice returns without RPC; refusal and stale success keep ACP active', async () => {
  const active = { provider: 'p1', model: 'native-model', reasoningEffort: 'medium' }
  const target = { provider: 'p2', model: 'native-model', reasoningEffort: 'high' }
  let selected = agy()
  let current = true
  let rpc, idle
  const calls = []
  const input = { state: core.observable({ phase: 'claimed' }) }
  const directory = { store: core.observable({ current: active, pending: null }), select(value) {
    calls.push(value)
    return new Promise(resolve => { rpc = resolve })
  } }
  const run = (route, waitEditable = async () => {}) => core.chooseNativeRoute({ directory, input,
    target: route, isCurrent: () => current, waitEditable, setRoute(value) { selected = value; return true } })
  assert.equal((await run({ ...active, reasoningEffort: 'low' })).kind, 'success')
  assert.equal(selected, null)
  assert.deepEqual(calls, [])
  selected = agy()
  const foundRefusal = run(target)
  rpc({ ok: false, error: { code: 'session/writer-held' } })
  assert.equal((await foundRefusal).kind, 'error')
  assert.equal(selected.model, 'gemini-pro')
  const stale = run(target)
  current = false
  rpc({ ok: true })
  assert.equal((await stale).kind, 'stale')
  assert.equal(selected.model, 'gemini-pro')
  current = true
  const waiting = Promise.withResolvers()
  const waitsForEditor = run(target, () => new Promise(resolve => { idle = resolve; waiting.resolve() }))
  rpc({ ok: true })
  await waiting.promise
  assert.equal(selected.model, 'gemini-pro')
  idle()
  assert.equal((await waitsForEditor).kind, 'success')
  assert.equal(selected, null)
  assert.deepEqual(calls, [target, target, target])
})

test('ACP catalog coalesces requests, aborts stale generation and preserves last good independent data', async () => {
  const requests = []
  const catalog = core.createCatalog(signal => new Promise((resolve, reject) => requests.push({ resolve, reject, signal })))
  const stale = catalog.load()
  assert.equal(catalog.load(true), stale)
  await tick()
  assert.equal(requests.length, 1)
  catalog.reset()
  await stale
  assert.equal(requests[0].signal.aborted, true)
  requests[0].resolve({ groups: [{ id: 'old', models: [{ id: 'retired' }] }], failures: [] })
  const fresh = catalog.load()
  await tick()
  requests[1].resolve({ groups: [{ id: 'agy', models: [{ id: 'gemini-pro', reasoning: {
    defaultEffort: 'malformed id', efforts: [{ id: 'high', name: 'High' }, { id: 'high' }, { id: 'invalid id' }],
  } }] }], failures: [{ name: 'Optional ACP family', message: 'offline' }] })
  await fresh
  const good = catalog.store.getSnapshot()
  assert.equal(good.groups[0].models[0].id, 'gemini-pro')
  assert.equal(good.groups[0].models[0].reasoning.defaultEffort, undefined)
  assert.equal(good.groups[0].models[0].reasoning.efforts.length, 1)
  assert.equal(good.failures[0].message, 'offline')
  const failed = catalog.load(true)
  await tick()
  requests[2].reject(new Error('missing'))
  await failed
  assert.equal(catalog.store.getSnapshot().error, 'missing')
  assert.equal(catalog.store.getSnapshot().groups, good.groups)
  catalog.dispose()
})

test('native CommandClaim transport forwards exact IDs and attachments; refuses rather than dropping draft', async () => {
  const records = []
  const attachments = [{ type: 'file', receiptId: 'receipt' }]
  const endpoint = remote(async (...args) => { records.push(args); return { ok: true, value: { result: { kind: 'success' } } } })
  const a = await core.sendClaim(endpoint, 'A', agy(), ' 第一行\n 第二行', attachments, k => k)
  const b = await core.sendClaim(endpoint, 'B', { kind: 'agy', model: 'claude-opus' }, '', attachments, k => k)
  assert.equal(a.kind, 'success'); assert.equal(b.kind, 'success')
  assert.deepEqual(records, [['A', '/agy-chat gemini-pro high\n 第一行\n 第二行', attachments], ['B', '/agy-chat claude-opus -\n', attachments]])
  assert.equal((await core.sendClaim(endpoint, 'A', null, 'do not send', [], k => k)).kind, 'error')
  assert.equal((await core.sendClaim(endpoint, 'A', agy(), ' ', [], k => k)).kind, 'error')
  assert.equal(records.length, 2)
  const rejected = await core.sendClaim(remote(async () => ({ ok: true, value: { result: { kind: 'error', text: 'login needed' } } })), 'A', agy(), 'message', [], k => k)
  assert.deepEqual(json(rejected), { kind: 'error', text: 'login needed' })
  assert.throws(() => core.commandLine(agy('bad \nid'), 'message'), /Invalid/)
})

function createFakeInput(text, attachmentIds = []) {
  const semanticChips = [{ id: 'reference' }, { id: 'quote' }]
  const state = core.observable({ draft: text, phase: 'plain', attachmentIds, draftRev: 1, semanticChips })
  const stateSet = (diff) => state.set({ ...state.getSnapshot(), ...diff, draftRev: state.getSnapshot().draftRev + 1 })
  let saved = 0
  const requests = []
  const input = { state, actions: { persistDraft: () => { saved++ } } }
  const scope = { bail(_scope, type, data) {
    requests.push([type, data])
    const s = state.getSnapshot()
    if (type === 'slash/input-begin-command') {
      assert.equal(data.span.draftRev, s.draftRev)
      stateSet({ phase: 'claimed', claim: data.claim, draft: data.claim.token + s.draft.slice(data.span.end) })
    } else if (type === 'slash/input-consume-token') {
      assert.equal(data.guard.span.draftRev, s.draftRev)
      const width = (s.claim ? core.ROUTE_TOKEN.length - 2 : 0) + data.guard.span.end
      stateSet({ phase: 'plain', claim: undefined, draft: s.draft.slice(width) })
    } else assert.fail(type)
    return true
  } }
  return { input, scope, requests, stateSet, semanticChips, saves: () => saved }
}

test('mounted route strips a duplicate explicit prefix and refuses wrong-session or native slash input', async () => {
  const env = mockContext()
  const A = { ctx: {}, session: { getSnapshot: () => ({ removed: false }) } }
  const B = { ctx: {}, session: { getSnapshot: () => ({ removed: false }) } }
  env.ctx.sessions.binding = id => ({ A, B })[id]
  env.storage.setItem('dsh-agy-model-menu:route:v1:A', JSON.stringify(agy()))
  const calls = []
  env.ctx.remote = remote(async (...args) => { calls.push(args); return { ok: true, value: { result: { kind: 'success' } } } })
  const source = env.sources[0]
  const claim = await source.matchClaim({ sessionId: 'A' }, '/agy-send')
  assert.equal(await source.matchClaim({ sessionId: 'B' }, '/agy-send'), undefined)
  assert.equal((await claim.submit('test', B.ctx, [])).kind, 'error')
  assert.equal((await claim.submit('/model', A.ctx, [])).kind, 'error')
  await assert.rejects(source.matchEnter({ sessionId: 'A' }, '/not-a-command'), /route\.slash/u)
  assert.equal((await claim.submit('/agy-send test', A.ctx, [])).kind, 'success')
  assert.equal((await claim.submit('', A.ctx, [{ type: 'file', receiptId: 'r' }])).kind, 'success')
  const native = await source.matchEnter({ sessionId: 'B' }, '/agy-send hello')
  assert.equal((await native.claim.submit('hello', B.ctx, [])).kind, 'error')
  assert.deepEqual(calls, [['A', '/agy-chat gemini-pro high\ntest', []],
    ['A', '/agy-chat gemini-pro high\n', [{ type: 'file', receiptId: 'r' }]]])
  env.dispose()
})

test('scoped route claim inserts/removes only the leading span, preserving draft and attachments', async () => {
  const mock = createFakeInput('草稿\n引用', ['image'])
  const route = core.observable(null)
  const claim = { name: 'agy-send', token: core.ROUTE_TOKEN, attachments: true }
  const off = core.bindComposer(mock.scope, mock.input, route, claim, () => true)
  assert.equal(mock.requests.length, 0)
  route.set(agy())
  const selected = mock.input.state.getSnapshot()
  assert.equal(selected.draft, '/agy-send 草稿\n引用')
  assert.equal(selected.semanticChips, mock.semanticChips)
  assert.deepEqual(selected.attachmentIds, ['image'])
  route.set(null)
  const reverted = mock.input.state.getSnapshot()
  assert.equal(reverted.draft, '草稿\n引用')
  assert.equal(reverted.semanticChips, mock.semanticChips)
  assert.deepEqual(reverted.attachmentIds, ['image'])
  assert.deepEqual(json(mock.requests.map(([name, req]) => [name, (req.span ?? req.guard.span).end])), [
    ['slash/input-begin-command', 0], ['slash/input-consume-token', 2],
  ])
  assert.equal(mock.saves(), 2)
  mock.stateSet({ draft: '/model' })
  route.set(agy())
  assert.equal(mock.input.state.getSnapshot().draft, '/model')
  mock.stateSet({ phase: 'submitting' })
  await tick()
  assert.equal(mock.requests.length, 2)
  off()
})

test('implicit AGY claim leaves an empty editor plain and yields to native slash input', async () => {
  const mock = createFakeInput('')
  const route = core.observable(agy())
  const claim = { name: 'agy-send', token: core.ROUTE_TOKEN, attachments: true }
  const off = core.bindComposer(mock.scope, mock.input, route, claim, () => true)
  assert.equal(mock.input.state.getSnapshot().phase, 'plain')
  mock.stateSet({ attachmentIds: ['only-image'] })
  await tick()
  assert.equal(mock.input.state.getSnapshot().phase, 'claimed')
  assert.deepEqual(mock.input.state.getSnapshot().attachmentIds, ['only-image'])
  mock.stateSet({ attachmentIds: [] })
  await tick()
  assert.equal(mock.input.state.getSnapshot().draft, '')
  mock.stateSet({ draft: 'prompt' })
  await tick()
  assert.equal(mock.input.state.getSnapshot().draft, '/agy-send prompt')
  mock.stateSet({ draft: '/agy-send /model' })
  await tick()
  assert.equal(mock.input.state.getSnapshot().draft, '/model')
  assert.equal(mock.input.state.getSnapshot().phase, 'plain')
  mock.stateSet({ draft: '/agy-send  explicit' })
  await tick()
  assert.equal(mock.input.state.getSnapshot().draft, '/agy-send  explicit')
  off()
  assert.equal(mock.input.state.getSnapshot().draft, ' explicit')
  assert.equal(core.stripExplicitRoute('/agy-send  value'), ' value')
  assert.equal(core.stripExplicitRoute('/agy-send-more'), '/agy-send-more')
  assert.match(artifact, /\[data-composer-input\] \[data-composer-command=\\"agy-send\\"\]\{display:none\}/u)
})

test('replayed agy user echoes hide tokens; assistant does not compete with multi-agent claims', () => {
  const legacy = []
  const [user, assistant] = core.replayDefinitions({ entries: () => legacy })
  const event = { type: 'command/run', seq: 1, time: 2, data: { name: 'agy-chat', commandId: 'command-id', args: ' gemini-pro high\n你好\n朋友' } }
  assert.equal(user.match(event).id, 'command-id')
  const userState = user.start({}, { event })
  assert.equal(user.buildViewNode({ state: userState }).data.text, '你好\n朋友')
  assert.deepEqual(json(user.buildViewNode({ state: userState }).data.attachments), [])
  // Image-only prompt with attachments recorded on command/done replays cleanly
  const imgRun = { type: 'command/run', seq: 2, time: 3, data: { name: 'agy-chat', commandId: 'cmd-img', args: ' - -\n' } }
  const imgRef = { attachmentId: 'img-1', bytes: 10, mediaType: 'image/png' }
  const imgDone = { type: 'command/done', seq: 3, time: 4, data: { commandId: 'cmd-img', kind: 'success', text: JSON.stringify({ v: 1, attachments: [{ type: 'image', attachment: imgRef }] }) } }
  assert.deepEqual(json(user.match(imgDone)), { id: 'cmd-img', role: 'update', exclusive: false })
  const imgState = user.update({ state: user.start({}, { event: imgRun }) }, { event: imgDone })
  assert.deepEqual(json(user.buildViewNode({ state: imgState }).data), {
    text: '', attachments: [{ type: 'image', image: { attachment: imgRef } }], time: 3,
  })
  assert.equal(core.commandBody('agy-chat', ' gemini-pro - same-line variant'), 'same-line variant')
  assert.equal(core.commandBody('agy-chat', ' gemini-pro -\r\n   preserve'), '   preserve')
  assert.equal(core.commandBody('agent-agy', ' historical message'), 'historical message')
  assert.equal(core.commandBody('agy-chat', ' bad'), '')
  const marker = { type: 'command/done', seq: 4, time: 5, data: { commandId: 'ma-direct-msg-agy--uuid', kind: 'success', text: 'Antigravity reply' } }
  assert.ok(assistant.match(marker))
  assert.equal(assistant.buildViewNode({ state: marker }).data.finalNode.blocks[0].text, 'Antigravity reply')
  assert.equal(assistant.match({ ...marker, data: { ...marker.data, commandId: 'ma-direct-msg-codex--uuid' } }), null)
  legacy.push({ kind: 'multi-agent-direct-assistant' }, { kind: 'multi-agent-direct-input' })
  assert.equal(assistant.match(marker), null)
  assert.equal(user.match({ ...event, data: { ...event.data, name: 'agent-agy', args: ' old' } }), null)
  assert.ok(user.match(event))
})

test('versioned activity and reply logs replay exclusively with thought, tools, and status', () => {
  const [user, _legacy, activity, reply] = core.replayDefinitions({ entries: () => [{ kind: 'multi-agent-direct-assistant' }] })
  const actRun = { type: 'command/run', seq: 10, time: 100, data: { commandId: 'agy-activity-v1-1', name: 'agy-chat', source: { kind: 'user' } } }
  const actDone = { type: 'command/done', seq: 11, time: 101, data: { commandId: 'agy-activity-v1-1', kind: 'success',
    text: JSON.stringify({ v: 1, status: 'completed', tools: [{ id: 't1', title: 'Read file', kind: 'read', status: 'completed', summary: 'ok' }] }) } }
  assert.equal(user.match(actRun), null)
  assert.deepEqual(json(activity.match(actRun)), { id: 'agy-activity-v1-1', role: 'start', exclusive: true })
  assert.deepEqual(json(activity.match(actDone)), { id: 'agy-activity-v1-1', role: 'update', exclusive: true })
  const actState = activity.update({ state: activity.start({}, { event: actRun }) }, { event: actDone })
  const actNode = activity.buildViewNode({ key: 'k1', id: 'agy-activity-v1-1', state: actState, matches: [{ event: actRun }, { event: actDone }] })
  assert.equal(actNode.kind, 'agy-model-menu-activity')
  assert.equal(actNode.data.tools[0].title, 'Read file')
  assert.equal(actNode.data.status, 'completed')

  const repRun = { type: 'command/run', seq: 12, time: 102, data: { commandId: 'agy-reply-v1-1', name: 'agy-chat', source: { kind: 'user' } } }
  const repDone = { type: 'command/done', seq: 13, time: 103, data: { commandId: 'agy-reply-v1-1', kind: 'success',
    text: JSON.stringify({ v: 1, thought: 'Let me check', text: 'Final answer' }) } }
  assert.equal(user.match(repRun), null)
  assert.deepEqual(json(reply.match(repRun)), { id: 'agy-reply-v1-1', role: 'start', exclusive: true })
  assert.deepEqual(json(reply.match(repDone)), { id: 'agy-reply-v1-1', role: 'update', exclusive: true })
  const repState = reply.update({ state: reply.start({}, { event: repRun }) }, { event: repDone })
  const repNode = reply.buildViewNode({ key: 'k2', id: 'agy-reply-v1-1', state: repState, matches: [{ event: repRun }, { event: repDone }] })
  assert.equal(repNode.kind, 'assistant-step')
  assert.equal(repNode.data.status, 'settled')
  assert.deepEqual(json(repNode.data.blocks), [{ kind: 'reasoning', text: 'Let me check' }, { kind: 'text', text: 'Final answer' }])
})

test('reply chrome replays before and after the original native assistant body', () => {
  const env = mockContext()
  const [user, , activity, reply, footer] = env.definitions
  const item = (definition, commandId, seq, data) => {
    const run = { type: 'command/run', seq, time: 100, data: { commandId, name: 'agy-chat' } }
    const done = { type: 'command/done', seq: seq + 1, time: 103, data: { commandId, kind: 'success', text: JSON.stringify(data) } }
    assert.equal(user.match(run), null)
    assert.ok(definition.match(run).exclusive && definition.match(done).exclusive)
    return definition.buildViewNode({ key: `${definition.kind.length}:${definition.kind}${commandId}`, id: commandId,
      state: definition.update({ state: definition.start({}, { event: run }) }, { event: done }) })
  }
  const head = item(activity, 'agy-activity-v1-x', 10, { v: 1, elapsedMs: 383000, thought: 'Thought' })
  const body = item(reply, 'agy-reply-v1-x', 12, { v: 1, text: 'Final **answer**', metrics: { usage: { totalTokens: 523000 } } })
  const tail = item(footer, 'agy-footer-v1-x', 14, '')
  assert.equal(head.data.elapsedMs, 383000)
  assert.equal(head.data.thought, 'Thought')
  assert.equal(body.kind, 'assistant-step')
  assert.deepEqual(json(body.data.agyReply), { text: 'Final **answer**', totalTokens: 523000 })
  assert.ok(head.anchorSeq < body.anchorSeq && body.anchorSeq < tail.anchorSeq)
  const view = env.slots.get('conversation.chat.node:agy-model-menu-footer').component
  const result = view({ node: tail, useChat: selector => selector({ nodes: new Map([[body.key, body]]) }) })
  assert.equal(result[1].reply, body.data)
  assert.equal(view({ node: tail, useChat: selector => selector({ nodes: new Map() }) }), null)
  env.dispose()
})

test('quota store resolves 5h remaining percentage per model with live override', async () => {
  const catalog = core.normalizeCatalog({
    groups: [{ id: 'agy', name: 'Google Antigravity', models: [
      { id: 'gemini-4-neon', name: 'Gemini 4 Neon', quota: { remainingPct: 90, weeklyPct: 98 } },
      { id: 'claude-opus-5-5', name: 'Claude Opus 5.5' },
    ] }],
    failures: [],
  })
  assert.equal(core.resolveQuotaFromState({ groups: null }, catalog.groups[0].models[0]).remainingPct, 90)
  const quota = core.createQuota(async () => ({
    updatedAt: 1000,
    groups: [
      { name: 'Gemini Models', family: 'gemini', models: ['Gemini 4 Neon'], remainingPct: 84, weeklyPct: 96 },
      { name: 'Claude and GPT models', family: 'third-party', models: ['Claude Opus 5.5'], remainingPct: 100 },
    ],
  }))
  await quota.load(true)
  assert.equal(core.resolveQuotaFromState(quota.store.getSnapshot(), catalog.groups[0].models[0]).remainingPct, 84)
  assert.equal(core.resolveQuotaFromState(quota.store.getSnapshot(), catalog.groups[0].models[1]).remainingPct, 100)
  quota.dispose()

  // A forced refresh arriving during an in-flight non-forced fetch triggers a fresh follow-up fetch
  let calls = 0
  let releaseFirst
  const chained = core.createQuota(async (force) => {
    calls++
    if (calls === 1) {
      assert.equal(force, false)
      await new Promise(resolve => { releaseFirst = resolve })
      return { updatedAt: 1000, groups: [{ name: 'Gemini Models', family: 'gemini', models: ['Gemini 4 Neon'], remainingPct: 84 }] }
    }
    assert.equal(force, true)
    return { updatedAt: 2000, groups: [{ name: 'Gemini Models', family: 'gemini', models: ['Gemini 4 Neon'], remainingPct: 80 }] }
  })
  const first = chained.load(false)
  chained.load(true)
  await Promise.resolve()
  releaseFirst()
  await first
  for (let i = 0; i < 20 && chained.store.getSnapshot().updatedAt !== 2000; i++) {
    await new Promise(resolve => setTimeout(resolve, 5))
  }
  assert.equal(calls, 2)
  assert.equal(core.resolveQuotaFromState(chained.store.getSnapshot(), catalog.groups[0].models[0]).remainingPct, 80)
  chained.dispose()
})

test('activeSessions store tracks running sessions via immediate marks, host sync, and completion notices', async () => {
  const seenNotices = []
  let pollResponse = { active: ['s-bg'], cursor: 3, notices: [] }
  const active = core.createActiveSessions(async (since) => {
    if (since === 'init') return pollResponse
    return pollResponse
  }, list => seenNotices.push(...list))
  assert.equal(active.store.getSnapshot().size, 0)
  active.mark('s-local', true)
  assert.equal(active.store.getSnapshot().has('s-local'), true)
  const release = active.retain()
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.deepEqual([...active.store.getSnapshot()], ['s-bg'])
  assert.equal(seenNotices.length, 0)
  active.mark('s-bg', false)
  assert.equal(active.store.getSnapshot().size, 0)
  pollResponse = { active: ['s-a', 's-b'], cursor: 4, notices: [{ seq: 4, sessionId: 's-bg', status: 'completed', body: 'Done' }] }
  await active.sync()
  assert.deepEqual([...active.store.getSnapshot()], ['s-a', 's-b'])
  assert.deepEqual(json(seenNotices), [{ seq: 4, sessionId: 's-bg', status: 'completed', body: 'Done' }])
  release()
  active.dispose()
  assert.equal(active.store.getSnapshot().size, 0)

  const t = key => ({ 'notify.completed': '对话完成', 'notify.error': '生成失败', 'notify.truncated': '输出被截断', 'notify.truncatedBody': '已达到输出 token 上限', 'notify.refused': '请求被拒绝' })[key]
  assert.deepEqual(json(core.formatSessionNotice({ status: 'completed', title: 'Fix Bug', body: 'All tests pass' }, '', t)), { title: 'Fix Bug', body: 'All tests pass' })
  assert.deepEqual(json(core.formatSessionNotice({ status: 'completed', body: 'OK' }, 'Fallback Title', t)), { title: 'Fallback Title', body: 'OK' })
  assert.deepEqual(json(core.formatSessionNotice({ status: 'error', title: 'Fix Bug', body: '503' }, '', t)), { title: 'Fix Bug · 生成失败', body: '503' })
  assert.deepEqual(json(core.formatSessionNotice({ status: 'max-tokens', title: 'Fix Bug' }, '', t)), { title: 'Fix Bug · 输出被截断', body: '已达到输出 token 上限' })
  assert.equal(core.formatSessionNotice({ status: 'aborted', title: 'Fix Bug' }, '', t), null)
})

test('normalizeFileLinks converts local file:// links to DSH native paths while preserving code blocks and remote URLs', () => {
  const input = [
    'See [ui.js](file:///home/user/workspace/dsh-agy-model-menu/client/ui.js#L10-L20) and [win](file:///C:/repo/a.ts#L5-9).',
    'Spaces: [doc](file:///home/user/my dir/file(1).md#L3) and <angled>: [a](<file:///home/user/my dir/b.js>).',
    'Code span `[x](file:///ignored/span.js)` stays untouched, and [web](https://example.com) stays untouched.',
    'Remote host [unc](file://other-host/share/a.txt) stays untouched.',
    '```md',
    '[fenced](file:///ignored/fence.js)',
    '```',
    '[ref]: file:///home/user/docs/ref.js#L42',
  ].join('\n')
  const output = core.normalizeFileLinks(input)
  assert.equal(output, [
    'See [ui.js](/home/user/workspace/dsh-agy-model-menu/client/ui.js#L10-L20) and [win](C:/repo/a.ts#L5-L9).',
    'Spaces: [doc](file:///home/user/my dir/file(1).md#L3) and <angled>: [a](</home/user/my dir/b.js>).',
    'Code span `[x](file:///ignored/span.js)` stays untouched, and [web](https://example.com) stays untouched.',
    'Remote host [unc](file://other-host/share/a.txt) stays untouched.',
    '```md',
    '[fenced](file:///ignored/fence.js)',
    '```',
    '[ref]: /home/user/docs/ref.js#L42',
  ].join('\n'))
  assert.equal(core.normalizeFileLinks('[ok](file:///home/user/foo(1).js#L12)'), '[ok](</home/user/foo(1).js#L12>)')
  assert.deepEqual(json(core.parseLocation('/home/user/docs/a.js:42')), { path: '/home/user/docs/a.js', line: 42 })
  assert.deepEqual(json(core.parseLocation('/home/user/docs/a.js')), { path: '/home/user/docs/a.js' })
})

test('settings store normalizes bounds, loads defaults, and saves updates', async () => {
  const normalized = json(core.normalizeSettings({ maxRetries: 99, chatTimeoutMin: 90, notifyWhenFocused: true }))
  assert.equal(normalized.maxRetries, core.DEFAULT_SETTINGS.maxRetries)
  assert.equal(normalized.chatTimeoutMin, 90)
  assert.equal(normalized.notifyWhenFocused, true)

  let persisted = { ...core.DEFAULT_SETTINGS, maxRetries: 3 }
  const settings = core.createSettingsStore(async () => persisted, async (next) => { persisted = { ...persisted, ...next }; return persisted })
  await settings.load()
  assert.equal(settings.store.getSnapshot().maxRetries, 3)
  await settings.save({ ...settings.store.getSnapshot(), quotaPollActiveSec: 12 })
  assert.equal(settings.store.getSnapshot().quotaPollActiveSec, 12)
  settings.dispose()
})
