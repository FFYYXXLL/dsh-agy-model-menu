// Browser-safe Client logic. The build wraps this and ui.js in one lazy factory.
const NS = 'dsh-agy-model-menu'
const PRIORITY = -6 // Native 0; multi-agent 0.14.0 -5; LiveShare viewer -10.
const COMMAND = 'agy-chat'
const LEGACY = 'agent-agy'
const MIRROR = 'ma-direct-msg-agy-'
const ACTIVITY_PREFIX = 'agy-activity-v1-'
const REPLY_PREFIX = 'agy-reply-v1-'
const FOOTER_PREFIX = 'agy-footer-v1-'
const ROUTE = '/agy-send'
const ROUTE_TOKEN = `${ROUTE} `
const SLOT_MODEL = 'conversation.input.model'
const SLOT_RIGHT = 'conversation.input.right'
const SLOT_ACTIVITY = 'conversation.input.activity'
const SLOT_COMMAND = 'conversation.chat.commandview'
const SLOT_NODE = 'conversation.chat.node'
const SLOT_DOCK = 'conversation.composer.dock'
const SLOT_SIDEBAR_LEADING = 'sidebar.session.row.leading'
const SLOT_SETTINGS_SECTION = 'settings.section'
const SLOT_SETTINGS_ICON = 'settings.section.icon'
const SLOT_BUNDLE_CONFIG = 'plugins.bundle.config'
const STATS_KEY = 'agyModelMenuStats'
const QUOTA_SLOT_ID = 'agy-model-menu-quota'
const SIDEBAR_RUNNING_ID = 'agy-model-menu-running'
const SETTINGS_SECTION_ID = 'agy-model-menu'
const HIDE_ATTR = 'data-agy-quota-active'
const INPUT_NODE = 'agy-model-menu-input'
const ASSISTANT_NODE = 'agy-model-menu-assistant'
const ACTIVITY_NODE = 'agy-model-menu-activity'
const REPLY_NODE = 'agy-model-menu-reply'
const FOOTER_NODE = 'agy-model-menu-footer'
const STORAGE = `${NS}:route:v1:`
const CATALOG = '/agy-model-menu/catalog'
const LIVE = '/agy-model-menu/live'
const CANCEL = '/agy-model-menu/cancel'
const QUOTA = '/agy-model-menu/quota'
const SETTINGS = '/agy-model-menu/settings'
const DEFAULT_SETTINGS = Object.freeze({
  chatTimeoutMin: 60,
  idleTimeoutMin: 5,
  questionTimeoutMin: 15,
  maxRetries: 5,
  retryBaseDelaySec: 1,
  quotaPollActiveSec: 15,
  quotaPollIdleSec: 30,
  quotaCacheTtlSec: 5,
  notifyEnabled: true,
  notifyWhenFocused: false,
})
const SETTINGS_BOUNDS = Object.freeze({
  chatTimeoutMin: [5, 240],
  idleTimeoutMin: [0, 60],
  questionTimeoutMin: [1, 60],
  maxRetries: [0, 10],
  retryBaseDelaySec: [0, 30],
  quotaPollActiveSec: [5, 300],
  quotaPollIdleSec: [0, 600],
  quotaCacheTtlSec: [1, 60],
})
const isId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(value)
const isSyntheticId = id => typeof id === 'string' && (id.startsWith(MIRROR) || id.startsWith(ACTIVITY_PREFIX) || id.startsWith(REPLY_PREFIX) || id.startsWith(FOOTER_PREFIX))
const messageOf = error => String(error?.message ?? error ?? '')
const keyOf = (...parts) => JSON.stringify(parts)
const sameNative = (a, b) => a != null && b != null && a.provider === b.provider && a.model === b.model
const editable = input => input && (input.phase === 'plain' || input.phase === 'claimed')
const tokenAtStart = (text, token) => text === token || (text.startsWith(token) && /^\s/u.test(text.slice(token.length)))

function observable(initial) {
  let state = initial
  const listeners = new Set()
  return {
    getSnapshot: () => state,
    set(next) {
      if (Object.is(next, state)) return
      state = next
      for (const fn of [...listeners]) {
        try { fn() } catch (error) { console.error(`[${NS}]`, error) }
      }
    },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    clear() { listeners.clear() },
  }
}

function createRoutes(storage) {
  const stores = new Map()
  const valid = value => value?.kind === 'agy' && isId(value.model)
    && (value.effort === undefined || isId(value.effort))
  const forSession = (id) => {
    if (!stores.has(id)) {
      let saved
      try { saved = JSON.parse(storage()?.getItem(STORAGE + id) ?? 'null') } catch {}
      stores.set(id, observable(valid(saved) ? {
        kind: 'agy', model: saved.model, effort: saved.effort,
        modelLabel: label(saved.modelLabel, undefined), effortLabel: label(saved.effortLabel, undefined),
      } : null))
    }
    return stores.get(id)
  }
  return {
    forSession,
    set(id, value) {
      if (!id || (value !== null && !valid(value))) return false
      try {
        if (value === null) storage()?.removeItem(STORAGE + id)
        else storage()?.setItem(STORAGE + id, JSON.stringify(value))
      } catch {}
      forSession(id).set(value)
      return true
    },
    dispose() { for (const store of stores.values()) store.clear(); stores.clear() },
  }
}

