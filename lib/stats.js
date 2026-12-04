import { z } from 'zod'
import { ACTIVITY_PREFIX, REPLY_PREFIX } from './contract.js'

export const STATS_KEY = 'agyModelMenuStats'
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
const contextSchema = z.object({ used: count, size: count.positive() })
const usageSchema = z.object({
  totalTokens: count,
  inputTokens: count,
  cachedReadTokens: count.optional(),
  cachedWriteTokens: count.optional(),
})
const sampleSchema = z.object({ context: contextSchema.optional(), usage: usageSchema.optional() })
const stateSchema = z.object({
  rounds: count,
  totalTokens: count,
  cacheRead: count,
  cacheInput: count,
  cacheRounds: count,
  context: contextSchema.optional(),
}).nullable()

export function readContext(update) {
  const parsed = contextSchema.safeParse(update)
  return parsed.success ? parsed.data : undefined
}

export function readUsage(value) {
  if (!value || typeof value !== 'object') return undefined
  // ACP allows these two values to be null; absent does not mean zero.
  const parsed = usageSchema.safeParse({
    totalTokens: value.totalTokens,
    inputTokens: value.inputTokens,
    cachedReadTokens: value.cachedReadTokens ?? undefined,
    cachedWriteTokens: value.cachedWriteTokens ?? undefined,
  })
  return parsed.success ? parsed.data : undefined
}

const EMPTY = { rounds: 0, totalTokens: 0, cacheRead: 0, cacheInput: 0, cacheRounds: 0 }
export const agyStatsProjection = {
  key: STATS_KEY, stateVersion: 1, stateSchema,
  init: () => null,
  apply(state, event) {
    const { type, data } = event
    if (type !== 'command/done' || data?.kind !== 'success' || typeof data.commandId !== 'string'
      || !(data.commandId.startsWith(REPLY_PREFIX) || data.commandId.startsWith(ACTIVITY_PREFIX))
      || typeof data.text !== 'string') return state
    let payload
    try { payload = JSON.parse(data.text) } catch { return state }
    if (payload?.v !== 1 || !payload.metrics) return state
    const sample = sampleSchema.safeParse(payload.metrics)
    if (!sample.success || (!sample.data.context && !sample.data.usage)) return state
    const { context, usage } = sample.data
    const next = { ...(state ?? EMPTY), ...(context ? { context } : {}) }
    if (usage) {
      next.rounds++
      next.totalTokens += usage.totalTokens
      // agy reports uncached input separately from its cache reads/writes.
      if (usage.cachedReadTokens !== undefined && usage.cachedWriteTokens !== undefined) {
        next.cacheRounds++
        next.cacheRead += usage.cachedReadTokens
        next.cacheInput += usage.inputTokens + usage.cachedReadTokens + usage.cachedWriteTokens
      }
    }
    return stateSchema.safeParse(next).success ? next : state
  },
  wire: { viewSchema: stateSchema, view: state => state, summary: false },
}
