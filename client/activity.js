const AGY_TOOL_TYPES = {
  read_file: 'read', view_file: 'read', create_file: 'create', write_file: 'write',
  edit_file: 'edit', apply_patch: 'edit', replace_file_content: 'edit', multi_replace_file_content: 'edit',
  delete_file: 'delete', remove_file: 'delete', move_file: 'move',
  find_files: 'find', find_by_name: 'find', glob: 'find', list_directory: 'list', list_dir: 'list',
  grep: 'grep', grep_search: 'grep', search_files: 'grep', search_file_content: 'grep',
  run_command: 'execute', command_status: 'execute', bash: 'execute', terminal: 'execute',
  search_web: 'webSearch', web_search: 'webSearch', read_url_content: 'fetch',
  browse_web: 'fetch', browser_subagent: 'fetch', web_fetch: 'fetch',
  todo_write: 'plan', update_plan: 'plan', task_plan: 'plan', update_steps: 'plan',
}

const AGY_FILE_TYPES = {
  js: 'JS', jsx: 'JSX', mjs: 'JS', cjs: 'JS', ts: 'TS', tsx: 'TSX', mts: 'TS', cts: 'TS',
  py: 'PY', json: '{}', jsonc: '{}', md: 'MD', mdx: 'MD', yaml: 'YML', yml: 'YML',
  toml: 'CFG', ini: 'CFG', conf: 'CFG', env: 'CFG', sh: 'SH',
}

function activityPath(path, cwd) {
  const normalize = value => value.replaceAll('\\', '/')
  const absolute = value => /^(?:[A-Za-z]:\/|\/)/u.test(value)
  const original = normalize(path)
  const root = typeof cwd === 'string' && absolute(normalize(cwd)) ? normalize(cwd) : ''
  const joined = !absolute(original) && root ? `${root}/${original}` : original
  const prefix = /^([A-Za-z]:\/|\/\/[^/]+\/[^/]+\/|\/)/u.exec(joined)?.[0] ?? ''
  const parts = []
  for (const part of joined.slice(prefix.length).split('/')) {
    if (!part || part === '.') continue
    if (part === '..' && parts.length && parts.at(-1) !== '..') parts.pop()
    else if (part !== '..' || !prefix) parts.push(part)
  }
  return prefix + parts.join('/')
}

function activityLocations(tool, cwd) {
  const locations = Array.isArray(tool.paths) && tool.paths.length ? tool.paths
    : Array.isArray(tool.locations) ? tool.locations.map(parseLocation).filter(Boolean) : []
  const legacyPath = /^File\s+(.+)$/u.exec(tool.title ?? '')?.[1]
  const base = tool.toolCwd ? activityPath(tool.toolCwd, cwd) : cwd
  return (locations.length ? locations : legacyPath ? [{ path: legacyPath }] : [])
    .filter(location => typeof location?.path === 'string' && location.path)
    .map(({ path, line }) => {
      const full = activityPath(path, base)
      const anchored = /^(?:[A-Za-z]:[/\\]|[/\\])/u.test(path) || !base ? path
        : base.replace(/[/\\]$/u, '') + (base.includes('\\') && !base.includes('/') ? '\\' : '/') + path
      return { path, full, line: line ?? tool.startLine, openPath: anchored }
    })
}

function compactActivityPath(parts, max = 58) {
  const last = parts.at(-1) ?? ''
  const filename = last.length > max ? last.slice(0, 18) + '…' + last.slice(-34) : last
  if (filename !== last) parts = [...parts.slice(0, -1), filename]
  if (parts.join('/').length <= max || parts.length === 1) return parts.join('/')
  const tail = [parts.at(-1)]
  const head = parts.slice(0, parts[0]?.startsWith('@') && parts.length > 3 ? 2 : 1)
  for (let i = parts.length - 2; i > head.length; i--) {
    if ([...head, '…', parts[i], ...tail].join('/').length > max) break
    tail.unshift(parts[i])
  }
  if (head.length + tail.length === parts.length) return [...head, ...tail].join('/')
  return [...head, '…', ...tail].join('/')
}