function normalizeQuotaEntry(value) {
  if (!value || typeof value !== 'object') return undefined
  const pct = value.remainingPct
  if (typeof pct !== 'number' || !Number.isFinite(pct) || pct < 0 || pct > 100) return undefined
  const weekly = typeof value.weeklyPct === 'number' && Number.isFinite(value.weeklyPct) && value.weeklyPct >= 0 && value.weeklyPct <= 100
    ? Math.round(value.weeklyPct) : undefined
  const resetTime = typeof value.resetTime === 'string' && value.resetTime.trim() ? value.resetTime : undefined
  const weeklyResetTime = typeof value.weeklyResetTime === 'string' && value.weeklyResetTime.trim() ? value.weeklyResetTime : undefined
  return {
    remainingPct: Math.round(pct),
    ...(resetTime ? { resetTime } : {}),
    ...(weekly !== undefined ? { weeklyPct: weekly } : {}),
    ...(weeklyResetTime ? { weeklyResetTime } : {}),
  }
}

function normalizeCatalog(value) {
  if (!Array.isArray(value?.groups) || !Array.isArray(value?.failures)) throw new Error('Protocol')
  const ids = new Set()
  const groups = []
  for (const group of value.groups) {
    if (!isId(group?.id) || !Array.isArray(group.models)) continue
    const models = []
    for (const model of group.models) {
      if (!isId(model?.id) || ids.has(model.id)) continue // ACP command addresses model, not group.
      ids.add(model.id)
      const levels = new Set()
      const efforts = (Array.isArray(model.reasoning?.efforts) ? model.reasoning.efforts : [])
        .filter(level => isId(level?.id) && !levels.has(level.id) && levels.add(level.id))
        .map(level => ({ id: level.id, name: label(level.name, level.id), description: label(level.description, undefined) }))
      const defaultEffort = model.reasoning?.defaultEffort
      const quota = normalizeQuotaEntry(model.quota)
      models.push({
        id: model.id, name: label(model.name, model.id), description: label(model.description, undefined),
        ...(quota ? { quota } : {}),
        ...(efforts.length ? { reasoning: { efforts, defaultEffort: levels.has(defaultEffort) ? defaultEffort : undefined } } : {}),
      })
    }
    if (models.length) groups.push({ id: group.id, name: label(group.name, 'Antigravity'), models })
  }
  return { groups, failures: value.failures.map(f => ({ name: label(f?.name, 'Antigravity'), message: label(f?.message, undefined) })) }
}

function resolveQuotaFromState(quotaState, model) {
  if (Array.isArray(quotaState?.groups) && model) {
    const modelName = String(model.name ?? '').trim().toLowerCase()
    const modelId = String(model.id ?? '').trim().toLowerCase()
    for (const group of quotaState.groups) {
      if (Array.isArray(group?.models) && group.models.some(name => String(name).trim().toLowerCase() === modelName)) {
        const entry = normalizeQuotaEntry(group)
        if (entry) return entry
      }
    }
    const probe = `${modelId} ${modelName}`
    const family = /\b(claude|gpt)\b/.test(probe) ? 'third-party'
      : /\b(gemini|orchestrator)\b/.test(probe) ? 'gemini' : undefined
    if (family) {
      const matched = quotaState.groups.find(group => group?.family === family)
      const entry = normalizeQuotaEntry(matched)
      if (entry) return entry
    }
  }
  return normalizeQuotaEntry(model?.quota)
}

function normalizeSettings(value) {
  const src = value && typeof value === 'object' ? value : {}
  const out = { ...DEFAULT_SETTINGS }
  for (const [key, [min, max]] of Object.entries(SETTINGS_BOUNDS)) {
    const num = Number(src[key])
    if (Number.isInteger(num) && num >= min && num <= max) out[key] = num
  }
  if (typeof src.notifyEnabled === 'boolean') out.notifyEnabled = src.notifyEnabled
  if (typeof src.notifyWhenFocused === 'boolean') out.notifyWhenFocused = src.notifyWhenFocused
  return out
}

async function fetchSettings(signal) {
  const response = await fetch(SETTINGS, { credentials: 'same-origin', cache: 'no-store', signal })
  if (!response.ok) return null
  const payload = await response.json().catch(() => null)
  return payload?.ok && payload.value ? normalizeSettings(payload.value) : null
}

