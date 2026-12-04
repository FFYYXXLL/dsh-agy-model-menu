import assert from 'node:assert/strict'
import test from 'node:test'
import { createPlanTracker } from '../lib/plan.js'

const plan = (entries) => ({ sessionUpdate: 'plan', entries })
const step = (toolCallId, status, steps) => ({ toolCallId, status, name: 'update_steps', args: { steps } })

test('plan snapshots redact labels, keep row identities unique and never implicitly clear invalid input', () => {
  const tracker = createPlanTracker()
  const item = { content: '\u001b[31m  API_KEY=secret \u001b[0m', status: 'pending' }
  assert.deepEqual(tracker.update(plan([item, item])), [{ content: 'API_KEY=[REDACTED]', status: 'pending' }])
  assert.equal(tracker.update(plan([item, { content: 'Bad', status: 'unknown' }])), undefined)
  assert.equal(tracker.update(plan(null)), undefined)
  assert.equal(tracker.update(plan(Array(129).fill(item))), undefined)
  assert.equal(tracker.revision, 1)
  assert.deepEqual(tracker.update(plan([])), [])
  assert.equal(tracker.update(plan([])), undefined)
})

test('step updates are scoped to an attempt and only publish on successful settlement', () => {
  const tracker = createPlanTracker()
  const steps = [{ title: 'Pick a title', status: 'pending' }]
  assert.equal(tracker.update(step('1', 'in_progress', steps)), undefined)
  tracker.nextAttempt()
  assert.equal(tracker.update({ toolCallId: '1', status: 'completed' }), undefined)
  assert.equal(tracker.update(step('1', 'in_progress', steps)), undefined)
  assert.equal(tracker.update({ toolCallId: '1', status: 'failed' }), undefined)
  assert.equal(tracker.update(step('1', 'completed', steps)), undefined)
  assert.deepEqual(tracker.update(step('2', 'completed', steps)), [{ content: 'Pick a title', status: 'pending' }])
})
