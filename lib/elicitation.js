import { randomUUID } from 'node:crypto'

const CANCEL = Object.freeze({ action: 'cancel' })
const DECLINE = Object.freeze({ action: 'decline' })
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const control = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u
const safeText = (value, limit) => typeof value === 'string' && value.length <= limit && !control.test(value) && value.trim() !== ''
const validBound = value => value == null || (Number.isSafeInteger(value) && value >= 0)
const validRange = (min, max) => validBound(min) && validBound(max) && (min == null || max == null || min <= max)

function optionsOf(constants, titled) {
  if (constants == null && titled == null) return undefined
  if (constants != null && !Array.isArray(constants) || titled != null && !Array.isArray(titled)) return null
  if (constants != null && titled != null) return null
  const rows = titled ?? constants.map(value => ({ const: value, title: value }))
  if (rows.length < 1 || rows.length > 24) return null
  const values = new Set(), labels = new Set(), options = []
  for (const row of rows) {
    if (!safeText(row?.const, 512) || !safeText(row.title, 512) || values.has(row.const) || labels.has(row.title)
      || (row.description != null && row.description !== '' && !safeText(row.description, 1200))) return null
    values.add(row.const); labels.add(row.title)
    options.push({ value: row.const, label: row.title, ...(row.description ? { description: row.description } : {}) })
  }
  return options
}

function isPlainWriteInField(field) {
  return record(field)
    && field.type === 'string'
    && field.enum == null && field.oneOf == null
    && field.format == null && field.pattern == null
    && validRange(field.minLength, field.maxLength)
    && (field.title == null || field.title === '' || safeText(field.title, 1024))
    && (field.description == null || field.description === '' || safeText(field.description, 2400))
}

function formOf(params) {
  const schema = params?.requestedSchema
  if (params?.mode !== 'form' || params.requestId != null || !safeText(params.message, 3600)
    || !record(schema) || (schema.type != null && schema.type !== 'object') || !record(schema.properties)) return null
  const fields = Object.entries(schema.properties)
  const required = schema.required ?? []
  if (!fields.length || fields.length > 32 || !Array.isArray(required)
    || required.some(key => !Object.hasOwn(schema.properties, key))) return null

  // AGY's built-in ask_question emits paired `<key>` + `<key>_other` fields so
  // the user can answer a choice question with free text (or alongside multi-select).
  const writeInByKey = new Map()
  const consumed = new Set()
  for (const [key, field] of fields) {
    if (!record(field)) continue
    const isChoice = field.type === 'array'
      || (field.type === 'string' && (field.enum != null || field.oneOf != null))
    if (!isChoice) continue
    const otherKey = `${key}_other`
    if (otherKey === key || !Object.hasOwn(schema.properties, otherKey) || required.includes(otherKey)) continue
    const otherField = schema.properties[otherKey]
    if (!isPlainWriteInField(otherField)) continue
    writeInByKey.set(key, { key: otherKey, field: otherField })
    consumed.add(otherKey)
  }

  const form = []
  for (const [key, field] of fields) {
    if (consumed.has(key)) continue
    if (!safeText(key, 128) || !record(field)
      || (field.title != null && field.title !== '' && !safeText(field.title, 1024))
      || (field.description != null && field.description !== '' && !safeText(field.description, 2400))) return null
    const multi = field.type === 'array'
    let options
    if (multi) {
      if (!record(field.items) || (field.items.type != null && field.items.type !== 'string')
        || !validRange(field.minItems, field.maxItems)) return null
      options = optionsOf(field.items.enum, field.items.anyOf)
      if (!options) return null
    } else if (field.type === 'string') {
      if (field.format != null || field.pattern != null || !validRange(field.minLength, field.maxLength)) return null
      options = optionsOf(field.enum, field.oneOf)
      if (options === null) return null
    } else if (field.type === 'boolean') {
      options = [{ label: '是 / Yes', value: true }, { label: '否 / No', value: false }]
    } else return null
    const hasTitle = typeof field.title === 'string' && field.title !== ''
    const heading = hasTitle ? field.title : key
    form.push({
      key, field, options, multi, hasTitle,
      required: required.includes(key),
      writeIn: writeInByKey.get(key),
      question: {
        id: `agy-question-${randomUUID()}`,
        question: heading,
        ...(field.description ? { detail: field.description } : {}),
        ...(options ? { options: options.map(({ label, description }) => ({ label, ...(description ? { description } : {}) })) } : {}),
        ...(multi ? { multiSelect: true } : {}),
      },
    })
  }
  if (!form.length || form.length > 16) return null
  if (form.length === 1 && !form[0].hasTitle) form[0].question.question = params.message
  else if (params.message !== form[0].question.question) form[0].question.header = params.message
  return form
}

