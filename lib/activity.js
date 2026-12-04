// ACP display snapshots are persisted in DSH's session log. Keep bounded,
// redacted diagnostic copies here, while the original request goes to ACP.
const DETAIL_LIMIT = 32 * 1024
const ROUND_DETAIL_LIMIT = 2 * 1024 * 1024
const MAX_TOOLS = 4096
const terminal = new Set(['completed', 'failed', 'cancelled', 'interrupted'])
const known = new Set(['pending', 'in_progress', ...terminal])
const privateKey = /^(?:secret|password|passphrase|authorization|credential[s]?|cookie[s]?|(?:api|private|access)[_-]?key|(?:access|refresh|auth)[_-]?token)$/iu

const strip = value => value.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\|$)|\x1b\[[0-?]*[ -/]*[@-~]/gu, '')
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, '')
  .replace(/\r\n?/gu, '\n')

export function redact(value) {
  return strip(value)
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gu, '[REDACTED KEY]')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/giu, '$1 [REDACTED]')
    .replace(/\b(?:sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{16,})\b/gu, '[REDACTED]')
    .replace(/(\b(?:API[_-]?KEY|(?:ACCESS|AUTH|REFRESH)[_-]?TOKEN|PASSWORD|SECRET)\s*=\s*)(?:"[^"]*"|'[^']*'|[^\s;&]+)/giu, '$1[REDACTED]')
}

const inline = value => typeof value === 'string' ? redact(value).replace(/\s+/gu, ' ').trim() : ''
const limit = (value, size) => value.length <= size ? value : value.slice(0, size - 1) + '…'
const integer = value => Number.isSafeInteger(value) && value >= 0 ? value : undefined
const string = (...values) => values.find(value => typeof value === 'string' && value.trim())
const rawText = value => typeof value === 'string' ? value : typeof value?.output === 'string' ? value.output : undefined

function diagnostic(value, size) {
  if (value == null || size < 1) return {}
  const raw = typeof value === 'string' ? redact(value) : JSON.stringify(value, (key, data) => {
    if (privateKey.test(key)) return '[REDACTED]'
    return typeof data === 'string' ? redact(data) : data
  }, 2)
  return { text: limit(raw, size), clipped: raw.length > size }
}

function readPaths(locations, input, diffs, kind, name) {
  const paths = new Map()
  const add = (path, line) => {
    if (typeof path !== 'string' || !path.trim() || path.length > 8192 || paths.has(path) || paths.size >= 32) return
    paths.set(path, { path, ...(integer(line) >= 1 ? { line } : {}) })
  }
  if (Array.isArray(locations)) for (const location of locations) add(location?.path, location?.line)
  for (const diff of diffs) add(diff.path)
  if (['read', 'edit', 'delete', 'move', 'search'].includes(kind) || /(?:file|directory|dir|grep|glob)/iu.test(name)) {
    add(string(input?.Path, input?.filePath, input?.file_path, input?.path, input?.DirectoryPath))
  }
  return [...paths.values()]
}

function diffCounts(oldText, newText) {
  if (oldText === newText) return { added: 0, removed: 0 }
  if (oldText.length + newText.length > 256 * 1024) return
  const lines = value => value ? value.replace(/\r\n/gu, '\n').replace(/\n$/u, '').split('\n') : []
  const a = lines(oldText), b = lines(newText)
  let start = 0, endA = a.length, endB = b.length
  while (start < endA && start < endB && a[start] === b[start]) start++
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB-- }
  if (endA === endB && endA === start) return
  if ((endA - start) * (endB - start) > 350_000) return
  const row = new Uint32Array(endB - start + 1)
  for (let i = start; i < endA; i++) {
    let diagonal = 0
    for (let j = 1; j < row.length; j++) {
      const prev = row[j]
      row[j] = a[i] === b[start + j - 1] ? diagonal + 1 : Math.max(prev, row[j - 1])
      diagonal = prev
    }
  }
  const unchanged = row[row.length - 1]
  return { added: endB - start - unchanged, removed: endA - start - unchanged }
}