async function putSettings(next, signal) {
  const response = await fetch(SETTINGS, {
    method: 'PUT',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(next),
    signal,
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok || !payload?.ok) {
    throw new Error(payload?.error?.message || `HTTP ${response.status}`)
  }
  return normalizeSettings(payload.value)
}

function createSettingsStore(fetchFn, saveFn) {
  const store = observable({ ...DEFAULT_SETTINGS })
  let loaded = false
  let request = null
  let disposed = false
  const load = (force = false) => {
    if (disposed) return Promise.resolve(store.getSnapshot())
    if (loaded && !force) return Promise.resolve(store.getSnapshot())
    if (request) return request.promise
    const current = { controller: new AbortController() }
    request = current
    current.promise = Promise.resolve().then(async () => {
      try {
        const value = await fetchFn(current.controller.signal)
        if (!disposed && request === current && value) {
          loaded = true
          store.set(value)
        }
      } catch {}
      finally { if (request === current) request = null }
      return store.getSnapshot()
    })
    return current.promise
  }
  const save = async (next) => {
    if (disposed) return store.getSnapshot()
    const saved = await saveFn(next)
    if (!disposed && saved) {
      loaded = true
      store.set(saved)
    }
    return store.getSnapshot()
  }
  const reset = () => {
    request?.controller.abort()
    request = null
    loaded = false
  }
  return {
    store, load, save, reset,
    dispose() { disposed = true; reset(); store.clear() },
  }
}

function createQuota(fetchFn) {
  const initial = { updatedAt: 0, groups: null }
  const store = observable(initial)
  let request
  let pendingForce = false
  let disposed = false
  const reset = () => {
    const previous = request
    request = undefined
    pendingForce = false
    previous?.controller.abort()
    store.set(initial)
  }
  const load = (force = false) => {
    if (disposed) return Promise.resolve()
    if (request) {
      if (force && !request.forced) pendingForce = true
      return request.promise
    }
    const current = { controller: new AbortController(), forced: Boolean(force) }
    request = current
    current.promise = Promise.resolve().then(async () => {
      try {
        const value = await fetchFn(force, current.controller.signal)
        if (request === current && value && Array.isArray(value.groups)) {
          store.set({ updatedAt: value.updatedAt || Date.now(), groups: value.groups })
        }
      } catch {}
      finally {
        if (request === current) {
          request = undefined
          if (pendingForce && !disposed) {
            pendingForce = false
            void load(true)
          }
        }
      }
    })
    return current.promise
  }
  return {
    store, reset, load,
    dispose() { disposed = true; reset(); store.clear() },
  }
}

function label(value, fallback) { return typeof value === 'string' && value.trim() ? value : fallback }

function createCatalog(fetchCatalog) {
  const initial = { status: 'idle', groups: [], failures: [], error: null }
  const store = observable(initial)
  let request
  let disposed = false
  const reset = () => {
    const previous = request
    request = undefined
    previous?.controller.abort()
    store.set(initial)
  }
  return {
    store, reset,
    load(force = false) {
      if (disposed) return Promise.resolve()
      if (request) return request.promise
      if (!force && ['ready', 'error'].includes(store.getSnapshot().status)) return Promise.resolve()
      const current = { controller: new AbortController() }
      request = current
      current.promise = Promise.resolve().then(async () => {
        let timeout, onAbort
        const { signal } = current.controller
        try {
          if (signal.aborted) return
          const response = await Promise.race([
            new Promise((_, reject) => {
              onAbort = () => reject(new Error('aborted'))
              signal.addEventListener('abort', onAbort, { once: true })
              timeout = setTimeout(() => { reject(new Error('timeout')); current.controller.abort() }, 25_000)
            }),
            fetchCatalog(signal),
          ])
          if (request === current) store.set({ status: 'ready', ...normalizeCatalog(response), error: null })
        } catch (error) {
          if (request === current) store.set({ ...store.getSnapshot(), status: 'error', error: messageOf(error) || 'unavailable' })
        } finally {
          clearTimeout(timeout)
          if (onAbort) signal.removeEventListener('abort', onAbort)
          if (request === current) request = undefined
        }
      })
      store.set({ ...store.getSnapshot(), status: 'loading', error: null })
      return current.promise
    },
    dispose() { disposed = true; reset(); store.clear() },
  }
}

async function fetchCatalog(signal) {
  const response = await fetch(CATALOG, { credentials: 'same-origin', cache: 'no-store', signal })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const payload = await response.json().catch(() => null)
  if (!payload?.ok) throw new Error(label(payload?.error?.reason, label(payload?.error?.code, 'Protocol')))
  return payload.value
}

async function fetchLive(sessionId, signal) {
  if (!sessionId) return null
  const response = await fetch(`${LIVE}?sessionId=${encodeURIComponent(sessionId)}`, { credentials: 'same-origin', cache: 'no-store', signal })
  if (!response.ok) return null
  const payload = await response.json().catch(() => null)
  return payload?.ok ? (payload.value ?? null) : null
}

async function fetchActiveSessions(since, signal) {
  const query = since === undefined ? 'all=1' : `all=1&since=${encodeURIComponent(String(since))}`
  const response = await fetch(`${LIVE}?${query}`, { credentials: 'same-origin', cache: 'no-store', signal })
  if (!response.ok) return null
  const payload = await response.json().catch(() => null)
  if (!payload?.ok || !Array.isArray(payload.value)) return null
  return {
    active: payload.value.filter(id => typeof id === 'string' && id),
    cursor: Number.isSafeInteger(payload.cursor) && payload.cursor >= 0 ? payload.cursor : undefined,
    notices: Array.isArray(payload.notices) ? payload.notices : [],
  }
}

function truncateNotice(text, limit) {
  if (typeof text !== 'string') return ''
  const trimmed = text.trim()
  return trimmed.length > limit ? `${trimmed.slice(0, limit)}…` : trimmed
}

function formatSessionNotice(notice, fallbackTitle, t) {
  if (!notice || typeof notice !== 'object') return null
  const name = truncateNotice(notice.title || fallbackTitle || '', 30)
  const body = truncateNotice(notice.body || '', 80)
  if (notice.status === 'completed') {
    return { title: name || t('notify.completed'), body }
  }
  if (notice.status === 'error') {
    const label = t('notify.error')
    return { title: name ? `${name} · ${label}` : label, body }
  }
  if (notice.status === 'max-tokens') {
    const label = t('notify.truncated')
    return { title: name ? `${name} · ${label}` : label, body: body || t('notify.truncatedBody') }
  }
  if (notice.status === 'refusal') {
    const label = t('notify.refused')
    return { title: name ? `${name} · ${label}` : label, body }
  }
  return null
}

function sameSet(a, b) {
  if (a.size !== b.size) return false
  for (const item of a) if (!b.has(item)) return false
  return true
}

function createActiveSessions(fetchAllFn, onNotices) {
  const store = observable(new Set())
  let retained = 0
  let cursor = 'init'
  let timer = null
  let ctl = null
  let syncAgain = false
  let disposed = false
  let listenersBound = false
  const schedule = () => {
    clearTimeout(timer)
    timer = null
    if (disposed || retained <= 0) return
    const hasActive = store.getSnapshot().size > 0
    if (!hasActive && typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    const delay = hasActive ? 2000 : 5000
    timer = setTimeout(() => { void sync(hasActive) }, delay)
  }
  const sync = async (force = false) => {
    if (disposed || (!force && retained <= 0)) return
    const hasActive = store.getSnapshot().size > 0
    if (!force && !hasActive && typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    if (ctl) {
      if (force) syncAgain = true
      return
    }
    ctl = new AbortController()
    const current = ctl
    const requestedCursor = cursor
    try {
      const result = await fetchAllFn(requestedCursor, current.signal)
      if (!disposed && ctl === current && result) {
        const ids = Array.isArray(result) ? result : result.active
        if (Array.isArray(ids)) {
          const next = new Set(ids)
          if (!sameSet(store.getSnapshot(), next)) store.set(next)
        }
        if (!Array.isArray(result) && typeof result.cursor === 'number') {
          if (cursor === 'init' || result.cursor > cursor) cursor = result.cursor
        }
        if (!Array.isArray(result) && Array.isArray(result.notices) && result.notices.length > 0 && requestedCursor !== 'init') {
          onNotices?.(result.notices)
        }
      }
    } catch {}
    finally {
      if (ctl === current) ctl = null
      if (syncAgain && !disposed) {
        syncAgain = false
        void sync(true)
      } else {
        schedule()
      }
    }
  }
  const onVisible = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      if (store.getSnapshot().size === 0) {
        clearTimeout(timer)
        timer = null
      }
    } else {
      void sync()
    }
  }
  const onFocus = () => { void sync() }
  const bindListeners = () => {
    if (listenersBound || typeof document === 'undefined' || typeof window === 'undefined') return
    listenersBound = true
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onFocus)
  }
  const unbindListeners = () => {
    if (!listenersBound || typeof document === 'undefined' || typeof window === 'undefined') return
    listenersBound = false
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('focus', onFocus)
  }
  const mark = (id, active) => {
    if (disposed || !id) return
    const prev = store.getSnapshot()
    if (active ? prev.has(id) : !prev.has(id)) return
    const next = new Set(prev)
    if (active) next.add(id)
    else next.delete(id)
    store.set(next)
    schedule()
  }
  const retain = () => {
    if (disposed) return () => {}
    retained++
    if (retained === 1) {
      bindListeners()
      void sync()
    }
    let released = false
    return () => {
      if (released) return
      released = true
      retained = Math.max(0, retained - 1)
      if (retained === 0) {
        clearTimeout(timer)
        timer = null
        ctl?.abort()
        ctl = null
        unbindListeners()
      }
    }
  }
  const reset = () => {
    clearTimeout(timer)
    timer = null
    ctl?.abort()
    ctl = null
    syncAgain = false
    cursor = 'init'
    if (store.getSnapshot().size > 0) store.set(new Set())
    if (retained > 0 && !disposed) void sync()
  }
  return {
    store, mark, sync, retain, reset,
    dispose() {
      disposed = true
      retained = 0
      clearTimeout(timer)
      timer = null
      ctl?.abort()
      ctl = null
      syncAgain = false
      unbindListeners()
      store.set(new Set())
      store.clear()
    },
  }
}

