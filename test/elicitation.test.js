import assert from 'node:assert/strict'
import { test } from 'node:test'
import { requestElicitation } from '../lib/elicitation.js'

const baseCtx = (overrides = {}) => ({
  sessionId: 'sess-1',
  isActive: () => true,
  isOwner: () => true,
  signal: new AbortController().signal,
  ask: async () => ({ answers: [] }),
  ...overrides,
})

const agyWireParams = (sessionId = 'sess-1') => ({
  sessionId,
  toolCallId: 'call_1',
  mode: 'form',
  message: 'The agent has 2 questions.',
  requestedSchema: {
    type: 'object',
    properties: {
      q1: {
        type: 'string',
        title: 'Pick a color',
        oneOf: [
          { const: '1', title: 'Blue' },
          { const: '2', title: 'Green' },
        ],
      },
      q1_other: {
        type: 'string',
        title: 'Other',
        description: 'Optional free-form answer to: Pick a color',
      },
      q2: {
        type: 'array',
        title: 'Pick traits',
        items: {
          anyOf: [
            { const: '1', title: 'Fast' },
            { const: '2', title: 'Safe' },
            { const: '3', title: 'Cheap' },
          ],
        },
      },
      q2_other: {
        type: 'string',
        title: 'Other',
        description: 'Optional free-form answer to: Pick traits',
      },
    },
  },
})

test('AGY paired <key> + <key>_other schema collapses into native questions and maps choices and write-ins', async () => {
  let receivedQuestions
  const res1 = await requestElicitation(agyWireParams(), baseCtx({
    async ask({ questions }) {
      receivedQuestions = questions
      return {
        answers: [
          { id: questions[0].id, selected: ['Blue'] },
          { id: questions[1].id, selected: ['Fast', 'Safe'] },
        ],
      }
    },
  }))
  assert.equal(receivedQuestions.length, 2)
  assert.equal(receivedQuestions[0].header, 'The agent has 2 questions.')
  assert.equal(receivedQuestions[0].question, 'Pick a color')
  assert.deepEqual(receivedQuestions[0].options, [{ label: 'Blue' }, { label: 'Green' }])
  assert.equal(receivedQuestions[0].multiSelect, undefined)
  assert.equal(receivedQuestions[1].question, 'Pick traits')
  assert.equal(receivedQuestions[1].multiSelect, true)
  assert.deepEqual(res1, { action: 'accept', content: { q1: '1', q2: ['1', '2'] } })

  // Custom write-in for single-select + combined choice and write-in for multi-select
  const res2 = await requestElicitation(agyWireParams(), baseCtx({
    async ask({ questions }) {
      return {
        answers: [
          { id: questions[0].id, selected: [], custom: 'Purple' },
          { id: questions[1].id, selected: ['Fast'], custom: 'Reliable' },
        ],
      }
    },
  }))
  assert.deepEqual(res2, { action: 'accept', content: { q1_other: 'Purple', q2: ['1'], q2_other: 'Reliable' } })

  // Single-select cannot accept both an enum selection and custom write-in
  const res3 = await requestElicitation(agyWireParams(), baseCtx({
    async ask({ questions }) {
      return {
        answers: [
          { id: questions[0].id, selected: ['Blue'], custom: 'Purple' },
          { id: questions[1].id, selected: ['Fast'] },
        ],
      }
    },
  }))
  assert.deepEqual(res3, { action: 'decline' })

  // Skipping one optional question omits it; skipping all declines
  const res4 = await requestElicitation(agyWireParams(), baseCtx({
    async ask({ questions }) {
      return {
        answers: [
          { id: questions[0].id, selected: [] },
          { id: questions[1].id, selected: [], custom: 'Custom only' },
        ],
      }
    },
  }))
  assert.deepEqual(res4, { action: 'accept', content: { q2_other: 'Custom only' } })

  const res5 = await requestElicitation(agyWireParams(), baseCtx({
    async ask({ questions }) {
      return { answers: questions.map(q => ({ id: q.id, selected: [] })) }
    },
  }))
  assert.deepEqual(res5, { action: 'decline' })
})

