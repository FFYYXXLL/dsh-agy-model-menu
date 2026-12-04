import { randomUUID } from 'node:crypto'

const CANCELLED = Object.freeze({ outcome: Object.freeze({ outcome: 'cancelled' }) })
const selected = (option) => ({ outcome: { outcome: 'selected', optionId: option.optionId } })

function permissionDetail(call) {
  // Include the action carriers together. Refuse rather than truncating an
  // executable command, diff, or nested raw input the approver cannot see.
  if (!call || typeof call.title !== 'string' || !call.title.trim()) return
  const facts = {
    title: call.title, kind: call.kind,
    locations: call.locations, rawInput: call.rawInput, content: call.content,
  }
  const detail = JSON.stringify(facts, null, 2)
  if (detail.length > 3600 || /[\u202a-\u202e\u2066-\u2069]/u.test(detail)) return
  return detail
}

// Read the current session policy for each ACP request, never a global UI setting.
// The native Auto preset also uses `never` internally but is not full access.
export function resolveAgyPermission(ctx, session) {
  try {
    const name = ctx.get('permissionPresets')?.current(session)
    if (name === 'auto') return 'ask'
    const approval = ctx.get('approval')
    const policy = approval?.overrideOf(session) ?? approval?.config?.policy ?? 'ask'
    const sandbox = ctx.get('sandboxPolicy')?.resolve({ session })?.mode
    if (policy === 'never') return sandbox === 'danger-full-access' ? 'allow-once' : 'deny'
  } catch { /* absent or not ready: never auto-approve */ }
  return 'ask'
}

export async function requestPermission(params, { sessionId, isActive, isOwner, signal, ask, mode = () => 'ask' }) {
  if (!isActive() || params?.sessionId !== sessionId || !isOwner() || signal.aborted) return CANCELLED
  const choices = Array.isArray(params.options) ? params.options : []
  // An ambiguous or malformed option ID could select a different action.
  if (choices.some((choice) => typeof choice?.optionId !== 'string' || !choice.optionId)
    || new Set(choices.map((choice) => choice.optionId)).size !== choices.length) return CANCELLED
  const allowed = choices.find((choice) => choice.kind === 'allow_once')
  const rejected = choices.find((choice) => choice.kind === 'reject_once')
  const deny = rejected ? selected(rejected) : CANCELLED
  if (!allowed) return deny
  const policy = mode()
  if (policy === 'allow-once') return selected(allowed)
  if (policy === 'deny' || !ask) return deny
  const detail = permissionDetail(params.toolCall)
  if (!detail) return deny
  const id = `agy-permission-${randomUUID()}`
  const approve = '本次允许'
  const reject = '拒绝'
  const approvalSignal = AbortSignal.any([signal, AbortSignal.timeout(120_000)])
  let onAbort
  try {
    const answer = await Promise.race([
      new Promise((resolve) => {
        onAbort = () => resolve(undefined)
        approvalSignal.addEventListener('abort', onAbort, { once: true })
      }),
      Promise.resolve().then(() => ask({ signal: approvalSignal, questions: [{
        id, question: '允许 agy 执行此操作吗？', detail,
        options: [{ label: approve }, { label: reject }],
        intent: { kind: 'approval', approve, reject, subject: { name: 'agy' } },
      }] })),
    ])
    if (!isActive() || !isOwner() || signal.aborted) return CANCELLED
    if (mode() === 'deny') return deny
    const entry = Array.isArray(answer?.answers) && answer.answers.length === 1 ? answer.answers[0] : undefined
    if (!approvalSignal.aborted && entry?.id === id && entry.custom === undefined
      && Array.isArray(entry.selected) && entry.selected.length === 1 && entry.selected[0] === approve) return selected(allowed)
    return deny
  } catch {
    return signal.aborted ? CANCELLED : deny
  } finally {
    if (onAbort) approvalSignal.removeEventListener('abort', onAbort)
  }
}