async function fetchQuota(force, signal) {
  const url = force ? `${QUOTA}?force=1` : QUOTA
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', signal })
  if (!response.ok) return null
  const payload = await response.json().catch(() => null)
  return payload?.ok ? (payload.value ?? null) : null
}

async function postCancel(sessionId) {
  if (!sessionId) return false
  try {
    const response = await fetch(`${CANCEL}?sessionId=${encodeURIComponent(sessionId)}`, {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
    })
    return response.ok
  } catch { return false }
}

function createLiveStore(fetchFn, onSettled, onActivity) {
  const stores = new Map()
  const watchers = new Map()
  let disposed = false
  const forSession = (id) => {
    if (!stores.has(id)) stores.set(id, observable(null))
    return stores.get(id)
  }
  const stop = (id) => {
    const w = watchers.get(id)
    if (!w) return
    w.stopped = true
    clearTimeout(w.timer)
    w.ctl?.abort()
    watchers.delete(id)
  }
  const watch = (id, initialCommandId) => {
    if (disposed || !id) return
    const store = forSession(id)
    if (initialCommandId) {
      store.set({ commandId: initialCommandId, thought: '', thoughts: [], tools: [], droppedTools: 0, hasText: false })
      onActivity?.(id, true)
    }
    if (watchers.has(id)) return
    const state = { stopped: false, timer: null, ctl: null, sawActive: Boolean(initialCommandId) }
    watchers.set(id, state)
    const poll = async () => {
      if (disposed || state.stopped) return
      state.ctl = new AbortController()
      let snapshot = null
      try { snapshot = await fetchFn(id, state.ctl.signal) } catch {}
      if (disposed || state.stopped) return
      if (snapshot) {
        state.sawActive = true
        onActivity?.(id, true)
        const previous = store.getSnapshot()
        if (snapshot.commandId === previous?.commandId && Array.isArray(snapshot.tools) && Array.isArray(previous?.tools)) {
          snapshot.tools = reuseActivityRecords(previous.tools, snapshot.tools)
        }
        store.set(snapshot)
        state.timer = setTimeout(poll, 400)
      } else {
        const hadActive = state.sawActive
        stop(id)
        store.set(null)
        onActivity?.(id, false)
        if (hadActive) onSettled?.()
      }
    }
    void poll()
  }
  return {
    forSession, watch,
    probe: (id) => watch(id, null),
    reset() {
      for (const id of [...watchers.keys()]) stop(id)
      for (const store of stores.values()) store.set(null)
    },
    dispose() {
      disposed = true
      for (const id of [...watchers.keys()]) stop(id)
      for (const store of stores.values()) store.clear()
      stores.clear()
    },
  }
}

