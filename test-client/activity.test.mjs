import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

const sources = await Promise.all(['core.js', 'activity.js'].map(file => readFile(new URL(`../client/${file}`, import.meta.url), 'utf8')))
const client = runInNewContext(`${sources.join('\n')}; ({ activityRows, activityGroups, activityTimeline, activityCommand, reuseActivityRecords })`)
const json = value => JSON.parse(JSON.stringify(value))

test('file labels preserve workspace-relative, external and package paths with useful suffixes', () => {
  const long = '/work/a-long-part-of-the-project/path/another-long-directory/receivers/adapters/core.js'
  const external = '/opt/dsh/another/host/core.js'
  const packagePath = '/opt/dsh/node_modules/@scope/pkg/dist/one/two/three/really-long-subfolder/module.ts'
  const labels = client.activityRows([
    { id: 'long', paths: [{ path: long, line: 12 }], kind: 'read' },
    { id: 'outside', locations: [external + ':5'], title: 'File ../../opt/dsh/another/host/core.js', kind: 'read' },
    { id: 'pkg', paths: [{ path: packagePath }], name: 'read_file', kind: 'read' },
  ], '/work')
  assert.match(labels[0].label.primary, /^a-long-part-of-the-project\/…\/.*core\.js$/u)
  assert.equal(labels[0].location.openPath, long)
  assert.equal(labels[0].location.line, 12)
  assert.equal(labels[1].label.primary, 'core.js')
  assert.equal(labels[1].label.secondary, 'host')
  assert.equal(labels[1].location.openPath, external)
  assert.equal(labels[1].location.line, 5)
  assert.match(labels[2].label.primary, /^@scope\/pkg\/…\/.*module\.ts$/u)
  assert.equal(labels[2].fileType, 'TS')
})

test('command rules use only reliably recognized single commands', () => {
  assert.deepEqual(json(client.activityCommand('rg "hello world" src/', '/work')),
    { key: 'grepAt', type: 'grep', query: 'hello world', path: 'src' })
  assert.equal(client.activityCommand('git diff | head').key, undefined)
  assert.equal(client.activityCommand('cat "$(pwd)/file"').key, undefined)
  assert.equal(client.activityCommand('node --check core.js').type, 'verify')
  assert.equal(client.activityCommand('npm run build').type, 'build')
  assert.equal(client.activityCommand('ls -la /opt/dsh-desktop-linux-bin/resources/app/dsh/node_modules/').key, 'dshModules')
})

test('aggregation respects order and excludes active, denied and failed calls', () => {
  const read = (id, rest) => ({ id, kind: 'read', status: 'completed', ...rest })
  const tools = [
    read('r1'), read('r2'), read('r3'),
    { id: 'e1', kind: 'execute', exitCode: 1, status: 'completed', summary: 'The tool output was truncated' },
    read('r4', { permission: 'awaiting_permission', status: 'pending' }),
    read('r5'), read('r6', { permission: 'denied' }), read('r7'),
    { id: 'web-search', name: 'search_web', kind: 'search', status: 'completed', object: 'keyword' },
    { id: 'web', name: 'read_url_content', kind: 'fetch', status: 'in_progress' },
    { id: 'mcp', name: 'mcp__notes__search', kind: 'read', status: 'completed' },
  ]
  const rows = client.activityRows(tools)
  assert.deepEqual(json(rows.slice(-3).map(row => row.type)), ['webSearch', 'fetch', 'mcp'])
  const { groups, completed } = client.activityGroups(rows)
  assert.deepEqual(json(groups.map(group => group.rows.map(row => row.tool.id))),
    [['r1', 'r2', 'r3'], ['e1'], ['r4'], ['r5'], ['r6'], ['r7'], ['web-search'], ['web'], ['mcp']])
  assert.equal(rows[3].failed, true)
  assert.equal(rows[4].permission, true)
  assert.equal(completed, 8)
})

test('live redraw preserves identities for unchanged records and retry records with reused IDs', () => {
  const first = { id: 'same', version: 1 }
  const retry = { id: 'same', key: '[1,"same"]', version: 2 }
  const prior = [first, retry]
  assert.equal(client.reuseActivityRecords(prior, structuredClone(prior)), prior)
  const updated = client.reuseActivityRecords(prior, [{ ...first }, { ...retry, version: 3 }])
  assert.equal(updated[0], first)
  assert.notEqual(updated[1], retry)
})

test('activityTimeline interleaves thoughts with tool slices and falls back to legacy flat thought', () => {
  const read = (id) => ({ id, kind: 'read', status: 'completed' })
  const rows = client.activityRows([read('r1'), read('r2'), read('r3'), { id: 'e1', kind: 'edit', status: 'completed' }])
  const timeline = client.activityTimeline(rows, [
    { id: 'thought-0', text: 'Initial plan', afterTools: 0 },
    { id: 'thought-1', text: 'Mid-turn analysis', afterTools: 3 },
    { id: 'thought-2', text: 'Final check', afterTools: 4 },
  ], 'Initial plan\n\nMid-turn analysis\n\nFinal check')
  assert.equal(timeline.completed, 4)
  assert.equal(timeline.thoughtCount, 3)
  assert.deepEqual(json(timeline.entries.map(entry => entry.kind === 'thought'
    ? ['thought', entry.text]
    : ['tools', entry.groups.map(group => group.rows.map(row => row.tool.id))])), [
    ['thought', 'Initial plan'],
    ['tools', [['r1', 'r2', 'r3']]],
    ['thought', 'Mid-turn analysis'],
    ['tools', [['e1']]],
    ['thought', 'Final check'],
  ])
  const legacy = client.activityTimeline(rows, undefined, 'Legacy flat thought')
  assert.equal(legacy.thoughtCount, 1)
  assert.deepEqual(json(legacy.entries.map(entry => entry.kind)), ['thought', 'tools'])
})