export function createActivity() {
  const records = new Map()
  const omitted = new Set()
  const active = new Set()
  let attempt = 0
  let detailUsed = 0
  let revision = 0
  let cachedRevision = -1
  let cached
  const store = (key, record) => { records.set(key, { ...record, version: ++revision }) }
  const keyFor = id => JSON.stringify([attempt, id])

  function update(event, initial = event?.sessionUpdate === 'tool_call') {
    const rawId = event?.toolCallId
    if (typeof rawId !== 'string' || !rawId.trim() || rawId.length > 256) return false
    const key = keyFor(rawId)
    const old = records.get(key)
    const incoming = event.status === 'canceled' ? 'cancelled' : event.status
    const stale = terminal.has(old?.status) && known.has(incoming) && incoming !== old.status
    if (stale) {
      if (terminal.has(incoming)) return false
      // A terminal patch may arrive before the start record. Backfill identity
      // and target information without replacing its result or reopening it.
      event = {
        toolCallId: rawId, kind: old.kind === 'other' ? event.kind : undefined,
        name: old.name ? undefined : event.name, title: old.title === 'Tool' ? event.title : undefined,
        locations: old.paths?.length ? undefined : event.locations,
        rawInput: old.input ? undefined : event.rawInput ?? event.args,
        description: old.description ? undefined : event.description,
      }
    }
    const status = !stale && known.has(incoming) ? incoming : old?.status ?? (initial ? 'in_progress' : 'pending')
    if (terminal.has(status)) active.delete(key)
    else if (active.size < MAX_TOOLS) active.add(key)
    if (!old && records.size >= MAX_TOOLS) {
      omitted.add(key)
      return true
    }

    const kind = inline(event.kind) || old?.kind || 'other'
    const name = inline(event.name) || old?.name || ''
    const title = limit(inline(event.title) || old?.title || name || 'Tool', 512)
    const input = event.rawInput ?? event.args
    const output = event.rawOutput
    const wireContent = Array.isArray(event.content) ? event.content : undefined
    const diffItems = wireContent?.filter(item => item?.type === 'diff' && typeof item.path === 'string'
      && typeof item.newText === 'string' && (item.oldText == null || typeof item.oldText === 'string')) ?? []
    const pathList = readPaths(event.locations, input, diffItems, kind, name)
    const previous = old ?? {}
    const mergedPaths = new Map(previous.paths?.map(path => [path.path, path]))
    for (const location of pathList) {
      if (location.line || !mergedPaths.has(location.path)) mergedPaths.set(location.path, location)
    }
    const paths = pathList.length ? [...mergedPaths.values()].slice(0, 32) : previous.paths
    const textContent = wireContent?.filter(item => item?.type === 'content' && item.content?.type === 'text')
      .map(item => item.content.text).filter(value => typeof value === 'string').join('\n')
    const result = rawText(output) ?? (textContent || undefined)
    const command = string(input?.CommandLine, input?.command, input?.cmd)
    const description = string(event.description, input?.toolSummary, input?.description)
    const object = string(input?.Query, input?.query, input?.SearchQuery, input?.Pattern, input?.pattern, input?.URL, input?.url)
    const toolCwd = string(input?.Cwd, input?.cwd, input?.workingDirectory, input?.WorkingDirectory)
    const envelope = kind === 'execute' && /^Created At:\s+(\S+)\s+Completed At:\s+(\S+)\s+Command exited with code (-?\d+)\./u.exec(result ?? '')
    const elapsed = envelope ? Date.parse(envelope[2]) - Date.parse(envelope[1]) : undefined
    const exitCode = output?.exit_code ?? output?.exitCode ?? (envelope ? Number(envelope[3]) : undefined)
    const lines = name === 'read_file' && /^Showing lines (\d+)-(\d+) of \d+\b/u.exec(result ?? old?.summary ?? '')
    const startLine = lines ? integer(Number(lines[1])) : integer(output?.startLine)
    const endLine = lines ? integer(Number(lines[2])) : integer(output?.endLine)
    const bytes = integer(output?.sizeBytes ?? output?.fileSizeBytes)
    const count = integer(output?.resultCount ?? output?.matchCount)
    const durationMs = integer(output?.durationMs ?? event.durationMs ?? elapsed)
    const error = string(output?.error?.message, output?.error, event.error?.message, event.error)
    const firstFailureLine = status === 'failed' ? result?.split(/\r?\n/u, 1)[0] : undefined
    const displayedError = error ?? (firstFailureLine && !/\b(?:output|result)\b.{0,80}\btruncat/iu.test(firstFailureLine) ? firstFailureLine : undefined)
    const isSettledDiff = incoming === 'completed' && status === 'completed'
    const changes = isSettledDiff && diffItems.length ? diffItems.map(item => {
      const counts = diffCounts(item.oldText ?? '', item.newText ?? '')
      const size = item.oldText == null || ['write_file', 'create_file'].includes(name)
        ? Buffer.byteLength(item.newText) : undefined
      return { path: item.path, ...counts, ...(item.oldText == null ? { created: true } : {}), ...(size !== undefined ? { bytes: size } : {}) }
    }) : undefined

    const record = {
      ...previous, id: rawId, ...(attempt ? { key } : {}), title, kind, status, ...(name ? { name } : {}),
      ...(paths?.length ? { paths, locations: paths.map(p => p.line ? `${p.path}:${p.line}` : p.path) } : {}),
      ...(command ? { command: limit(redact(command), DETAIL_LIMIT) } : {}),
      ...(description ? { description: limit(inline(description), 512) } : {}),
      ...(object ? { object: limit(inline(object), 240) } : {}),
      ...(toolCwd ? { toolCwd } : {}),
      ...(Number.isSafeInteger(exitCode) ? { exitCode } : {}),
      ...(startLine > 0 ? { startLine } : {}), ...(endLine >= startLine ? { endLine } : {}),
      ...(bytes !== undefined ? { bytes } : {}), ...(count !== undefined ? { count } : {}),
      ...(durationMs !== undefined ? { durationMs } : {}),
      ...(displayedError ? { error: limit(inline(displayedError), 180) } : {}),
      ...(changes?.length ? { changes } : {}),
      ...((textContent || result) ? { summary: limit(redact(textContent || result).trimEnd(), 400) } : {}),
    }
    const fields = {
      input, output,
      content: wireContent?.length === 1 && textContent && textContent === result ? undefined : wireContent,
      rawTitle: typeof event.title === 'string' && redact(event.title) !== title ? event.title : undefined,
    }
    if (result && output === undefined) fields.output = result
    for (const [field, value] of Object.entries(fields)) {
      if (value == null || (field === 'content' && !value.length)) continue
      const currentSize = previous[field]?.length ?? 0
      const available = Math.min(DETAIL_LIMIT, ROUND_DETAIL_LIMIT - detailUsed + currentSize)
      const next = diagnostic(value, available)
      if (next.text !== undefined) {
        record[field] = next.text
        detailUsed += next.text.length - currentSize
      }
      if (!next.text || next.clipped) record.detailsClipped = true
    }
    store(key, record)
    return true
  }

  return {
    active, update,
    get size() { return records.size + omitted.size },
    get dropped() { return omitted.size },
    nextAttempt() { attempt++ },
    snapshot() {
      if (cachedRevision !== revision) {
        cachedRevision = revision
        cached = [...records.values()]
      }
      return cached
    },
    finish(status) {
      for (const key of active) {
        const record = records.get(key)
        if (record && !terminal.has(record.status)) store(key, {
          ...record, status, ...(record.permission === 'awaiting_permission' ? { permission: 'withdrawn' } : {}),
        })
      }
      active.clear()
    },
    permission(event, result) {
      const id = event?.toolCall?.toolCallId
      if (!result || !records.has(keyFor(id))) update(event?.toolCall)
      const key = keyFor(id)
      const record = records.get(key)
      if (!record) return
      const selected = event.options?.find(option => option.optionId === result?.outcome?.optionId)?.kind
      const permission = !result ? 'awaiting_permission' : selected?.startsWith('allow') ? 'allowed'
        : selected?.startsWith('reject') ? 'denied' : 'withdrawn'
      store(key, { ...record, permission })
    },
  }
}