function fileUriToPath(uri) {
  const match = /^file:\/\/(?:localhost)?(\/[^\r\n]*)$/iu.exec(uri)
  if (!match) return null
  const raw = match[1]
  const hashIdx = raw.indexOf('#')
  const pathPart = hashIdx < 0 ? raw : raw.slice(0, hashIdx)
  if (!pathPart || pathPart.includes('?')) return null
  const normalizedPath = /^\/[A-Za-z]:\//u.test(pathPart) ? pathPart.slice(1) : pathPart
  if (hashIdx < 0) return normalizedPath
  let fragment = raw.slice(hashIdx + 1)
  const range = /^L(\d+)-(\d+)$/u.exec(fragment)
  if (range) fragment = `L${range[1]}-L${range[2]}`
  return `${normalizedPath}#${fragment}`
}

function rewriteInlineFileDestination(text, openParen) {
  let i = openParen + 1
  while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i++
  if (i >= text.length) return null
  if (text[i] === '<') {
    const closeAngle = text.indexOf('>', i + 1)
    if (closeAngle < 0) return null
    const inner = text.slice(i + 1, closeAngle)
    if (/[\r\n<]/u.test(inner)) return null
    const converted = fileUriToPath(inner)
    if (!converted) return null
    return { start: i, end: closeAngle + 1, replacement: `<${converted}>`, next: closeAngle + 1 }
  }
  let end = i
  let depth = 0
  while (end < text.length) {
    const ch = text[end]
    if (ch === '\\' && end + 1 < text.length) { end += 2; continue }
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') break
    if (ch === '(') depth++
    else if (ch === ')') {
      if (depth === 0) break
      depth--
    }
    end++
  }
  if (end <= i) return null
  let after = end
  while (after < text.length && (text[after] === ' ' || text[after] === '\t')) after++
  if (after >= text.length || ![')', '"', "'", '('].includes(text[after])) return null
  const raw = text.slice(i, end)
  const converted = fileUriToPath(raw)
  if (!converted) return null
  const needsAngles = /[\s()]/u.test(converted) && !/[<>]/u.test(converted)
  return { start: i, end, replacement: needsAngles ? `<${converted}>` : converted, next: end }
}

// DSH's MarkdownText opens plain filesystem paths (/abs/path#L10-L20, C:/path)
// via openFile, but rejects `file://` URLs. Rewrite local file:// link targets
// outside code blocks/spans so Antigravity's citations open natively in DSH.
function normalizeFileLinks(text) {
  if (typeof text !== 'string' || !/file:\/\//iu.test(text)) return text
  const lines = text.split('\n')
  let fence = null
  const out = []
  for (const line of lines) {
    const fenceMatch = /^[ ]{0,3}(`{3,}|~{3,})(.*)$/u.exec(line)
    if (!fence) {
      if (fenceMatch && !(fenceMatch[1][0] === '`' && fenceMatch[2].includes('`'))) {
        fence = { ch: fenceMatch[1][0], len: fenceMatch[1].length }
        out.push(line)
        continue
      }
    } else {
      const closeMatch = new RegExp(`^[ ]{0,3}${fence.ch}{${fence.len},}[ \\t\\r]*$`, 'u')
      if (closeMatch.test(line)) fence = null
      out.push(line)
      continue
    }
    // Reference link definition: [label]: file:///... or [label]: <file:///...>
    const refDef = /^([ ]{0,3}\[[^\]]+\]:[ \t]*)(<)?(file:\/\/[^\s>]+)(>)?(.*)$/iu.exec(line)
    if (refDef) {
      const converted = fileUriToPath(refDef[3])
      if (converted) {
        const wrap = Boolean(refDef[2] && refDef[4]) || (/[\s()]/u.test(converted) && !/[<>]/u.test(converted))
        out.push(`${refDef[1]}${wrap ? `<${converted}>` : converted}${refDef[5]}`)
        continue
      }
    }
    let result = ''
    let i = 0
    while (i < line.length) {
      if (line[i] === '`') {
        let ticks = 1
        while (i + ticks < line.length && line[i + ticks] === '`') ticks++
        const close = line.indexOf('`'.repeat(ticks), i + ticks)
        if (close >= 0) {
          result += line.slice(i, close + ticks)
          i = close + ticks
          continue
        }
        result += line.slice(i, i + ticks)
        i += ticks
        continue
      }
      if (line[i] === ']' && line[i + 1] === '(') {
        const rewritten = rewriteInlineFileDestination(line, i + 1)
        if (rewritten) {
          result += line.slice(i, rewritten.start) + rewritten.replacement
          i = rewritten.next
          continue
        }
      }
      result += line[i]
      i++
    }
    out.push(result)
  }
  return out.join('\n')
}

function parseLocation(location) {
  if (typeof location !== 'string' || !location.trim()) return null
  const match = /^(.*):(\d+)$/u.exec(location)
  if (match && match[1]) {
    const line = Number(match[2])
    if (Number.isSafeInteger(line) && line >= 1) return { path: match[1], line }
  }
  return { path: location }
}

function toolDetail(tool) {
  const summary = typeof tool.summary === 'string' && tool.summary.trim() ? tool.summary : ''
  const structured = {
    ...(Number.isSafeInteger(tool.exitCode) ? { exitCode: tool.exitCode } : {}),
    ...(Number.isFinite(tool.durationMs) && tool.durationMs >= 0 ? { elapsed: tool.durationMs } : {}),
  }
  if (tool.kind !== 'execute' || !summary) return { output: summary, ...structured }
  // Older activity logs only recorded the terminal envelope as text.
  const envelope = /^\s*Created At:\s+(\S+)\s+Completed At:\s+(\S+)\s+Command exited with code (-?\d{1,10})\.\s*(?:Command output:[ \t]*(?:\n)?([\s\S]*)|No output from the command\.)?$/u.exec(summary)
  if (!envelope || !envelope.slice(1, 3).every(value => /^\d{4}-\d\d-\d\dT/u.test(value) && Number.isFinite(Date.parse(value)))) {
    return { output: summary, ...structured }
  }
  const [, created, completed, code, output] = envelope
  const elapsed = Date.parse(completed) - Date.parse(created)
  return { output: output ?? '', exitCode: Number(code), ...(elapsed >= 0 ? { elapsed } : {}), ...structured }
}

