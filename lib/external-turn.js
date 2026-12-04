import { z } from 'zod'
import { ACTIVITY_PREFIX, COMMAND, MIRROR_PREFIX, REPLY_PREFIX } from './contract.js'

export const EXTERNAL_TURN_KEY = 'agyModelMenuExternalTurn'

const stateSchema = z.object({
  hasExternalTurn: z.boolean(),
  lastPromptAt: z.number().nullable(),
})

export function isExternalTurnEvent(event) {
  if (!event || typeof event !== 'object') return false
  if (event.ignorable === true && event.type === 'plugin:external-turn/commit') return true
  if (event.type === 'command/run' && event.data && typeof event.data.commandId === 'string') {
    if (event.data.commandId.startsWith(ACTIVITY_PREFIX)
      || event.data.commandId.startsWith(REPLY_PREFIX)
      || event.data.commandId.startsWith(MIRROR_PREFIX)) return true
    if (event.data.source?.kind === 'user'
      && (event.data.name === COMMAND || event.data.name === 'agent-agy')) return true
  }
  return false
}

export const agyExternalTurnProjection = {
  key: EXTERNAL_TURN_KEY,
  stateVersion: 1,
  stateSchema,
  init: () => ({ hasExternalTurn: false, lastPromptAt: null }),
  apply(state, event) {
    if (!isExternalTurnEvent(event)) return state
    const time = typeof event.time === 'number' && Number.isFinite(event.time) ? event.time : null
    const lastPromptAt = time !== null
      ? (state.lastPromptAt !== null ? Math.max(state.lastPromptAt, time) : time)
      : state.lastPromptAt
    if (state.hasExternalTurn && state.lastPromptAt === lastPromptAt) return state
    return { hasExternalTurn: true, lastPromptAt }
  },
  wire: {
    viewSchema: stateSchema,
    view: (state) => state,
  },
}

export function applyExternalTurnSummary(summary, ext) {
  if (!summary || !ext?.hasExternalTurn) return summary
  const updatedAt = typeof ext.lastPromptAt === 'number' && Number.isFinite(ext.lastPromptAt)
    ? Math.max(typeof summary.updatedAt === 'number' ? summary.updatedAt : 0, ext.lastPromptAt)
    : summary.updatedAt
  const meta = summary.projections?.values?.sessionListMetadata
  const nextProjections = meta
    ? {
        ...summary.projections,
        values: {
          ...summary.projections.values,
          sessionListMetadata: {
            ...meta,
            blank: false,
            lastPromptAt: typeof ext.lastPromptAt === 'number' && Number.isFinite(ext.lastPromptAt)
              ? Math.max(typeof meta.lastPromptAt === 'number' ? meta.lastPromptAt : 0, ext.lastPromptAt)
              : meta.lastPromptAt,
          },
        },
      }
    : summary.projections
  return {
    ...summary,
    blank: false,
    updatedAt,
    ...(nextProjections ? { projections: nextProjections } : {}),
  }
}

export function patchSessionController(ctx, controller, getHandle) {
  if (!controller || typeof controller !== 'object') return () => {}
  const restores = []

  const agents = controller.agents
  if (agents && typeof agents.isBlank === 'function') {
    const origIsBlank = agents.isBlank
    const patchedIsBlank = function (session) {
      if (!origIsBlank.call(this, session)) return false
      try {
        if (typeof session?.snapshotEvents === 'function' && session.snapshotEvents().some(isExternalTurnEvent)) {
          return false
        }
      } catch { /* fall through */ }
      try {
        if (getHandle()?.stateOf?.(session)?.hasExternalTurn) return false
      } catch { /* fall through */ }
      return true
    }
    agents.isBlank = patchedIsBlank
    restores.push(() => { if (agents.isBlank === patchedIsBlank) agents.isBlank = origIsBlank })
  }

  const listState = controller.listState
  if (listState && typeof listState.summaryFor === 'function') {
    const origSummaryFor = listState.summaryFor
    const patchedSummaryFor = function (session) {
      const summary = origSummaryFor.call(this, session)
      let ext
      try { ext = getHandle()?.stateOf?.(session) } catch {}
      if (!ext?.hasExternalTurn) {
        try {
          const events = typeof session?.snapshotEvents === 'function' ? session.snapshotEvents() : []
          let lastPromptAt = null
          let hasExternalTurn = false
          for (const event of events) {
            if (!isExternalTurnEvent(event)) continue
            hasExternalTurn = true
            if (typeof event.time === 'number' && Number.isFinite(event.time)) {
              lastPromptAt = lastPromptAt === null ? event.time : Math.max(lastPromptAt, event.time)
            }
          }
          if (hasExternalTurn) ext = { hasExternalTurn, lastPromptAt }
        } catch {}
      }
      return applyExternalTurnSummary(summary, ext)
    }
    listState.summaryFor = patchedSummaryFor
    restores.push(() => { if (listState.summaryFor === patchedSummaryFor) listState.summaryFor = origSummaryFor })
  }

  if (listState && typeof listState.summarizeCold === 'function') {
    const origSummarizeCold = listState.summarizeCold
    const patchedSummarizeCold = function (record) {
      const summary = origSummarizeCold.call(this, record)
      const ext = summary?.projections?.values?.[EXTERNAL_TURN_KEY]
      return applyExternalTurnSummary(summary, ext)
    }
    listState.summarizeCold = patchedSummarizeCold
    restores.push(() => { if (listState.summarizeCold === patchedSummarizeCold) listState.summarizeCold = origSummarizeCold })
  }

  if (typeof ctx.on === 'function') {
    const offEvent = ctx.on('session/event', (session, event) => {
      if (!isExternalTurnEvent(event)) return
      try {
        if (typeof event.time === 'number' && Number.isFinite(event.time)) {
          ctx.emit?.('api-session/activity', session.id, event.time)
        }
        if (listState && typeof listState.summaryFor === 'function'
          && ctx.get?.('sessions')?.get?.(session.id) === session) {
          ctx.emit?.('api-session/added', listState.summaryFor(session))
        }
      } catch { /* best-effort UI notification */ }
    })
    if (typeof offEvent === 'function') restores.push(offEvent)
  }

  return () => {
    while (restores.length) {
      try { restores.pop()() } catch {}
    }
  }
}
