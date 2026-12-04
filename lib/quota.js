const QUOTA_TIMEOUT = 15_000
const STDOUT_LIMIT = 256 * 1024
const EPOCH_ZERO_MS = 0

function cleanText(value, limit) {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, limit)
    : ''
}

function validFraction(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1 ? value : undefined
}

function validResetTime(value) {
  if (typeof value !== 'string' || !value.trim()) return undefined
  const ms = Date.parse(value)
  if (!Number.isFinite(ms) || ms <= EPOCH_ZERO_MS) return undefined
  return new Date(ms).toISOString()
}

function parseGroupModels(description) {
  if (typeof description !== 'string') return []
  const match = /Models within this group:\s*(.+)$/iu.exec(description)
  if (!match) return []
  return match[1].split(',').map((item) => cleanText(item, 160)).filter(Boolean)
}

function inferFamily(groupName, buckets) {
  const text = `${groupName ?? ''} ${(buckets ?? []).map((b) => b?.id ?? '').join(' ')}`.toLowerCase()
  if (/\bgemini\b/.test(text)) return 'gemini'
  if (/\b(claude|gpt|3p)\b/.test(text)) return 'third-party'
  return undefined
}

export function parseUsageQuota(raw) {
  let payload
  try { payload = typeof raw === 'string' ? JSON.parse(raw) : raw } catch { return null }
  const rawGroups = payload?.command?.data?.groups
  if (!Array.isArray(rawGroups)) return null
  const groups = []
  for (const group of rawGroups) {
    if (!group || !Array.isArray(group.buckets)) continue
    const fiveHour = group.buckets.find((bucket) => bucket?.window === '5h')
    const weekly = group.buckets.find((bucket) => bucket?.window === 'weekly')
    const fiveHourFraction = validFraction(fiveHour?.remaining_fraction)
    if (fiveHourFraction === undefined) continue
    const weeklyFraction = validFraction(weekly?.remaining_fraction)
    const name = cleanText(group.name, 120) || 'Antigravity'
    const models = parseGroupModels(group.description)
    const family = inferFamily(name, group.buckets)
    const resetTime = validResetTime(fiveHour?.reset_time)
    const weeklyResetTime = validResetTime(weekly?.reset_time)
    groups.push({
      name,
      ...(family ? { family } : {}),
      models,
      remainingPct: Math.round(fiveHourFraction * 100),
      ...(resetTime ? { resetTime } : {}),
      ...(weeklyFraction !== undefined ? { weeklyPct: Math.round(weeklyFraction * 100) } : {}),
      ...(weeklyResetTime ? { weeklyResetTime } : {}),
    })
  }
  return groups.length ? { updatedAt: Date.now(), groups } : null
}

export function resolveModelQuota(quota, model) {
  if (!quota || !Array.isArray(quota.groups) || !model) return undefined
  const modelName = cleanText(model.name, 160).toLowerCase()
  const modelId = cleanText(model.id, 160).toLowerCase()
  for (const group of quota.groups) {
    if (Array.isArray(group.models) && group.models.some((name) => name.toLowerCase() === modelName)) {
      return {
        remainingPct: group.remainingPct,
        ...(group.resetTime ? { resetTime: group.resetTime } : {}),
        ...(group.weeklyPct !== undefined ? { weeklyPct: group.weeklyPct } : {}),
        ...(group.weeklyResetTime ? { weeklyResetTime: group.weeklyResetTime } : {}),
      }
    }
  }
  const probe = `${modelId} ${modelName}`
  const family = /\b(claude|gpt)\b/.test(probe) ? 'third-party'
    : /\b(gemini|orchestrator)\b/.test(probe) ? 'gemini' : undefined
  if (!family) return undefined
  const matched = quota.groups.find((group) => group.family === family)
  if (!matched) return undefined
  return {
    remainingPct: matched.remainingPct,
    ...(matched.resetTime ? { resetTime: matched.resetTime } : {}),
    ...(matched.weeklyPct !== undefined ? { weeklyPct: matched.weeklyPct } : {}),
    ...(matched.weeklyResetTime ? { weeklyResetTime: matched.weeklyResetTime } : {}),
  }
}

export async function loadQuota(ctx, command, cwd, sourceSignal) {
  const signal = AbortSignal.any([sourceSignal, AbortSignal.timeout(QUOTA_TIMEOUT)])
  signal.throwIfAborted()
  const child = ctx.subprocess.spawn({
    argv: [command, '--print', '/usage', '--output-format', 'json'],
    cwd,
    stdio: { stdin: 'ignore', stdout: 'pipe', stderr: 'ignore' },
    graceMs: 1500,
  })
  const onAbort = () => { try { child.terminate() } catch {} }
  signal.addEventListener('abort', onAbort, { once: true })
  let output = ''
  let overflow = false
  try {
    if (!child.stdout) throw new Error('Quota stdout unavailable')
    child.stdout.on('error', () => {})
    const chunks = new Promise((resolve) => {
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (chunk) => {
        if (overflow) return
        if (output.length + chunk.length > STDOUT_LIMIT) { overflow = true; child.terminate(); return }
        output += chunk
      })
      child.stdout.on('end', resolve)
      child.stdout.on('close', resolve)
    })
    const [exit] = await Promise.all([child.done, chunks])
    signal.throwIfAborted()
    if (overflow || (exit && exit.exitCode !== 0)) return null
    return parseUsageQuota(output)
  } finally {
    signal.removeEventListener('abort', onAbort)
    try { child.terminate() } catch {}
  }
}