function statsReadings(stats, liveContext) {
  const context = liveContext ?? stats?.context
  return {
    rounds: stats?.rounds || null,
    tokens: stats?.rounds > 0 ? stats.totalTokens : null,
    cache: stats?.cacheInput > 0 ? Math.round(stats.cacheRead / stats.cacheInput * 100) : null,
    // Floor context usage so the displayed percentage agrees with 75%/90% warnings.
    context: context?.size > 0 ? { ...context, percent: Math.min(100, Math.floor(context.used / context.size * 100)) } : null,
  }
}

function contextTone(context) {
  if (!context || !(context.size > 0)) return undefined
  const ratio = context.used / context.size
  return ratio >= .9 ? 'critical' : ratio >= .75 ? 'warning' : undefined
}

function capsulePosition(anchor, pop, viewport) {
  const margin = 12, gap = 6
  const above = anchor.top - pop.height - gap
  const top = above >= margin ? above : Math.min(viewport.height - pop.height - margin, anchor.bottom + gap)
  const left = Math.min(viewport.width - pop.width - margin, anchor.left + (anchor.width - pop.width) / 2)
  return { top: Math.max(margin, top), left: Math.max(margin, left) }
}

function parsePayload(text) {
  if (typeof text !== 'string' || !text) return null
  try {
    const parsed = JSON.parse(text)
    return parsed && typeof parsed === 'object' && parsed.v === 1 ? parsed : null
  } catch { return null }
}

function groupsOf(native, external, nameOf) {
  const rank = group => group.id === 'deepseek-account' ? 0 : group.id === 'deepseek-official' ? 1 : 2
  return [...[...native].sort((a,b) => rank(a) - rank(b)).map(group => ({ ...group, kind: 'native', name: nameOf(group) })),
    ...external.map(group => ({ ...group, kind: 'agy' }))].map((group, i) => ({
      ...group, key: keyOf(group.kind, group.id, i),
      rows: group.models.map(model => ({ key: keyOf(group.kind, group.id, model.id), kind: group.kind, provider: group.id, model })),
    }))
}

// Ordered subsequence match, with prefix-first and contiguous matches favoured.
function fuzzyScore(name, query) {
  const source = name.toLocaleLowerCase()
  const needle = query.toLocaleLowerCase()
  if (!needle) return 0
  if (source.startsWith(needle)) return -1
  let at = -1, first = -1, gaps = 0
  for (const letter of needle) {
    const next = source.indexOf(letter, at + 1)
    if (next < 0) return Infinity
    if (first < 0) first = next
    else gaps += next - at - 1
    at = next
  }
  return gaps * 2 + first
}

function filterGroups(groups, query) {
  return groups.map(group => ({ ...group, rows: group.rows
    .map(row => [row, fuzzyScore(row.model.name, query)])
    .filter(pair => Number.isFinite(pair[1])).sort((a, b) => a[1] - b[1]).map(pair => pair[0]) }))
    .filter(group => group.rows.length)
}

async function chooseNativeRoute({ directory, input, target, changeEffort, isCurrent, waitEditable, setRoute }) {
  const data = directory.store.getSnapshot()
  if (!editable(input.state.getSnapshot()) || data.pending != null) return { kind: 'busy' }
  if (target && (changeEffort || !sameNative(data.current, target))) {
    const result = await directory.select(target)
    if (!isCurrent()) return { kind: 'stale' }
    if (!result?.ok) return { kind: 'error', error: result?.error }
  }
  // A send started during the remote RPC keeps the old route through attachment
  // serialization and command execution. Store changes are committed only when idle.
  if (isCurrent()) await waitEditable()
  if (!isCurrent()) return { kind: 'stale' }
  return { kind: setRoute(null) ? 'success' : 'busy' }
}

function reasoningLabel(reasoning, effort, fallback) {
  return effort === undefined ? fallback : reasoning?.efforts.find(level => level.id === effort)?.name ?? effort
}

function commandLine(route, text) {
  if (!isId(route?.model) || (route.effort !== undefined && !isId(route.effort))) throw new Error('Invalid Antigravity choice')
  return `/${COMMAND} ${route.model} ${route.effort ?? '-'}\n${text}`
}

function commandBody(name, args) {
  if (typeof args !== 'string') return ''
  if (name === LEGACY) return args.replace(/^[ \t]/u, '')
  if (name !== COMMAND) return ''
  const match = /^[ \t]*(\S+)[ \t]+(\S+)(?:[ \t]*\r?\n|[ \t]+|$)/u.exec(args)
  if (!match || !match.slice(1).every(id => id === '-' || isId(id))) return ''
  return args.slice(match[0].length)
}

function stripExplicitRoute(text) {
  const candidate = text.trimStart()
  return tokenAtStart(candidate, ROUTE) ? candidate.slice(ROUTE.length).replace(/^(?:\r\n|\s)/u, '') : text
}

function ownPrefix(input) {
  if (input?.claim?.name === ROUTE.slice(1) && input.claim.token === ROUTE_TOKEN) {
    return input.draft.startsWith(ROUTE_TOKEN) ? 2 : 1 // Atomic chip occupies one detect coordinate.
  }
  if (input?.phase === 'plain' && tokenAtStart(input.draft, ROUTE)) {
    return input.draft.startsWith(ROUTE_TOKEN) ? ROUTE_TOKEN.length : ROUTE.length
  }
  return 0
}

