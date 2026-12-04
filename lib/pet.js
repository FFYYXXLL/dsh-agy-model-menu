export function createPetBalanceProvider(fetchQuota, active) {
  return {
    id: 'agy', active,
    async fetch({ provider }) {
      const quota = await fetchQuota()
      const groups = quota?.groups?.filter(group => Number.isFinite(group.remainingPct) && group.remainingPct >= 0 && group.remainingPct <= 100)
      if (!groups?.length) throw new Error('无法读取 Antigravity 额度；请检查 agy 登录状态。')
      const views = groups.slice(0, 4).map(group => {
        const reset = Date.parse(group.resetTime)
        const weeklyReset = Date.parse(group.weeklyResetTime)
        const window = (name, pct, at) => ({ tag: 'div', children: [
          { tag: 'span', text: `${name} 剩余 ${pct}%` },
          ...(Number.isFinite(at) ? [{ tag: 'div', text: `重置：${new Date(at).toLocaleString('zh-CN', { hour12: false })}` }] : []),
        ] })
        return { tag: 'div', children: [
          { tag: 'strong', text: `AGY · ${group.name}` },
          window('5 小时', group.remainingPct, reset),
          ...(group.weeklyPct === undefined ? [] : [window('每周', group.weeklyPct, weeklyReset)]),
        ] }
      })
      return { ok: true, provider, shape: 'custom', data: { views } }
    },
  }
}

export function petTask(todos) {
  return (todos.findLast(item => item.status === 'in_progress') ?? todos.find(item => item.status === 'pending'))?.content ?? null
}

export function petWorkState(progress = {}, waiting = 0) {
  if (waiting || progress.tools?.some(tool => tool.permission === 'awaiting_permission')) return 'waiting'
  if (progress.tools?.some(tool => tool.status === 'pending' || tool.status === 'in_progress')) return 'working'
  return 'thinking'
}
