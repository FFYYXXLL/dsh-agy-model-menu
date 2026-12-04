import assert from 'node:assert/strict'
import test from 'node:test'
import { createPetBalanceProvider, petTask, petWorkState } from '../lib/pet.js'

test('pet quota preserves real zero, omits unknown windows, and fails without a quota', async () => {
  const input = [{ name: 'Gemini', remainingPct: 0 }, { name: 'Other', remainingPct: 66, weeklyPct: 0 }]
  const provider = createPetBalanceProvider(async () => ({ groups: input }))
  const result = await provider.fetch({ provider: 'agy' })
  assert.equal(result.shape, 'custom')
  assert.equal(result.data.views.length, 2)
  assert.match(JSON.stringify(result.data.views[0]), /5 小时 剩余 0%/)
  assert.doesNotMatch(JSON.stringify(result.data.views[0]), /每周|重置/)
  assert.match(JSON.stringify(result.data.views[1]), /每周 剩余 0%/)
  await assert.rejects(() => createPetBalanceProvider(async () => null).fetch({ provider: 'agy' }), /无法读取/)
})

test('pet status keeps waiting above work and falls back to queue or thinking', () => {
  assert.equal(petWorkState(), 'thinking')
  assert.equal(petWorkState({ tools: [{ status: 'in_progress' }] }), 'working')
  assert.equal(petWorkState({ tools: [{ status: 'pending', permission: 'awaiting_permission' }] }), 'waiting')
  assert.equal(petWorkState({}, 1), 'waiting')
  assert.equal(petTask([{ status: 'pending', content: 'Next' }, { status: 'in_progress', content: 'Now' }]), 'Now')
  assert.equal(petTask([{ status: 'pending', content: 'Next' }]), 'Next')
  assert.equal(petTask([{ status: 'completed', content: 'Done' }]), null)
})