// The DSH question waterfall is user-only; never supply defaults or turn an
// unsupported/abandoned form into approval. Only emit fields explicitly answered.
export async function requestElicitation(params, { sessionId, isActive, isOwner, signal, ask, onQuestion }) {
  const active = () => typeof sessionId === 'string' && params?.sessionId === sessionId && isActive() && isOwner() && !signal.aborted
  if (!active()) return CANCEL
  const form = formOf(params)
  if (!form || typeof ask !== 'function') return DECLINE
  let onAbort
  try {
    onQuestion?.()
    const aborted = new Promise((_, reject) => {
      if (signal.aborted) { reject(signal.reason); return }
      onAbort = () => reject(signal.reason)
      signal.addEventListener('abort', onAbort, { once: true })
    })
    aborted.catch(() => {})
    const result = await Promise.race([
      Promise.resolve().then(() => ask({ signal, questions: form.map(item => item.question) })),
      aborted,
    ])
    if (!active()) return CANCEL
    const answers = result?.answers
    if (!Array.isArray(answers) || answers.length !== form.length || new Set(answers.map(answer => answer?.id)).size !== answers.length) return DECLINE
    const content = []
    for (const { key, field, options, multi, required, writeIn, question } of form) {
      const answer = answers.find(item => item?.id === question.id)
      if (!answer || !Array.isArray(answer.selected) || new Set(answer.selected).size !== answer.selected.length) return DECLINE
      const custom = answer.custom
      if (custom != null && custom !== '' && !safeText(custom, 8192)) return DECLINE
      const hasCustom = typeof custom === 'string' && custom !== ''
      const hasSelected = answer.selected.length > 0
      if (!hasSelected && !hasCustom) {
        if (required) return DECLINE
        continue
      }
      if (options) {
        if (hasCustom) {
          if (!writeIn) return DECLINE
          if (!multi && hasSelected) return DECLINE
          if (custom.length < (writeIn.field.minLength ?? 0) || custom.length > (writeIn.field.maxLength ?? Infinity)) return DECLINE
        }
        if (hasSelected) {
          if (!multi && answer.selected.length !== 1) return DECLINE
          const selected = answer.selected.map(label => options.find(option => option.label === label))
          if (selected.some(value => value === undefined)) return DECLINE
          if (multi) {
            if (selected.length < (field.minItems ?? 0) || selected.length > (field.maxItems ?? Infinity)) return DECLINE
            content.push([key, selected.map(option => option.value)])
          } else {
            const value = selected[0].value
            if (typeof value === 'string' && (value.length < (field.minLength ?? 0) || value.length > (field.maxLength ?? Infinity))) return DECLINE
            content.push([key, value])
          }
        } else if (required) {
          return DECLINE
        }
        if (hasCustom) content.push([writeIn.key, custom])
      } else {
        if (hasSelected || !hasCustom || custom.length < (field.minLength ?? 0) || custom.length > (field.maxLength ?? Infinity)) return DECLINE
        content.push([key, custom])
      }
    }
    return content.length ? { action: 'accept', content: Object.fromEntries(content) } : DECLINE
  } catch (error) {
    return !active() || ['ASK_ABORTED', 'ASK_CANCELLED'].includes(error?.code) ? CANCEL : DECLINE
  } finally {
    if (onAbort) signal.removeEventListener('abort', onAbort)
  }
}
