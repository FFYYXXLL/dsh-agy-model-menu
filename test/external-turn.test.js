import assert from 'node:assert/strict'
import test from 'node:test'
import {
  EXTERNAL_TURN_KEY,
  agyExternalTurnProjection,
  applyExternalTurnSummary,
  isExternalTurnEvent,
  patchSessionController,
} from '../lib/external-turn.js'

test('isExternalTurnEvent recognizes agy commands, synthetic logs, and plugin external turns', () => {
  assert.equal(isExternalTurnEvent({ type: 'command/run', data: { commandId: 'cmd-1', name: 'agy-chat', source: { kind: 'user' } } }), true)
  assert.equal(isExternalTurnEvent({ type: 'command/run', data: { commandId: 'agy-activity-v1-1', name: 'agy-chat' } }), true)
  assert.equal(isExternalTurnEvent({ type: 'command/run', data: { commandId: 'agy-reply-v1-1', name: 'agy-chat' } }), true)
  assert.equal(isExternalTurnEvent({ type: 'command/run', data: { commandId: 'ma-direct-msg-agy-1', name: 'agent-agy' } }), true)
  assert.equal(isExternalTurnEvent({ type: 'plugin:external-turn/commit', ignorable: true }), true)
  assert.equal(isExternalTurnEvent({ type: 'command/run', data: { commandId: 'cmd-2', name: 'model', source: { kind: 'user' } } }), false)
  assert.equal(isExternalTurnEvent({ type: 'command/done', data: { commandId: 'agy-reply-v1-1' } }), false)
})

test('agyExternalTurnProjection tracks external turns and latest prompt timestamp', () => {
  let state = agyExternalTurnProjection.init()
  assert.deepEqual(state, { hasExternalTurn: false, lastPromptAt: null })
  state = agyExternalTurnProjection.apply(state, { type: 'command/run', time: 1000, data: { commandId: 'c1', name: 'model', source: { kind: 'user' } } })
  assert.deepEqual(state, { hasExternalTurn: false, lastPromptAt: null })
  state = agyExternalTurnProjection.apply(state, { type: 'command/run', time: 2000, data: { commandId: 'c2', name: 'agy-chat', source: { kind: 'user' } } })
  assert.deepEqual(state, { hasExternalTurn: true, lastPromptAt: 2000 })
  state = agyExternalTurnProjection.apply(state, { type: 'command/run', time: 3500, data: { commandId: 'agy-reply-v1-x', name: 'agy-chat' } })
  assert.deepEqual(state, { hasExternalTurn: true, lastPromptAt: 3500 })
})

test('patchSessionController marks live and cold AGY-only sessions non-blank and restores on dispose', () => {
  const listeners = new Map()
  const emitted = []
  const agySession = {
    id: 'session-agy-only',
    snapshotEvents: () => [{ type: 'command/run', time: 5000, data: { commandId: 'c1', name: 'agy-chat', source: { kind: 'user' } } }],
  }
  const emptySession = { id: 'session-empty', snapshotEvents: () => [] }
  const sessions = new Map([[agySession.id, agySession], [emptySession.id, emptySession]])
  const ctx = {
    get: (key) => (key === 'sessions' ? sessions : undefined),
    on(event, fn) {
      listeners.set(event, fn)
      return () => listeners.delete(event)
    },
    emit(event, ...args) { emitted.push([event, ...args]) },
  }
  const controller = {
    agents: {
      isBlank: () => true,
    },
    listState: {
      summaryFor: (session) => ({
        sessionId: session.id, updatedAt: 1000, blank: true,
        projections: { values: { sessionListMetadata: { blank: true, lastPromptAt: null } } },
      }),
      summarizeCold: (record) => ({
        sessionId: record.header.id, updatedAt: 1000, blank: true,
        projections: {
          values: {
            sessionListMetadata: { blank: true, lastPromptAt: null },
            ...(record.external ? { [EXTERNAL_TURN_KEY]: record.external } : {}),
          },
        },
      }),
    },
  }
  const handle = {
    stateOf: (session) => (session === agySession
      ? { hasExternalTurn: true, lastPromptAt: 5000 }
      : { hasExternalTurn: false, lastPromptAt: null }),
  }

  const dispose = patchSessionController(ctx, controller, () => handle)

  // Live isBlank
  assert.equal(controller.agents.isBlank(agySession), false)
  assert.equal(controller.agents.isBlank(emptySession), true)

  // Live summaryFor
  const liveSummary = controller.listState.summaryFor(agySession)
  assert.equal(liveSummary.blank, false)
  assert.equal(liveSummary.updatedAt, 5000)
  assert.equal(liveSummary.projections.values.sessionListMetadata.blank, false)
  assert.equal(liveSummary.projections.values.sessionListMetadata.lastPromptAt, 5000)
  assert.equal(controller.listState.summaryFor(emptySession).blank, true)

  // Cold summarizeCold
  const coldAgy = controller.listState.summarizeCold({
    header: { id: 'cold-agy' },
    external: { hasExternalTurn: true, lastPromptAt: 8000 },
  })
  assert.equal(coldAgy.blank, false)
  assert.equal(coldAgy.updatedAt, 8000)
  assert.equal(coldAgy.projections.values.sessionListMetadata.blank, false)
  const coldEmpty = controller.listState.summarizeCold({ header: { id: 'cold-empty' } })
  assert.equal(coldEmpty.blank, true)

  // Live session/event notification emits activity + added
  listeners.get('session/event')(agySession, {
    type: 'command/run', time: 5000, data: { commandId: 'c1', name: 'agy-chat', source: { kind: 'user' } },
  })
  assert.equal(emitted.length, 2)
  assert.deepEqual(emitted[0], ['api-session/activity', 'session-agy-only', 5000])
  assert.equal(emitted[1][0], 'api-session/added')
  assert.equal(emitted[1][1].blank, false)

  // Apply helper leaves summaries without external turn untouched
  const unchanged = { sessionId: 'x', blank: true, updatedAt: 100 }
  assert.equal(applyExternalTurnSummary(unchanged, { hasExternalTurn: false, lastPromptAt: null }), unchanged)

  // Dispose restores original methods and removes listener
  dispose()
  assert.equal(controller.agents.isBlank(agySession), true)
  assert.equal(controller.listState.summaryFor(agySession).blank, true)
  assert.equal(listeners.size, 0)
})