function consumePrefix(scope, input) {
  if (!editable(input)) return false
  const end = ownPrefix(input)
  return !end || scope.bail(scope, 'slash/input-consume-token', {
    guard: { kind: 'span', span: { start: 0, end, draftRev: input.draftRev } },
  }) === true
}

// DSH rc.5 only adjudicates slash drafts at submit. Use its native claim
// transaction (rendered invisibly), without rebuilding the semantic draft.
function bindComposer(scope, input, route, claim, enabled) {
  let mutating = false
  const sync = () => {
    if (mutating) return
    const draft = input.state.getSnapshot()
    if (!editable(draft)) return
    mutating = true
    try {
      const prefix = ownPrefix(draft)
      const claimed = draft.phase === 'claimed'
      if (claimed && !prefix) return // Never touch another command's claim.
      const body = prefix ? draft.draft.slice(draft.draft.startsWith(ROUTE_TOKEN) ? ROUTE_TOKEN.length : ROUTE.length) : draft.draft
      if (!enabled() || route.getSnapshot() === null) {
        // A literal /agy-send typed without AGY selected must not turn into a
        // native prompt. Its Enter adjudication will refuse the inactive route.
        if (claimed && prefix && consumePrefix(scope, draft)) input.actions?.persistDraft()
        return
      }
      if ((!body.trim() && !draft.attachmentIds.length) || body.trimStart().startsWith('/')) {
        // An empty hidden claim would make DSH show an enabled Send button.
        // Release it for the native command menu / Enter adjudication as well.
        if (prefix && consumePrefix(scope, draft)) input.actions?.persistDraft()
        return
      }
      if (claimed) return
      const span = { start: 0, end: prefix, draftRev: draft.draftRev }
      const caret = input.actions?.captureInsertion?.()
      if (scope.bail(scope, 'slash/input-begin-command', { claim, span }) === true) {
        // The scoped editor command places the caret after the chip. Restore a
        // previous collapsed caret past the edit (auto-arming after typing).
        const armed = input.state.getSnapshot()
        if (caret && caret.start === caret.end && caret.start > prefix && armed.claim?.name === claim.name) {
          const offset = caret.start + ownPrefix(armed) - prefix
          input.actions?.insertText('', { start: offset, end: offset, draftRev: armed.draftRev })
        }
        input.actions?.persistDraft()
      }
    } finally {
      mutating = false
    }
  }
  let queued = false
  let stopped = false
  const offInput = input.state.subscribe(() => {
    // Snapshot listeners can run inside Lexical's update callback. Do not
    // start a nested editor update while Lexical is committing that change.
    if (queued || mutating) return
    queued = true
    queueMicrotask(() => { queued = false; if (!stopped) sync() })
  })
  const offRoute = route.subscribe(sync)
  sync()
  return () => {
    stopped = true
    offRoute(); offInput()
    const draft = input.state.getSnapshot()
    if (draft.phase === 'claimed' && ownPrefix(draft) && consumePrefix(scope, draft)) input.actions?.persistDraft()
  }
}

async function sendClaim(remote, id, route, text, attachments, t, onAccepted) {
  if (!route) return { kind: 'error', text: t('route.inactive') }
  if (!text.trim() && !attachments.length) return { kind: 'error', text: t('route.empty') }
  const result = await remote.commands.execute(id, commandLine(route, text), attachments)
  if (!result.ok) return { kind: 'error', text: result.error?.message || t('route.failed') }
  const outcome = result.value?.result
  if (!outcome) return { kind: 'error', text: t('route.failed') }
  if (outcome.kind === 'error') return { kind: 'error', text: outcome.text || t('route.failed') }
  onAccepted?.(result.value?.commandId)
  return { kind: 'success' }
}

function parseInputAttachments(raw) {
  const payload = parsePayload(raw)
  if (!payload || !Array.isArray(payload.attachments) || !payload.attachments.length) return []
  const out = []
  for (const item of payload.attachments) {
    if (!item || typeof item !== 'object' || !item.attachment || typeof item.attachment !== 'object') continue
    if (item.type === 'image') out.push({ type: 'image', image: { attachment: item.attachment } })
    else if (item.type === 'file') out.push({ type: 'file', file: item.attachment })
  }
  return out
}

