import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createActivity } from '../lib/activity.js'

test('replay captured AGY ACP calls, permission requests and duplicate updates', async () => {
  const fixture = await readFile(new URL('./fixtures/agy-activity.jsonl', import.meta.url), 'utf8')
  const activity = createActivity()
  let permissionCount = 0
  for (const { method, params } of fixture.trimEnd().split('\n').map(JSON.parse)) {
    if (method === 'session/request_permission') {
      activity.permission(params)
      assert.equal(activity.snapshot().find(tool => tool.id === params.toolCall.toolCallId).permission, 'awaiting_permission')
      const approval = params.options.find(option => option.kind === 'allow_once')
      activity.permission(params, { outcome: { optionId: approval.optionId } })
      permissionCount++
    } else activity.update(params.update)
  }
  const tools = activity.snapshot()
  assert.equal(permissionCount, 6)
  assert.equal(tools.length, 8)
  assert.equal(activity.active.size, 0)
  assert.equal(tools[0].command, 'ls -la')
  assert.equal(tools[0].description, 'List current directory')
  assert.equal(tools[0].exitCode, 0)
  assert.ok(tools[0].durationMs >= 0)
  assert.equal(tools.at(-1).exitCode, 1)
  assert.deepEqual(tools.filter(tool => tool.name === 'read_file').map(tool => [tool.startLine, tool.endLine]), [[1, 3], [1, 3]])
  assert.deepEqual(tools.find(tool => tool.name === 'write_file').changes, [
    { path: '/replay/result.txt', added: 1, removed: 0, bytes: 11, created: true },
  ])
  const edit = tools.find(tool => tool.name === 'edit_file')
  assert.deepEqual(edit.changes, [{ path: '/replay/result.txt', added: 1, removed: 1 }])
  assert.equal(JSON.parse(edit.content)[0].oldText, 'first line\n')
})

test('concurrent calls, early terminal patch, interruption and reuse of an ID in the next attempt', () => {
  const activity = createActivity()
  activity.update({ toolCallId: 'read', status: 'completed', rawOutput: 'Showing lines 1-2 of 2' })
  activity.update({ toolCallId: 'edit', status: 'in_progress', kind: 'edit' })
  activity.update({ toolCallId: 'read', name: 'read_file', kind: 'read', status: 'pending',
    locations: [{ path: '/tmp/a', line: 8 }] })
  activity.update({ toolCallId: 'edit', content: [{ type: 'diff', path: '/tmp/b', newText: 'proposal\n' }] })
  activity.update({ toolCallId: 'edit', status: 'completed' })
  activity.update({ toolCallId: 'cut', kind: 'execute' })
  activity.permission({ toolCall: { toolCallId: 'cut' } })
  activity.finish('cancelled')
  assert.deepEqual(activity.snapshot().map(tool => tool.status), ['completed', 'completed', 'cancelled'])
  assert.equal(activity.snapshot()[0].name, 'read_file')
  assert.equal(activity.snapshot()[0].paths[0].line, 8)
  assert.equal(activity.snapshot()[1].changes, undefined)
  assert.equal(activity.snapshot()[2].permission, 'withdrawn')
  activity.nextAttempt()
  activity.update({ toolCallId: 'cut', status: 'in_progress' })
  activity.finish('interrupted')
  assert.equal(activity.snapshot().at(-1).id, 'cut')
  assert.equal(activity.snapshot().at(-1).status, 'interrupted')
  assert.equal(activity.snapshot().length, 4)
})

test('long thought-free turn retains call order and bounds raw details', () => {
  const activity = createActivity()
  const input = { Path: '/workspace/src/main.js', large: 'x'.repeat(5000) }
  for (let i = 0; i < 1600; i++) {
    activity.update({ toolCallId: `call-${i}`, kind: 'read', status: 'completed', rawInput: input })
  }
  const records = activity.snapshot()
  assert.equal(records.length, 1600)
  assert.equal(activity.dropped, 0)
  assert.equal(records.at(-1).paths[0].path, input.Path)
  assert.equal(records.at(-1).detailsClipped, true)
  assert.ok(records.reduce((bytes, record) => bytes + (record.input?.length ?? 0), 0) <= 2 * 1024 * 1024)
  assert.equal(activity.snapshot(), records)
})