test('schemas without write-in fields never stuff custom text into enums or multi-selects', async () => {
  const singleEnum = {
    sessionId: 'sess-1', mode: 'form', message: 'Choose one',
    requestedSchema: { type: 'object', properties: { color: { type: 'string', enum: ['red', 'blue'] } }, required: ['color'] },
  }
  const res1 = await requestElicitation(singleEnum, baseCtx({
    async ask({ questions: [q] }) { return { answers: [{ id: q.id, selected: [], custom: 'purple' }] } },
  }))
  assert.deepEqual(res1, { action: 'decline' })

  const multiEnum = {
    sessionId: 'sess-1', mode: 'form', message: 'Choose tags',
    requestedSchema: {
      type: 'object',
      properties: { tags: { type: 'array', minItems: 1, maxItems: 2, items: { type: 'string', enum: ['a', 'b', 'c'] } } },
    },
  }
  const res2 = await requestElicitation(multiEnum, baseCtx({
    async ask({ questions: [q] }) { return { answers: [{ id: q.id, selected: ['a'], custom: 'extra' }] } },
  }))
  assert.deepEqual(res2, { action: 'decline' })

  // minItems / maxItems bounds enforced
  const res3 = await requestElicitation(multiEnum, baseCtx({
    async ask({ questions: [q] }) { return { answers: [{ id: q.id, selected: ['a', 'b', 'c'] }] } },
  }))
  assert.deepEqual(res3, { action: 'decline' })

  const res4 = await requestElicitation(multiEnum, baseCtx({
    async ask({ questions: [q] }) { return { answers: [{ id: q.id, selected: ['a', 'c'] }] } },
  }))
  assert.deepEqual(res4, { action: 'accept', content: { tags: ['a', 'c'] } })
})

test('free-text, boolean, empty title, duplicate question titles, and schema constraints', async () => {
  // Free text + boolean + empty title fallback
  const freeText = {
    sessionId: 'sess-1', mode: 'form', message: 'Enter branch name',
    requestedSchema: {
      type: 'object',
      properties: { branch: { type: 'string', title: '', minLength: 2, maxLength: 10 } },
      required: ['branch'],
    },
  }
  let seenTitle
  assert.deepEqual(await requestElicitation(freeText, baseCtx({
    async ask({ questions: [q] }) { seenTitle = q.question; return { answers: [{ id: q.id, selected: [], custom: 'main' }] } },
  })), { action: 'accept', content: { branch: 'main' } })
  assert.equal(seenTitle, 'Enter branch name')

  // Violates minLength
  assert.deepEqual(await requestElicitation(freeText, baseCtx({
    async ask({ questions: [q] }) { return { answers: [{ id: q.id, selected: [], custom: 'a' }] } },
  })), { action: 'decline' })

  // Enum value violating string maxLength is declined
  const boundedEnum = {
    sessionId: 'sess-1', mode: 'form', message: 'Short code',
    requestedSchema: {
      type: 'object',
      properties: { code: { type: 'string', maxLength: 2, enum: ['ok', 'too-long'] } },
    },
  }
  assert.deepEqual(await requestElicitation(boundedEnum, baseCtx({
    async ask({ questions: [q] }) { return { answers: [{ id: q.id, selected: ['too-long'] }] } },
  })), { action: 'decline' })

  // Pattern and format are rejected fail-closed
  assert.deepEqual(await requestElicitation({
    sessionId: 'sess-1', mode: 'form', message: 'Regex',
    requestedSchema: { type: 'object', properties: { p: { type: 'string', pattern: '^[a-z]+$' } } },
  }, baseCtx({ ask: () => { throw new Error('should not ask') } })), { action: 'decline' })

  // Boolean mapping
  const boolForm = {
    sessionId: 'sess-1', mode: 'form', message: 'Proceed?',
    requestedSchema: { type: 'object', properties: { ok: { type: 'boolean', title: 'Continue?' } }, required: ['ok'] },
  }
  assert.deepEqual(await requestElicitation(boolForm, baseCtx({
    async ask({ questions: [q] }) { return { answers: [{ id: q.id, selected: ['否 / No'] }] } },
  })), { action: 'accept', content: { ok: false } })

  // Duplicate question titles across distinct properties work via unique IDs
  const dupTitles = {
    sessionId: 'sess-1', mode: 'form', message: 'Two steps',
    requestedSchema: {
      type: 'object',
      properties: {
        first: { type: 'string', title: 'Target' },
        second: { type: 'string', title: 'Target' },
      },
    },
  }
  assert.deepEqual(await requestElicitation(dupTitles, baseCtx({
    async ask({ questions }) {
      assert.equal(questions[0].question, 'Target')
      assert.equal(questions[1].question, 'Target')
      assert.notEqual(questions[0].id, questions[1].id)
      return {
        answers: [
          { id: questions[0].id, selected: [], custom: 'src' },
          { id: questions[1].id, selected: [], custom: 'dist' },
        ],
      }
    },
  })), { action: 'accept', content: { first: 'src', second: 'dist' } })

  // Duplicate option labels within one question are ambiguous -> decline
  assert.deepEqual(await requestElicitation({
    sessionId: 'sess-1', mode: 'form', message: 'Ambiguous',
    requestedSchema: {
      type: 'object',
      properties: { q1: { type: 'string', oneOf: [{ const: '1', title: 'Same' }, { const: '2', title: 'Same' }] } },
    },
  }, baseCtx({ ask: () => { throw new Error('should not ask') } })), { action: 'decline' })
})

