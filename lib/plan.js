import { redact } from './activity.js'

const statuses = new Set(['pending', 'in_progress', 'completed'])
const terminal = new Set(['completed', 'failed', 'cancelled', 'canceled', 'interrupted'])
const MAX_ITEMS = 128
const MAX_CALLS = 4096

function normalize(entries, field) {
  if (!Array.isArray(entries) || entries.length > MAX_ITEMS) return
  const seen = new Set()
  const todos = []
  for (const entry of entries) {
    const value = entry?.[field]
    if (typeof value !== 'string' || !statuses.has(entry.status)) return
    const content = redact(value).replace(/\s+/gu, ' ').trim().slice(0, 512)
    if (!content) return
    // DSH uses the content for row identity; do not emit duplicate keys.
    if (seen.has(content)) continue
    seen.add(content)
    todos.push({ content, status: entry.status })
  }
  return todos
}

export function createPlanTracker() {
  const calls = new Map()
  let latest
  let revision = 0
  function publish(todos) {
    if (!todos || (latest?.length === todos.length && todos.every((item, i) =>
      item.content === latest[i].content && item.status === latest[i].status))) return
    latest = todos
    revision++
    return todos
  }
  return {
    get revision() { return revision },
    nextAttempt() { calls.clear() },
    update(event) {
      if (event.sessionUpdate === 'plan') return publish(normalize(event.entries, 'content'))
      // AGY currently emits update_steps tool calls in place of ACP plan notifications.
      // A completion can omit its name and arguments, so keep the validated start input.
      const { toolCallId: id, name, status } = event
      if (typeof id !== 'string' || !id.trim() || id.length > 256) return
      const prior = calls.get(id)
      if (prior?.settled || (name !== 'update_steps' && (name != null || !prior))) return
      if (!prior && calls.size >= MAX_CALLS) return
      const input = event.rawInput ?? event.args
      const todos = input == null ? prior?.todos : normalize(input.steps, 'title')
      const settled = terminal.has(status)
      calls.set(id, { todos: settled ? undefined : todos, settled })
      if (status === 'completed') return publish(todos)
    },
  }
}