function activityPathLabels(locations, cwd) {
  const byName = new Map()
  for (const { full } of locations) {
    const name = full.split('/').at(-1)
    if (!byName.has(name)) byName.set(name, new Set())
    byName.get(name).add(full)
  }
  const labels = new Map()
  const root = cwd ? activityPath(cwd).replace(/\/$/u, '') + '/' : ''
  for (const names of byName.values()) {
    // Count reversed suffixes once, so repeated filenames in long transcripts
    // do not require a pairwise comparison.
    const counts = new Map()
    for (const full of names) {
      const parts = full.split('/')
      let suffix = ''
      while (parts.length) {
        suffix = '/' + parts.pop() + suffix
        counts.set(suffix, (counts.get(suffix) ?? 0) + 1)
      }
    }
    for (const full of names) {
      const segments = full.split('/').filter(part => part && part !== '..')
      const modules = segments.lastIndexOf('node_modules')
      const pkg = modules >= 0 ? segments.slice(modules + 1) : []
      const inside = root && full.startsWith(root)
      const basename = segments.at(-1) || full || '.'
      const shortName = compactActivityPath([basename])
      const primary = pkg.length ? compactActivityPath(pkg) : inside
        ? compactActivityPath(full.slice(root.length).split('/')) : shortName
      let secondary = !inside && !pkg.length ? segments.at(-2) ?? '' : ''
      if (names.size > 1) {
        const reverse = full.split('/')
        let suffix = ''
        do { suffix = '/' + reverse.pop() + suffix } while (reverse.length && counts.get(suffix) > 1)
        const distinct = suffix.slice(1)
        if (!primary.endsWith(distinct)) secondary = distinct.slice(0, -basename.length).replace(/\/$/u, '') || secondary
        // Compacted workspace/package paths can coincide even when their original suffixes differ.
        if (primary === shortName && distinct !== basename) secondary = distinct.slice(0, -basename.length).replace(/\/$/u, '')
      }
      labels.set(full, { primary, secondary, basename, shortName })
    }
  }
  return labels
}

