import { accessSync, constants, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, extname, isAbsolute, join } from 'node:path'

export const COMMAND = 'agy-chat'
export const COMMAND_DEFINITION = 'agy-model-menu-chat'
export const MIRROR_PREFIX = 'ma-direct-msg-agy-'
export const ACTIVITY_PREFIX = 'agy-activity-v1-'
export const REPLY_PREFIX = 'agy-reply-v1-'
export const FOOTER_PREFIX = 'agy-footer-v1-'
export const PROVIDER = 'agy-model-menu-acp'
export const CATALOG = '/agy-model-menu/catalog'
export const LIVE = '/agy-model-menu/live'
export const CANCEL = '/agy-model-menu/cancel'
export const QUOTA = '/agy-model-menu/quota'
export const SETTINGS = '/agy-model-menu/settings'

export const DEFAULT_SETTINGS = Object.freeze({
  chatTimeoutMin: 60,
  idleTimeoutMin: 5,
  questionTimeoutMin: 15,
  maxRetries: 5,
  retryBaseDelaySec: 1,
  quotaPollActiveSec: 15,
  quotaPollIdleSec: 30,
  quotaCacheTtlSec: 5,
  notifyEnabled: true,
  notifyWhenFocused: false,
})

export class UserError extends Error {}

export function safeId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}(?![\s\S])/u.test(value)
}

export function parseCommand(raw) {
  const usage = '用法：/agy-chat <模型|-> <强度|->，换行后输入消息。'
  const match = typeof raw === 'string' && /^[ \t]*(\S+)[ \t]+(\S+)(?:[ \t]*\r?\n|[ \t]+|$)/.exec(raw)
  if (!match || !match.slice(1).every((id) => id === '-' || safeId(id))) throw new UserError(usage)
  return Object.freeze({
    model: match[1] === '-' ? undefined : match[1],
    effort: match[2] === '-' ? undefined : match[2],
    text: raw.slice(match[0].length),
  })
}

export function workspace(path) {
  try {
    if (typeof path !== 'string' || !isAbsolute(path)) throw new Error()
    const cwd = realpathSync(path)
    accessSync(cwd, constants.X_OK)
    const stat = statSync(cwd, { bigint: true })
    if (!stat.isDirectory()) throw new Error()
    return Object.freeze({ cwd, dev: String(stat.dev), ino: String(stat.ino) })
  } catch {
    throw new UserError('agy 工作目录不存在或不可进入。')
  }
}

export function sameWorkspace(a, b) {
  return a.cwd === b.cwd && a.dev === b.dev && a.ino === b.ino
}

// Search only absolute PATH entries: never run an executable picked from a
// Session's workspace via a relative entry or empty PATH component.
export function findAgy(env = process.env, platform = process.platform) {
  const win = platform === 'win32'
  const mac = platform === 'darwin'
  const installBin = win && env.LOCALAPPDATA
    ? join(env.LOCALAPPDATA, 'agy', 'bin', 'agy')
    : join(homedir(), '.local', 'bin', 'agy')
  const macBins = mac ? [
    '/Applications/Gemini.app/Contents/Helpers/agy',
    join(homedir(), 'Applications', 'Gemini.app', 'Contents', 'Helpers', 'agy'),
    '/Applications/Antigravity.app/Contents/Helpers/agy',
    join(homedir(), 'Applications', 'Antigravity.app', 'Contents', 'Helpers', 'agy'),
    '/Applications/Antigravity.app/Contents/Resources/app/bin/agy',
    join(homedir(), 'Applications', 'Antigravity.app', 'Contents', 'Resources', 'app', 'bin', 'agy'),
    join(homedir(), '.gemini', 'antigravity', 'bin', 'agy'),
    '/opt/homebrew/bin/agy',
    '/usr/local/bin/agy',
  ] : []
  const paths = (env.PATH ?? env.Path ?? '').split(delimiter).map((part) => part.replace(/^"(.*)"$/, '$1'))
  for (const name of [env.AGY_COMMAND, installBin, 'agy', ...macBins]) {
    if (!name) continue
    const extension = extname(name).toLowerCase()
    if (win && extension && extension !== '.exe' && extension !== '.com') continue
    const suffixes = win && !extension ? ['.exe', '.com'] : ['']
    const candidates = isAbsolute(name) ? [name] : /^[\w.-]+$/.test(name) && name !== '.' && name !== '..'
      ? paths.filter(isAbsolute).map((part) => join(part, name)) : []
    for (const candidate of candidates) for (const suffix of suffixes) {
      try {
        const actual = candidate + suffix
        accessSync(actual, constants.X_OK)
        if (statSync(actual).isFile()) return actual
      } catch { /* try the next native binary */ }
    }
  }
}

export function failureReason(error) {
  const message = typeof error?.message === 'string' ? error.message : ''
  if (/authentication required|not logged in|not signed in|auth_required|unauthorized|invalid_grant|sign in|\b401\b/i.test(message)) return 'auth'
  if (error?.name === 'TimeoutError' || /timed out|timeout/i.test(message)) return 'timeout'
  if (error?.code === 'ENOENT' || /enoent|agy executable missing|command not found/i.test(message)) return 'missing'
  return 'unavailable'
}
