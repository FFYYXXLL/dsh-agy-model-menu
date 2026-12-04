import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseUsageQuota, resolveModelQuota } from '../lib/quota.js'

const sample = {
  conversation_id: '',
  status: 'SUCCESS',
  num_turns: 0,
  command: {
    name: 'usage',
    data: {
      groups: [
        {
          name: 'Gemini Models',
          description: 'Models within this group: Gemini 4 Neon, Gemini 4 Carbon, Orchestrator (Neon)',
          buckets: [
            { id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.9707, reset_time: '2026-12-09T05:38:56Z' },
            { id: 'gemini-5h', window: '5h', remaining_fraction: 0.8829, reset_time: '2026-12-02T10:38:56Z' },
          ],
        },
        {
          name: 'Claude and GPT models',
          description: 'Models within this group: Claude Opus 5.5, Claude Sonnet 5.5',
          buckets: [
            { id: '3p-weekly', window: 'weekly', remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z' },
            { id: '3p-5h', window: '5h', remaining_fraction: 0.18, reset_time: '1970-01-01T00:00:00Z' },
          ],
        },
      ],
    },
  },
}

test('parseUsageQuota extracts 5h and weekly percentages and ignores epoch-zero reset times', () => {
  const parsed = parseUsageQuota(JSON.stringify(sample))
  assert.ok(parsed)
  assert.equal(parsed.groups.length, 2)
  assert.equal(parsed.groups[0].remainingPct, 88)
  assert.equal(parsed.groups[0].weeklyPct, 97)
  assert.equal(parsed.groups[0].resetTime, '2026-12-02T10:38:56.000Z')
  assert.equal(parsed.groups[0].weeklyResetTime, '2026-12-09T05:38:56.000Z')
  assert.equal(parsed.groups[1].remainingPct, 18)
  assert.equal(parsed.groups[1].resetTime, undefined)
  assert.equal(parsed.groups[1].weeklyResetTime, undefined)
  assert.equal(parseUsageQuota('not json'), null)
  assert.equal(parseUsageQuota({}), null)
})

test('resolveModelQuota matches exact model names and falls back to model family', () => {
  const parsed = parseUsageQuota(sample)
  assert.deepEqual(resolveModelQuota(parsed, { id: 'gemini-4-neon', name: 'Gemini 4 Neon' }), {
    remainingPct: 88, resetTime: '2026-12-02T10:38:56.000Z', weeklyPct: 97, weeklyResetTime: '2026-12-09T05:38:56.000Z',
  })
  assert.deepEqual(resolveModelQuota(parsed, { id: 'claude-opus-5-5', name: 'Claude Opus 5.5' }), {
    remainingPct: 18, weeklyPct: 100,
  })
  // Unlisted model in same family still resolves via family fallback
  assert.equal(resolveModelQuota(parsed, { id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen' })?.remainingPct, 88)
  assert.equal(resolveModelQuota(parsed, { id: 'claude-haiku-5', name: 'Claude Haiku 5' })?.remainingPct, 18)
  assert.equal(resolveModelQuota(parsed, { id: 'unknown-model', name: 'Mystery' }), undefined)
})