// Display-only parsing. Refuse shell expansion, pipelines, redirects and
// substitutions so a description of the first command never hides the rest.
function activityCommand(command, cwd) {
  if (!command) return {}
  const tokens = []
  let consumed = 0
  const rx = /\s+|'[^'\r\n]*'|"[^"`$\\\r\n]*"|[^\s'"|&;<>()`$\\]+/gu
  for (const match of command.matchAll(rx)) {
    if (match.index !== consumed) return {}
    consumed += match[0].length
    if (!match[0].trim()) {
      if (/[\r\n]/u.test(match[0])) return {}
      continue
    }
    tokens.push(match[0].replace(/^(['"])(.*)\1$/u, '$2'))
  }
  if (consumed !== command.length) return {}
  const [cmd, ...args] = tokens
  const short = path => path && (activityPathLabels([{ full: activityPath(path, cwd) }], cwd).values().next().value?.primary || path)
  if (cmd === 'git' && args[0] === 'diff') return { key: 'gitDiff', type: 'review' }
  if (cmd === 'node' && args.length === 2 && args[0] === '--check') return { key: 'check', type: 'verify', path: short(args[1]) }
  if (['npm', 'pnpm', 'yarn', 'bun'].includes(cmd) && (args.join(' ') === 'run build' || (cmd !== 'npm' && args.join(' ') === 'build'))) {
    return { key: 'build', type: 'build' }
  }
  if (cmd === 'pwd' && !args.length) return { key: 'pwd', type: 'list' }
  if (cmd === 'ls' && args.every(arg => !arg.startsWith('-') || /^-[laAhLtrSd1F]+$/u.test(arg))) {
    const paths = args.filter(arg => !arg.startsWith('-'))
    if (paths.length <= 1) {
      if (/\/dsh-desktop[^/]*\/.*\/node_modules\/?$/u.test(paths[0] ?? '')) return { key: 'dshModules', type: 'list' }
      return { key: paths.length ? 'ls' : 'lsHere', type: 'list', path: short(paths[0]) }
    }
  }
  if (cmd === 'cat' && args.length === 1 && !args[0].startsWith('-')) return { key: 'cat', type: 'read', path: short(args[0]) }
  if (['rg', 'grep'].includes(cmd)) {
    if (cmd === 'rg' && args.length === 1 && args[0] === '--files') return { key: 'files', type: 'find' }
    const rest = args.filter(arg => !/^-[niwFv]+$/u.test(arg))
    if (rest.length >= 1 && rest.length <= 2 && rest.every(arg => !arg.startsWith('-'))) {
      return { key: rest.length === 2 ? 'grepAt' : 'grepHere', type: 'grep', query: rest[0], path: short(rest[1]) }
    }
  }
  return {}
}

function activityRows(tools, cwd) {
  const rows = tools.filter(tool => tool && typeof tool.id === 'string')
    .map(tool => ({ tool, locations: activityLocations(tool, cwd) }))
  const labels = activityPathLabels(rows.flatMap(row => row.locations), cwd)
  for (const row of rows) {
    const { tool, locations } = row
    const name = tool.name ?? ''
    const command = tool.command ?? (tool.kind === 'execute' ? tool.title : undefined)
    const commandInfo = activityCommand(command, tool.toolCwd ?? cwd)
    const type = (name.startsWith('mcp__') || /^mcp[.:/]/u.test(name)) ? 'mcp'
      : tool.kind === 'execute' && commandInfo.type ? commandInfo.type
        : AGY_TOOL_TYPES[name] ?? (['read', 'edit', 'delete', 'move', 'search', 'fetch', 'execute', 'think', 'plan', 'switch_mode'].includes(tool.kind)
          ? tool.kind : 'other')
    row.type = type === 'write' && tool.changes?.every(change => change.created) && tool.changes.length ? 'create' : type
    row.command = command
    row.commandInfo = commandInfo
    row.detail = toolDetail(tool)
    row.location = locations[0]
    row.label = row.location && labels.get(row.location.full)
    row.fileType = row.label && AGY_FILE_TYPES[row.label.basename.split('.').at(-1).toLowerCase()]
    row.failed = tool.status === 'failed' || (row.detail.exitCode !== undefined && row.detail.exitCode !== 0)
    row.permission = tool.permission === 'awaiting_permission'
    row.success = tool.status === 'completed' && !row.failed && !row.permission
    row.groupable = row.success && !['plan', 'think', 'switch_mode', 'delete', 'move', 'other'].includes(row.type)
      && !['denied', 'withdrawn'].includes(tool.permission)
  }
  return rows
}

function activityGroups(rows) {
  const groups = []
  let completed = 0
  for (const row of rows) {
    if (row.success && row.tool.source !== 'plan') completed++
    const last = groups.at(-1)
    if (row.groupable && last?.type === row.type) last.rows.push(row)
    else groups.push({ id: row.tool.key ?? row.tool.id, type: row.groupable ? row.type : undefined, rows: [row] })
  }
  return { groups, completed }
}


function normalizeThoughts(rawThoughts, fallbackThought, toolCount) {
  const maxIndex = Math.max(0, Number.isSafeInteger(toolCount) ? toolCount : 0)
  if (Array.isArray(rawThoughts) && rawThoughts.length) {
    const items = []
    for (let i = 0; i < rawThoughts.length; i++) {
      const entry = rawThoughts[i]
      if (!entry || typeof entry.text !== 'string' || !entry.text.trim()) continue
      const pos = Number.isSafeInteger(entry.afterTools) && entry.afterTools >= 0
        ? Math.min(entry.afterTools, maxIndex) : 0
      items.push({
        id: typeof entry.id === 'string' && entry.id ? entry.id : `thought-${i}`,
        text: entry.text,
        afterTools: pos,
        order: i,
      })
    }
    items.sort((a, b) => a.afterTools - b.afterTools || a.order - b.order)
    return items.map(({ id, text, afterTools }) => ({ id, text, afterTools }))
  }
  if (typeof fallbackThought === 'string' && fallbackThought.trim()) {
    return [{ id: 'thought-0', text: fallbackThought, afterTools: 0 }]
  }
  return []
}

function activityTimeline(rows, rawThoughts, fallbackThought) {
  const thoughts = normalizeThoughts(rawThoughts, fallbackThought, rows.length)
  if (!thoughts.length) {
    const { groups, completed } = activityGroups(rows)
    return {
      entries: groups.length ? [{ kind: 'tools', id: `tools-0`, groups }] : [],
      completed,
      thoughtCount: 0,
    }
  }
  const entries = []
  let completed = 0
  let cursor = 0
  const pushTools = (slice, startIndex) => {
    if (!slice.length) return
    const { groups, completed: count } = activityGroups(slice)
    completed += count
    if (groups.length) entries.push({ kind: 'tools', id: `tools-${startIndex}`, groups })
  }
  for (let i = 0; i < thoughts.length; i++) {
    const item = thoughts[i]
    if (item.afterTools > cursor) {
      pushTools(rows.slice(cursor, item.afterTools), cursor)
      cursor = item.afterTools
    }
    entries.push({ kind: 'thought', id: item.id, text: item.text, index: i, afterTools: item.afterTools })
  }
  if (cursor < rows.length) pushTools(rows.slice(cursor), cursor)
  return { entries, completed, thoughtCount: thoughts.length }
}


function reuseActivityRecords(previous, current) {
  const byId = new Map(previous.map(record => [record.key ?? record.id, record]))
  const next = current.map(record => {
    const cached = byId.get(record.key ?? record.id)
    return cached && Number.isSafeInteger(record.version) && cached.version === record.version ? cached : record
  })
  return previous.length === next.length && next.every((record, i) => record === previous[i]) ? previous : next
}