test('rejects URL/out-of-session forms, wrong session, NO_PROVIDER, cancellation, and late answers', async () => {
  const noAsk = () => { throw new Error('should not ask') }
  // URL mode & out-of-session requestId
  assert.deepEqual(await requestElicitation({ sessionId: 'sess-1', mode: 'url', url: 'https://example.test', message: 'Auth' }, baseCtx({ ask: noAsk })), { action: 'decline' })
  assert.deepEqual(await requestElicitation({ sessionId: 'sess-1', requestId: 'r1', mode: 'form', message: 'Out', requestedSchema: { type: 'object', properties: { a: { type: 'string' } } } }, baseCtx({ ask: noAsk })), { action: 'decline' })
  // Wrong session / inactive / not owner
  assert.deepEqual(await requestElicitation(agyWireParams('other'), baseCtx({ ask: noAsk })), { action: 'cancel' })
  assert.deepEqual(await requestElicitation(agyWireParams(), baseCtx({ isActive: () => false, ask: noAsk })), { action: 'cancel' })
  assert.deepEqual(await requestElicitation(agyWireParams(), baseCtx({ isOwner: () => false, ask: noAsk })), { action: 'cancel' })
  // NO_PROVIDER -> decline; ASK_CANCELLED -> cancel
  assert.deepEqual(await requestElicitation(agyWireParams(), baseCtx({
    async ask() { throw Object.assign(new Error('no answerer'), { code: 'NO_PROVIDER' }) },
  })), { action: 'decline' })
  assert.deepEqual(await requestElicitation(agyWireParams(), baseCtx({
    async ask() { throw Object.assign(new Error('cancelled'), { code: 'ASK_CANCELLED' }) },
  })), { action: 'cancel' })
  // Abort while ask hangs ignores late answer and returns cancel immediately
  const ctl = new AbortController()
  let resolveLate
  const pending = requestElicitation(agyWireParams(), baseCtx({
    signal: ctl.signal,
    ask({ questions }) {
      return new Promise((resolve) => {
        resolveLate = () => resolve({ answers: [{ id: questions[0].id, selected: ['Blue'] }, { id: questions[1].id, selected: ['Fast'] }] })
      })
    },
  }))
  ctl.abort()
  assert.deepEqual(await pending, { action: 'cancel' })
  resolveLate?.()
})
