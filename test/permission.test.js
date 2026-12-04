import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveAgyPermission, requestPermission } from '../lib/permission.js'

const allow = { optionId: 'once', kind: 'allow_once' }
const deny = { optionId: 'no', kind: 'reject_once' }
const always = { optionId: 'always', kind: 'allow_always' }
const specific = { outcome: { outcome: 'selected', optionId: 'once' } }
const rejected = { outcome: { outcome: 'selected', optionId: 'no' } }

test('read live effective DSH permission for the exact session, never infer full access from Auto', () => {
  const owner = { preset: 'danger-full-access', sandbox: 'danger-full-access', policy: 'never' }
  const peer = { preset: 'custom', sandbox: 'workspace-write', policy: 'never' }
  const services = {
    permissionPresets: { current: session => session.preset },
    sandboxPolicy: { resolve: ({ session }) => ({ mode: session.sandbox }) },
    approval: { overrideOf: session => session.policy, config: { policy: 'ask' } },
  }
  const ctx = { get: name => services[name] }
  assert.equal(resolveAgyPermission(ctx, owner), 'allow-once')
  assert.equal(resolveAgyPermission(ctx, peer), 'deny')
  owner.preset = 'auto'
  assert.equal(resolveAgyPermission(ctx, owner), 'ask')
  owner.preset = 'custom'; owner.policy = 'ask'
  assert.equal(resolveAgyPermission(ctx, owner), 'ask')
  delete services.sandboxPolicy; owner.policy = 'never'
  assert.notEqual(resolveAgyPermission(ctx, owner), 'allow-once')
})

test('full access accepts only one-shot ACP options without a prompt; a downgrade applies to the next request', async () => {
  let policy = 'allow-once'; let asked = 0
  const callbacks = { sessionId: 's', isActive: () => true, isOwner: () => true, signal: new AbortController().signal,
    mode: () => policy, ask: () => { asked++ } }
  const request = { sessionId: 's', options: [allow, deny, always], toolCall: { title: 'Read workspace' } }
  assert.deepEqual(await requestPermission(request, callbacks), specific)
  assert.deepEqual(await requestPermission({ ...request, options: [always, deny] }, callbacks), rejected)
  assert.deepEqual(await requestPermission({ ...request, sessionId: 'other' }, callbacks), { outcome: { outcome: 'cancelled' } })
  policy = 'deny'
  assert.deepEqual(await requestPermission(request, callbacks), rejected)
  assert.equal(asked, 0)
  policy = 'ask'
  assert.deepEqual(await requestPermission(request, callbacks), rejected)
  assert.equal(asked, 1)
})

test('switching to a policy that denies requests invalidates a pending human approval', async () => {
  let policy = 'ask'
  const result = await requestPermission({ sessionId: 's', options: [allow, deny], toolCall: { title: 'Read workspace' } }, {
    sessionId: 's', isActive: () => true, isOwner: () => true, signal: new AbortController().signal,
    mode: () => policy,
    ask({ questions: [question] }) { policy = 'deny'; return { answers: [{ id: question.id, selected: [question.intent.approve] }] } },
  })
  assert.deepEqual(result, rejected)
})