function replayDefinitions(events) {
  const legacyOwns = kind => events.entries().some(def => def.kind === kind)
  const node = (context, event, data, kind) => ({
    key: context.key, kind, id: context.id, target: 'chat', anchorSeq: event.seq - 0.1,
    location: context.start?.location ?? { kind: 'unresolved' }, visibility: 'visible', data,
  })
  const start = (_context, match) => match.event
  const startPair = (_context, match) => ({ run: match.event.type === 'command/run' ? match.event : null, done: match.event.type === 'command/done' ? match.event : null })
  const updatePair = (context, match) => match.event.type === 'command/done' ? { ...context.state, done: match.event } : context.state
  const doneOf = (context) => context.state?.done ?? context.matches?.find(m => m.event.type === 'command/done')?.event
  return [
    {
      kind: INPUT_NODE, target: 'chat', start: startPair, update: updatePair,
      match(event) {
        const data = event.data
        if (typeof data?.commandId !== 'string' || isSyntheticId(data.commandId)) return null
        if (event.type === 'command/run') {
          if (data.name !== COMMAND && (data.name !== LEGACY || legacyOwns('multi-agent-direct-input'))) return null
          // The native command node retains the new command's result/error;
          // its keyed renderer hides the raw envelope. Legacy has no such key
          // when multi-agent is absent, so consume its input in that case.
          return { id: data.commandId, role: 'start', exclusive: data.name === LEGACY }
        }
        if (event.type === 'command/done' && data.kind === 'success' && parseInputAttachments(data.text).length > 0) {
          return { id: data.commandId, role: 'update', exclusive: false }
        }
        return null
      },
      buildViewNode(context) {
        const event = context.state?.run
        if (!event) return null
        const text = commandBody(event.data.name, event.data.args)
        const attachments = parseInputAttachments(doneOf(context)?.data?.text)
        if (!text.trim() && !attachments.length) return null
        return node(context, event, { text, attachments, time: event.time }, INPUT_NODE)
      },
    },
    {
      kind: ASSISTANT_NODE, target: 'chat', start,
      match(event) {
        const data = event.data
        if (event.type !== 'command/done' || data?.kind !== 'success' || typeof data.text !== 'string' || !data.text
          || typeof data.commandId !== 'string' || !data.commandId.startsWith(MIRROR)
          || legacyOwns('multi-agent-direct-assistant')) return null
        return { id: data.commandId, role: 'start', exclusive: true }
      },
      buildViewNode(context) {
        const event = context.state
        const { commandId, text, turn, step } = event.data
        const blocks = [{ kind: 'text', text: normalizeFileLinks(text) }]
        const finalNode = { kind: 'assistant', seq: event.seq, messageId: commandId, time: event.time, turn, step, blocks,
          providerMetadata: { provider: 'Antigravity ACP', model: 'agy' },
          timing: { stepStartTime: null, firstTokenTime: null, completedTime: event.time } }
        return node(context, event, { status: 'settled', turn, step, blocks, time: event.time, finalNode }, 'assistant-step')
      },
    },
    {
      kind: ACTIVITY_NODE, target: 'chat', start: startPair, update: updatePair,
      match(event) {
        const id = event.data?.commandId
        if (typeof id !== 'string' || !id.startsWith(ACTIVITY_PREFIX)) return null
        if (event.type === 'command/run') return { id, role: 'start', exclusive: true }
        if (event.type === 'command/done') return { id, role: 'update', exclusive: true }
        return null
      },
      buildViewNode(context) {
        const event = doneOf(context)
        if (!event || event.data?.kind !== 'success') return null
        const payload = parsePayload(event.data.text)
        if (!payload) return null
        const tools = Array.isArray(payload.tools) ? payload.tools : []
        const thought = typeof payload.thought === 'string' ? payload.thought : ''
        const thoughts = Array.isArray(payload.thoughts) ? payload.thoughts : []
        const status = typeof payload.status === 'string' ? payload.status : 'completed'
        const diagnostic = typeof payload.diagnostic === 'string' ? payload.diagnostic : ''
        const droppedTools = Number.isInteger(payload.droppedTools) && payload.droppedTools > 0 ? payload.droppedTools : 0
        const elapsedMs = Number.isSafeInteger(payload.elapsedMs) && payload.elapsedMs >= 0 ? payload.elapsedMs : undefined
        return node(context, event, { status, tools, droppedTools, thought,
          ...(thoughts.length ? { thoughts } : {}), diagnostic, time: event.time,
          ...(elapsedMs === undefined ? {} : { elapsedMs }), ...(typeof payload.cwd === 'string' ? { cwd: payload.cwd } : {}) }, ACTIVITY_NODE)
      },
    },
    {
      kind: REPLY_NODE, target: 'chat', start: startPair, update: updatePair,
      match(event) {
        const id = event.data?.commandId
        if (typeof id !== 'string' || !id.startsWith(REPLY_PREFIX)) return null
        if (event.type === 'command/run') return { id, role: 'start', exclusive: true }
        if (event.type === 'command/done') return { id, role: 'update', exclusive: true }
        return null
      },
      buildViewNode(context) {
        const event = doneOf(context)
        if (!event || event.data?.kind !== 'success') return null
        const payload = parsePayload(event.data.text)
        if (!payload) return null
        const blocks = []
        if (typeof payload.thought === 'string' && payload.thought.trim()) blocks.push({ kind: 'reasoning', text: normalizeFileLinks(payload.thought) })
        if (typeof payload.text === 'string' && payload.text) blocks.push({ kind: 'text', text: normalizeFileLinks(payload.text) })
        if (!blocks.length) return null
        const { commandId, turn, step } = event.data
        const interrupted = ['aborted', 'error', 'unconfirmed-exit'].includes(payload.status)
        const finalNode = { kind: 'assistant', seq: event.seq, messageId: commandId, time: event.time, turn, step, blocks,
          providerMetadata: { provider: 'Antigravity ACP', model: 'agy' },
          timing: { stepStartTime: null, firstTokenTime: null, completedTime: event.time } }
        const totalTokens = payload.metrics?.usage?.totalTokens
        const agyReply = { text: payload.text,
          ...(Number.isSafeInteger(totalTokens) && totalTokens >= 0 ? { totalTokens } : {}) }
        return node(context, event, { status: interrupted ? 'interrupted' : 'settled', turn, step, blocks, time: event.time, finalNode, agyReply }, 'assistant-step')
      },
    },
    {
      kind: FOOTER_NODE, target: 'chat', start: startPair, update: updatePair,
      match(event) {
        const id = event.data?.commandId
        if (typeof id !== 'string' || !id.startsWith(FOOTER_PREFIX)) return null
        if (event.type === 'command/run') return { id, role: 'start', exclusive: true }
        if (event.type === 'command/done') return { id, role: 'update', exclusive: true }
        return null
      },
      buildViewNode(context) {
        const event = doneOf(context)
        if (event?.data?.kind !== 'success') return null
        const replyId = REPLY_PREFIX + event.data.commandId.slice(FOOTER_PREFIX.length)
        // DSH conversationContextKey; the footer reads just this companion node.
        const replyKey = `${REPLY_NODE.length}:${REPLY_NODE}${replyId}`
        return node(context, event, { replyId, replyKey }, FOOTER_NODE)
      },
    },
  ]
}
