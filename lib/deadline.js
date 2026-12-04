import { performance } from 'node:perf_hooks'

// Count active execution against the turn budget, not time the user spends
// looking at a native question. Each question has its own bounded wait.
export function executionDeadline(ms) {
  const controller = new AbortController()
  let remaining = ms
  let startedAt
  let timer
  let closed = false
  const stop = () => {
    clearTimeout(timer)
    timer = undefined
  }
  const start = () => {
    if (closed || controller.signal.aborted) return
    if (remaining <= 0) { controller.abort(); return }
    startedAt = performance.now()
    timer = setTimeout(() => { timer = undefined; controller.abort() }, remaining)
    timer.unref()
  }
  start()
  return {
    signal: controller.signal,
    pause() {
      if (closed || timer === undefined) return () => {}
      stop()
      remaining -= performance.now() - startedAt
      let resumed = false
      return () => { if (!resumed) { resumed = true; start() } }
    },
    close() { closed = true; stop() },
  }
}

// Resettable inactivity timer for one active prompt attempt.
// Paused while waiting for human input (question form or permission approval).
export function idleWatch(ms, onTimeout) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) {
    return { touch() {}, pause() { return () => {} }, stop() {} }
  }
  let timer
  let paused = 0
  let stopped = false
  const clear = () => { clearTimeout(timer); timer = undefined }
  const arm = () => {
    clear()
    if (stopped || paused > 0) return
    timer = setTimeout(() => {
      timer = undefined
      if (!stopped && paused === 0) onTimeout()
    }, ms)
    timer.unref()
  }
  arm()
  return {
    touch() { if (!stopped && paused === 0) arm() },
    pause() {
      paused++
      clear()
      let resumed = false
      return () => {
        if (resumed) return
        resumed = true
        paused = Math.max(0, paused - 1)
        if (paused === 0) arm()
      }
    },
    stop() { stopped = true; clear() },
  }
}
