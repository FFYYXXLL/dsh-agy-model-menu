const h = React.createElement
const { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, useId } = React
const DICT = {
  zh: {
    'reply.finished': '已完成，用时 {duration}', 'reply.seconds': '{n}秒', 'reply.minutes': '{n}分', 'reply.hours': '{n}小时',
    'reply.copy': '复制回复', 'reply.copied': '已复制回复', 'reply.copyError': '无法复制回复',
    'reply.share': '分享回复文本', 'reply.shareCopy': '已复制回复文本，可粘贴分享', 'reply.shareError': '无法分享回复',
    'reply.helpful': '有帮助（仅保存在此设备）', 'reply.unhelpful': '没帮助（仅保存在此设备）',
    'reply.ratingSaved': '评价已保存在此设备', 'reply.ratingRemoved': '已撤回本地评价',
    'reply.ratingError': '无法保存本地评价', 'reply.usage': '用量 {tokens} tok', 'reply.usageExact': '本轮 AGY 上报 {tokens} tok', 'reply.actions': '回复操作',
    'type.permission': '权限请求',
    'type.read': '读取',
    'type.create': '创建',
    'type.write': '写入',
    'type.edit': '编辑',
    'type.delete': '删除',
    'type.move': '移动',
    'type.search': '搜索',
    'type.find': '查找文件',
    'type.grep': '搜索文件内容',
    'type.list': '浏览目录',
    'type.execute': '运行命令',
    'type.build': '构建',
    'type.review': '检查变更',
    'type.verify': '验证',
    'type.webSearch': '网页搜索',
    'type.fetch': '浏览网页',
    'type.think': '思考',
    'type.plan': '更新任务清单',
    'type.mcp': 'MCP',
    'type.switch_mode': '切换模式',
    'type.other': '工具',
    'tool.awaiting_permission': '等待权限确认',
    'tool.allowed': '已允许',
    'tool.denied': '权限已拒绝',
    'tool.withdrawn': '权限请求已撤回',
    'tool.cancelled': '已取消',
    'tool.interrupted': '已中断',
    'tool.originalTitle': '原始标题',
    'tool.input': '原始参数',
    'tool.content': 'ACP 内容',
    'tool.count': '{value} 条结果',
    'tool.detailsClipped': '详细数据超出本轮保留上限，已截断。',
    'tool.copyPath': '复制路径',
    'tool.copied': '已复制',
    'tool.copyDiff': '复制差异',
    'tool.expandDiff': '展开其余 {value} 行',
    'tool.wrap': '自动换行',
    'tool.unwrap': '关闭换行',
    'tool.collapseDiff': '折叠差异',
    'activity.run': '{kind} · {value} 次',
    'activity.completed': '执行活动 · 已完成 {value} 次工具调用',
    'action.gitDiff': '检查代码变更',
    'action.check': '检查 {path} 语法',
    'action.build': '构建项目',
    'action.dshModules': '查看 DSH 客户端模块目录',
    'action.pwd': '查看当前工作目录',
    'action.ls': '查看 {path} 目录',
    'action.lsHere': '查看当前目录',
    'action.cat': '读取 {path}',
    'action.files': '查找文件',
    'action.grepAt': '在 {path} 中搜索 {query}',
    'action.grepHere': '在当前目录中搜索 {query}',
    model: '模型', effort: '推理强度', default: '提供方默认', search: '搜索模型', clear: '清除搜索', back: '返回',
    loading: '正在加载原生模型…', agyLoading: '正在加载 Antigravity…', empty: '没有可选模型', noResults: '没有匹配的模型',
    retry: '重试', loadError: '原生模型目录加载失败', agyError: 'Antigravity 模型目录不可用',
    inUse: '会话正在另一个窗口中使用，暂时无法切换模型。', selectError: '无法切换模型', account: 'DeepSeek 账号',
    retired: '该模型未出现在当前目录；保留上次选择。', nativeReturn: '切回当前 DSH 模型', busy: '请等待当前提交结束。',
    'route.hint': '发给 Antigravity',
    'route.slash': '未识别的 DSH 斜杠命令，消息未发送。', 'route.inactive': 'Antigravity 路由未激活；请选择模型后再发送。', 'route.empty': '请输入消息或添加附件。',
    'route.failed': 'Antigravity 命令未成功；草稿已保留。',
    auth: '请检查 agy 原生登录', missing: '未找到 agy', timeout: '操作超时', refresh: '刷新 Antigravity 目录',
    'activity.running': 'Antigravity 正在处理…', 'activity.retrying': 'Antigravity 正在重试 ({attempt}/{max})…', 'activity.thinking': '思考过程', 'activity.tools': '工具活动', 'activity.cancel': '取消',
    'activity.aborted': '已取消', 'activity.error': '执行失败', 'activity.unconfirmed': '退出未确认',
    'activity.maxTokens': '达到长度上限', 'activity.refusal': '已拒绝', 'activity.moreTools': '其余工具活动已省略',
    'tool.pending': '等待中', 'tool.in_progress': '执行中', 'tool.completed': '完成', 'tool.failed': '失败',
    'tool.command': '执行操作', 'tool.locations': '位置', 'tool.output': '输出', 'tool.noOutput': '未返回输出',
    'tool.exit': '退出码 {value}', 'tool.duration': '{value} 秒',
    'quota.details': '剩余额度', 'quota.window5h': '5 小时额度', 'quota.window7d': '7 天额度',
    'quota.remaining': '剩余 {value}%', 'quota.resetAt': '重置：{value}', 'quota.resetUnknown': '重置时间未提供',
    'quota.threshold': '已达到额度预警阈值',
    'notify.completed': '对话完成', 'notify.error': '生成失败',
    'notify.truncated': '输出被截断', 'notify.truncatedBody': '已达到输出 token 上限',
    'notify.refused': '请求被拒绝',
    'settings.nav': 'Antigravity', 'settings.title': 'Antigravity 插件设置',
    'settings.subtitle': '配置 Antigravity ACP 对话超时、自动重试、额度刷新频率和桌面通知，保存后立即生效。',
    'settings.group.timeouts': '执行与超时',
    'settings.group.retry': '自动重试',
    'settings.group.quota': '额度刷新',
    'settings.group.notify': '系统通知',
    'settings.chatTimeoutMin': '单轮总超时（分钟）',
    'settings.chatTimeoutMinHint': '单次对话允许的最长活跃执行时间（5–240 分钟，等待提问/审批不计入）。',
    'settings.idleTimeoutMin': '无进展空闲超时（分钟）',
    'settings.idleTimeoutMinHint': '无任何输出或思考进展时判定卡死并触发重试（0–60，0 为关闭；工具执行中自动暂停）。',
    'settings.questionTimeoutMin': '提问卡等待上限（分钟）',
    'settings.questionTimeoutMinHint': '等待用户作答原生提问卡的最长时间（1–60 分钟）。',
    'settings.maxRetries': '自动重试上限（次）',
    'settings.maxRetriesHint': '临时网络/API 报错或空闲卡死时最多自动续跑次数（0–10，0 为关闭）。',
    'settings.retryBaseDelaySec': '重试退避基础间隔（秒）',
    'settings.retryBaseDelaySecHint': '重试前的线性退避基础时长（0–30 秒）。',
    'settings.quotaPollActiveSec': '对话中额度刷新间隔（秒）',
    'settings.quotaPollActiveSecHint': 'AGY 回复进行中定时查询额度的间隔（5–300 秒）。',
    'settings.quotaPollIdleSec': '空闲时额度刷新间隔（秒）',
    'settings.quotaPollIdleSecHint': '停留在 AGY 模型时后台查询额度的间隔（0–600 秒，0 为关闭空闲轮询）。',
    'settings.quotaCacheTtlSec': 'Host 额度缓存时长（秒）',
    'settings.quotaCacheTtlSecHint': '非强制查询复用缓存结果的时长（1–60 秒）。',
    'settings.notifyEnabled': '启用完成/失败系统通知',
    'settings.notifyEnabledHint': 'AGY 会话完成、截断或报错时发送操作系统通知（用户手动取消不通知）。',
    'settings.notifyWhenFocused': '窗口在前台聚焦时也通知',
    'settings.notifyWhenFocusedHint': '关闭时仅在 DSH 窗口未聚焦或隐藏时弹出提醒。',
    'settings.notifyPerm': '系统通知权限',
    'settings.notifyPermGranted': '已授权', 'settings.notifyPermDenied': '已拒绝（请在系统/浏览器设置中开启）',
    'settings.notifyPermDefault': '未授权', 'settings.notifyPermUnsupported': '当前环境不支持',
    'settings.notifyRequest': '申请权限', 'settings.notifyTest': '发送测试通知',
    'settings.notifyTestTitle': 'Antigravity 测试通知', 'settings.notifyTestBody': '系统通知已就绪。',
    'settings.save': '保存设置', 'settings.saving': '保存中…', 'settings.discard': '撤销更改',
    'settings.resetDefaults': '恢复默认', 'settings.saved': '已保存并立即生效',
    'settings.invalidRange': '请输入 {min} 到 {max} 之间的整数',
    'stats.rounds': '{value} 轮', 'stats.tokens': '{value} tok', 'stats.cache': '缓存命中 {value}%',
    'stats.sample': 'Antigravity 已上报的用量（{rounds} 轮、{tokens} tok，不含旧记录及失败的尝试）',
    'stats.cacheSample': '缓存命中 {value}%（{rounds} 轮提供了缓存数据）',
    'stats.context': 'Antigravity 最近上报的上下文：{used} / {size} tok（{percent}%）',
    'stats.contextLabel': '上下文 {value}%',
    'stats.details': 'Antigravity 用量', 'stats.cacheShort': '缓存 {value}%', 'stats.usage': '会话累计',
    'stats.pinHint': '点击固定详情', 'stats.pinned': '已固定 · 再点关闭',
    'stats.warning': '上下文偏高', 'stats.critical': '上下文接近上限',
    'stats.cacheSplit': '缓存读取 {read} / 已统计输入 {input} tok',
  },
  en: {
    'reply.finished': 'Completed in {duration}', 'reply.seconds': '{n}s', 'reply.minutes': '{n}m ', 'reply.hours': '{n}h ',
    'reply.copy': 'Copy reply', 'reply.copied': 'Reply copied', 'reply.copyError': 'Could not copy reply',
    'reply.share': 'Share reply text', 'reply.shareCopy': 'Reply copied for sharing', 'reply.shareError': 'Could not share reply',
    'reply.helpful': 'Helpful (saved on this device only)', 'reply.unhelpful': 'Not helpful (saved on this device only)',
    'reply.ratingSaved': 'Rating saved on this device', 'reply.ratingRemoved': 'Local rating removed',
    'reply.ratingError': 'Could not save the local rating', 'reply.usage': 'Usage {tokens} tok', 'reply.usageExact': 'AGY reported {tokens} tok for this reply', 'reply.actions': 'Reply actions',
    'type.permission': 'Approval',
    'type.read': 'Read',
    'type.create': 'Create',
    'type.write': 'Write',
    'type.edit': 'Edit',
    'type.delete': 'Delete',
    'type.move': 'Move',
    'type.search': 'Search',
    'type.find': 'Find files',
    'type.grep': 'Search files',
    'type.list': 'Browse directory',
    'type.execute': 'Run command',
    'type.build': 'Build',
    'type.review': 'Review changes',
    'type.verify': 'Verify',
    'type.webSearch': 'Web search',
    'type.fetch': 'Browse web',
    'type.think': 'Think',
    'type.plan': 'Update checklist',
    'type.mcp': 'MCP',
    'type.switch_mode': 'Switch mode',
    'type.other': 'Tool',
    'tool.awaiting_permission': 'Awaiting approval',
    'tool.allowed': 'Permission granted',
    'tool.denied': 'Permission denied',
    'tool.withdrawn': 'Permission withdrawn',
    'tool.cancelled': 'Cancelled',
    'tool.interrupted': 'Interrupted',
    'tool.originalTitle': 'Original title',
    'tool.input': 'Raw input',
    'tool.content': 'ACP content',
    'tool.count': '{value} results',
    'tool.detailsClipped': 'Details exceeded the retention limit for this turn and were truncated.',
    'tool.copyPath': 'Copy path',
    'tool.copied': 'Copied',
    'tool.copyDiff': 'Copy diff',
    'tool.expandDiff': 'Show {value} more lines',
    'tool.wrap': 'Wrap lines',
    'tool.unwrap': 'Unwrap lines',
    'tool.collapseDiff': 'Collapse diff',
    'activity.run': '{kind} · {value} calls',
    'activity.completed': 'Tool activity · {value} completed calls',
    'action.gitDiff': 'Inspect code changes',
    'action.check': 'Check {path} syntax',
    'action.build': 'Build the project',
    'action.dshModules': 'List the DSH client module directory',
    'action.pwd': 'Show the working directory',
    'action.ls': 'List {path}',
    'action.lsHere': 'List the current directory',
    'action.cat': 'Read {path}',
    'action.files': 'Find files',
    'action.grepAt': 'Search {path} for {query}',
    'action.grepHere': 'Search the current directory for {query}',
    model: 'Model', effort: 'Reasoning effort', default: 'Provider default', search: 'Search models', clear: 'Clear search', back: 'Back',
    loading: 'Loading native models…', agyLoading: 'Loading Antigravity…', empty: 'No models available', noResults: 'No matching models',
    retry: 'Retry', loadError: 'Native model catalog failed to load', agyError: 'Antigravity model catalog is unavailable',
    inUse: 'This session is in use in another window. Try again later.', selectError: 'Could not switch models', account: 'DeepSeek Account',
    retired: 'This model is not in the current catalog. The previous selection is retained.', nativeReturn: 'Switch back to current DSH model', busy: 'Wait for the current submission to finish.',
    'route.hint': 'Send to Antigravity',
    'route.slash': 'Unrecognized DSH slash command. Nothing was sent.', 'route.inactive': 'Antigravity is not active. Choose a model before sending.', 'route.empty': 'Enter a message or add an attachment.',
    'route.failed': 'The Antigravity command did not succeed. Your draft was kept.',
    auth: 'Check agy sign-in', missing: 'agy not found', timeout: 'Operation timed out', refresh: 'Refresh Antigravity catalog',
    'activity.running': 'Antigravity is working…', 'activity.retrying': 'Antigravity is retrying ({attempt}/{max})…', 'activity.thinking': 'Thinking', 'activity.tools': 'Tool activity', 'activity.cancel': 'Cancel',
    'activity.aborted': 'Cancelled', 'activity.error': 'Failed', 'activity.unconfirmed': 'Exit unconfirmed',
    'activity.maxTokens': 'Max tokens reached', 'activity.refusal': 'Refused', 'activity.moreTools': 'Additional tool calls omitted',
    'tool.pending': 'Pending', 'tool.in_progress': 'Running', 'tool.completed': 'Done', 'tool.failed': 'Failed',
    'tool.command': 'Execution', 'tool.locations': 'Locations', 'tool.output': 'Output', 'tool.noOutput': 'No output returned',
    'tool.exit': 'Exit code {value}', 'tool.duration': '{value} s',
    'quota.details': 'Remaining quota', 'quota.window5h': '5-hour quota', 'quota.window7d': '7-day quota',
    'quota.remaining': '{value}% remaining', 'quota.resetAt': 'Resets: {value}', 'quota.resetUnknown': 'Reset time not provided',
    'quota.threshold': 'Quota warning threshold reached',
    'notify.completed': 'Reply completed', 'notify.error': 'Generation failed',
    'notify.truncated': 'Output truncated', 'notify.truncatedBody': 'Reached output token limit',
    'notify.refused': 'Request refused',
    'settings.nav': 'Antigravity', 'settings.title': 'Antigravity Settings',
    'settings.subtitle': 'Configure Antigravity ACP timeouts, auto-retry, quota polling, and desktop notifications. Changes take effect immediately.',
    'settings.group.timeouts': 'Execution & Timeouts',
    'settings.group.retry': 'Auto Retry',
    'settings.group.quota': 'Quota Refresh',
    'settings.group.notify': 'System Notifications',
    'settings.chatTimeoutMin': 'Turn total timeout (min)',
    'settings.chatTimeoutMinHint': 'Maximum active execution time per turn (5–240 min; paused while waiting on user prompts).',
    'settings.idleTimeoutMin': 'Inactivity stall timeout (min)',
    'settings.idleTimeoutMinHint': 'Treat silent stall as retryable after N minutes with no updates (0–60; 0 disables; paused during tool execution).',
    'settings.questionTimeoutMin': 'Question card wait limit (min)',
    'settings.questionTimeoutMinHint': 'Maximum time to wait for an answer on a native question card (1–60 min).',
    'settings.maxRetries': 'Max auto-retries',
    'settings.maxRetriesHint': 'Maximum automatic continuation retries on transient errors or stalls (0–10; 0 disables).',
    'settings.retryBaseDelaySec': 'Retry base backoff (sec)',
    'settings.retryBaseDelaySecHint': 'Base linear backoff delay before each retry (0–30 sec).',
    'settings.quotaPollActiveSec': 'Active quota poll interval (sec)',
    'settings.quotaPollActiveSecHint': 'Quota refresh interval while an AGY turn is running (5–300 sec).',
    'settings.quotaPollIdleSec': 'Idle quota poll interval (sec)',
    'settings.quotaPollIdleSecHint': 'Background quota refresh interval while idle on AGY (0–600 sec; 0 disables idle polling).',
    'settings.quotaCacheTtlSec': 'Host quota cache TTL (sec)',
    'settings.quotaCacheTtlSecHint': 'How long non-forced quota queries reuse cached results (1–60 sec).',
    'settings.notifyEnabled': 'Enable completion/error notifications',
    'settings.notifyEnabledHint': 'Send an OS notification when an AGY turn completes, truncates, or fails (skips manual cancel).',
    'settings.notifyWhenFocused': 'Notify even when DSH is focused',
    'settings.notifyWhenFocusedHint': 'When off, only notifies while DSH is unfocused or hidden.',
    'settings.notifyPerm': 'Notification permission',
    'settings.notifyPermGranted': 'Granted', 'settings.notifyPermDenied': 'Blocked (enable in OS/browser settings)',
    'settings.notifyPermDefault': 'Not requested', 'settings.notifyPermUnsupported': 'Unsupported in this environment',
    'settings.notifyRequest': 'Request permission', 'settings.notifyTest': 'Send test',
    'settings.notifyTestTitle': 'Antigravity Test Notification', 'settings.notifyTestBody': 'Desktop notifications are ready.',
    'settings.save': 'Save', 'settings.saving': 'Saving…', 'settings.discard': 'Discard',
    'settings.resetDefaults': 'Reset defaults', 'settings.saved': 'Saved and applied',
    'settings.invalidRange': 'Enter an integer between {min} and {max}',
    'stats.rounds': '{value} turns', 'stats.tokens': '{value} tok', 'stats.cache': 'Cache hit {value}%',
    'stats.sample': 'Antigravity reported usage ({rounds} turns, {tokens} tok; excludes older history and failed attempts)',
    'stats.cacheSample': 'Cache hit {value}% ({rounds} turns reported cache data)',
    'stats.context': 'Antigravity last reported context: {used} / {size} tok ({percent}%)',
    'stats.contextLabel': 'Context {value}%',
    'stats.details': 'Antigravity usage', 'stats.cacheShort': 'Cache {value}%', 'stats.usage': 'Session totals',
    'stats.pinHint': 'Click to pin details', 'stats.pinned': 'Pinned · click again to close',
    'stats.warning': 'High context usage', 'stats.critical': 'Context near limit',
    'stats.cacheSplit': '{read} cache-read / {input} reported input tok',
  },
}

const Chevron = ({ direction = 'down' }) => h('svg', { width: 12, height: 12, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
  h('path', { d: direction === 'right' ? 'm6 3 5 5-5 5' : direction === 'left' ? 'm10 3-5 5 5 5' : 'm3 6 5 5 5-5', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }))
const ModelIcon = () => h('svg', { className: 'agym-icon', width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
  h('path', { d: 'm8 1.5 6 3.2v6.6l-6 3.2-6-3.2V4.7L8 1.5Zm-6 3.2L8 8l6-3.3M8 8v6.5', stroke: 'currentColor', strokeWidth: 1.25, strokeLinejoin: 'round' }))

function formatReset(resetTime, t) {
  if (!resetTime) return t('quota.resetUnknown')
  try {
    const locale = typeof document !== 'undefined' ? (document.documentElement?.lang || undefined) : undefined
    const value = new Date(resetTime).toLocaleString(locale, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    return t('quota.resetAt').replace('{value}', value)
  } catch {
    return t('quota.resetUnknown')
  }
}

function AgyComposerQuota({ route, liveStore, catalog, quota, settings, t }) {
  const selected = useSyncExternalStore(route.subscribe, route.getSnapshot)
  const live = useSyncExternalStore(liveStore.subscribe, liveStore.getSnapshot)
  const acp = useSyncExternalStore(catalog.store.subscribe, catalog.store.getSnapshot)
  const liveQuota = useSyncExternalStore(quota.store.subscribe, quota.store.getSnapshot)
  const prefs = useSyncExternalStore(settings.store.subscribe, settings.store.getSnapshot)
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState(null)
  const trigger = useRef(null), panel = useRef(null), pinned = useRef(false), dismissTimer = useRef(null)
  const id = useId()
  const marker = useRef(null)
  const active = Boolean(selected)
  const running = Boolean(live)

  const currentModel = useMemo(() => {
    if (!selected) return null
    for (const group of acp.groups) {
      const found = group.models.find(m => m.id === selected.model)
      if (found) return found
    }
    return { id: selected.model, name: selected.modelLabel ?? selected.model }
  }, [selected, acp.groups])
  const currentQuota = active && currentModel ? resolveQuotaFromState(liveQuota, currentModel) : undefined
  const visible = open && active && Boolean(currentQuota)

  const enter = () => { clearTimeout(dismissTimer.current); setOpen(true); void quota.load(false) }
  const leave = () => { clearTimeout(dismissTimer.current); if (!pinned.current) dismissTimer.current = setTimeout(() => setOpen(false), 150) }
  const dismiss = () => { clearTimeout(dismissTimer.current); pinned.current = false; setOpen(false) }

  useEffect(() => () => clearTimeout(dismissTimer.current), [])
  useEffect(() => { dismiss() }, [selected?.model, active])
  useEffect(() => {
    if (!active) return undefined
    if (acp.status === 'idle') void catalog.load()
    void settings.load(false)
    const refresh = (force = false) => {
      if (document.visibilityState === 'hidden') return
      void quota.load(force)
    }
    refresh(false)
    const intervalSec = running ? prefs.quotaPollActiveSec : prefs.quotaPollIdleSec
    const timer = intervalSec > 0 ? setInterval(() => refresh(true), intervalSec * 1000) : null
    const onVisibility = () => { if (document.visibilityState !== 'hidden') refresh(false) }
    const onFocus = () => refresh(false)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onFocus)
    return () => {
      if (timer !== null) clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', onFocus)
    }
  }, [active, running, prefs.quotaPollActiveSec, prefs.quotaPollIdleSec, selected?.model, acp.status, catalog, quota, settings])

  useLayoutEffect(() => {
    if (!visible) { setPosition(null); return undefined }
    const place = () => {
      const anchor = trigger.current?.getBoundingClientRect()
      const pop = panel.current?.getBoundingClientRect()
      if (!anchor || !pop) return
      const margin = 12, gap = 8
      const above = anchor.top - pop.height - gap
      const top = above >= margin ? above : Math.min(window.innerHeight - pop.height - margin, anchor.bottom + gap)
      const left = Math.max(margin, Math.min(window.innerWidth - pop.width - margin, anchor.left + anchor.width / 2 - pop.width / 2))
      setPosition({ top: Math.max(margin, top), left })
    }
    const outside = event => {
      if (!trigger.current?.contains(event.target) && !panel.current?.contains(event.target)) dismiss()
    }
    const escape = event => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      dismiss()
      trigger.current?.focus()
    }
    place()
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [visible, currentQuota?.remainingPct, currentQuota?.weeklyPct])

  // Hide the Codex quota while this composer routes to Antigravity. Both live in
  // conversation.input.right; mark the nearest ancestor that also holds the
  // model seat so the rule stays scoped to this composer only.
  useLayoutEffect(() => {
    if (!active) return undefined
    let node = marker.current?.parentElement
    while (node && node !== document.body && !node.querySelector('.agym-anchor')) node = node.parentElement
    if (!node || node === document.body) return undefined
    node.setAttribute(HIDE_ATTR, 'true')
    return () => node.removeAttribute(HIDE_ATTR)
  }, [active, Boolean(currentQuota)])

  if (!active) return null
  if (!currentQuota) return h('span', { ref: marker, hidden: true, 'aria-hidden': true })
  const warning = currentQuota.remainingPct <= 20 || (currentQuota.weeklyPct !== undefined && currentQuota.weeklyPct <= 20)
  const parts = [`${t('quota.window5h')}: ${t('quota.remaining').replace('{value}', String(currentQuota.remainingPct))}`]
  if (currentQuota.weeklyPct !== undefined) {
    parts.push(`${t('quota.window7d')}: ${t('quota.remaining').replace('{value}', String(currentQuota.weeklyPct))}`)
  }
  const ariaLabel = `${t('quota.details')}: ${parts.join('; ')}${warning ? `; ${t('quota.threshold')}` : ''}`
  const popover = visible && h('section', {
    ref: panel, id, role: 'dialog', 'aria-label': t('quota.details'),
    className: 'agym-quota-popover', tabIndex: -1,
    onMouseEnter: enter, onMouseLeave: leave,
    style: position ? { ...position, visibility: 'visible' } : { top: 0, left: 0, visibility: 'hidden' },
  },
    h('div', { className: 'agym-quota-detail' },
      h('div', null,
        h('span', null, t('quota.window5h')),
        h('strong', null, t('quota.remaining').replace('{value}', String(currentQuota.remainingPct))),
        h('span', { className: 'agym-quota-reset' }, formatReset(currentQuota.resetTime, t)),
      ),
    ),
    currentQuota.weeklyPct !== undefined && h('div', { className: 'agym-quota-detail' },
      h('div', null,
        h('span', null, t('quota.window7d')),
        h('strong', null, t('quota.remaining').replace('{value}', String(currentQuota.weeklyPct))),
        h('span', { className: 'agym-quota-reset' }, formatReset(currentQuota.weeklyResetTime, t)),
      ),
    ),
  )

  return h(React.Fragment, null,
    h('button', {
      ref: node => { trigger.current = node; marker.current = node }, type: 'button', className: 'agym-composer-quota',
      'data-warning': warning ? 'true' : undefined,
      'aria-label': ariaLabel, 'aria-haspopup': 'dialog', 'aria-expanded': visible,
      'aria-controls': visible ? id : undefined,
      onMouseEnter: enter, onMouseLeave: leave,
      onClick: () => {
        clearTimeout(dismissTimer.current)
        if (pinned.current) dismiss()
        else { pinned.current = true; setOpen(true); requestAnimationFrame(() => panel.current?.focus()) }
      },
    },
      h('span', { className: 'agym-quota-window' },
        h('span', null, '5h'),
        h('span', null, `${currentQuota.remainingPct}%`),
      ),
    ),
    popover && createPortal(popover, document.body),
  )
}

function BadgeName({ model, resolveText }) {
  const badge = model?.badge
  let text
  if (badge) {
    try { text = resolveText(badge.text) } catch {}
  }
  return h(React.Fragment, null,
    h('span', { className: 'agym-name' }, model?.name),
    text ? h('small', { className: 'agym-badge', 'data-tone': badge.tone }, text) : null)
}

function ModelSeat({ directory, route, catalog, quota, resolveText, setRoute, binding, connection, input, locked, t }) {
  const native = useSyncExternalStore(fn => directory.store.subscribe(fn), () => directory.store.getSnapshot())
  const acp = useSyncExternalStore(catalog.store.subscribe, catalog.store.getSnapshot)
  const selected = useSyncExternalStore(route.subscribe, route.getSnapshot)
  const phase = useSyncExternalStore(fn => input.state.subscribe(fn), () => input.state.getSnapshot().phase)
  const [pane, setPane] = useState(null)
  const [query, setQuery] = useState('')
  const [highlight, setHighlight] = useState(null)
  const [selectionError, setSelectionError] = useState('')
  const [localPending, setLocalPending] = useState(false)
  const [placement, setPlacement] = useState(null)
  const trigger = useRef(null), menu = useRef(null), search = useRef(null)
  const refs = useRef(new Map()), focusIntent = useRef(null), activity = useRef(null), alive = useRef(false)
  const id = useId()
  const groups = useMemo(() => groupsOf(native.groups, acp.groups, g => g.id === 'deepseek-account' ? t('account') : g.name), [native.groups, acp.groups, t])
  const allRows = useMemo(() => groups.flatMap(group => group.rows), [groups])
  const currentNative = allRows.find(row => row.kind === 'native' && sameNative(native.current, { provider: row.provider, model: row.model.id }))
  const currentAgy = selected && allRows.find(row => row.kind === 'agy' && row.model.id === selected.model)
  const current = selected ? currentAgy : currentNative
  const reasoning = current?.model.reasoning
  const activeEffort = selected ? selected.effort : (native.current?.reasoningEffort ?? reasoning?.defaultEffort)
  const effortLabel = reasoning ? reasoningLabel(reasoning, activeEffort, t('default')) : selected ? selected.effortLabel ?? selected.effort : native.retainedEffort
  const currentName = current?.model.name ?? (selected ? selected.modelLabel ?? selected.model : native.current?.model ?? t('model'))
  const buttonTitle = `${selected ? 'Antigravity: ' : ''}${currentName}${effortLabel === undefined ? '' : ` · ${effortLabel}`}`
  const busy = localPending || native.pending != null
  const blocked = locked || !editable({ phase })
  const showSearch = allRows.length > 4
  const visible = useMemo(() => filterGroups(groups, query.trim()), [groups, query])
  const rows = useMemo(() => visible.flatMap(group => group.rows), [visible])
  const activeKey = rows.some(row => row.key === highlight) ? highlight : rows.find(row => row.key === current?.key)?.key ?? rows[0]?.key
  const levels = reasoning ? [
    ...(reasoning.defaultEffort === undefined ? [{ id: undefined, name: t('default') }] : []),
    ...reasoning.efforts,
  ] : []
  const refFor = key => node => { if (node) refs.current.set(key, node); else refs.current.delete(key) }
  const modelId = index => `${id}-model-${index}`

  useLayoutEffect(() => {
    alive.current = true
    return () => { alive.current = false; activity.current?.abort() }
  }, [])
  useEffect(() => { if (locked) setPane(null) }, [locked])
  useEffect(() => { if (pane && acp.status === 'idle') void catalog.load() }, [pane, catalog, acp.status])
  useLayoutEffect(() => {
    if (!pane) return undefined
    const place = () => {
      const anchor = trigger.current?.getBoundingClientRect()
      if (!anchor) return
      const width = Math.min(350, Math.max(1, window.innerWidth - 16))
      const left = Math.max(8, Math.min(window.innerWidth - width - 8, anchor.right - width))
      const above = anchor.top - 14, below = window.innerHeight - anchor.bottom - 14
      setPlacement({ width, left, maxHeight: Math.min(432, Math.max(70, Math.max(above, below))),
        ...(above >= below ? { bottom: window.innerHeight - anchor.top + 6 } : { top: anchor.bottom + 6 }) })
    }
    const outside = event => {
      if (!trigger.current?.contains(event.target) && !menu.current?.contains(event.target)) setPane(null)
    }
    place()
    document.addEventListener('pointerdown', outside)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null
    if (trigger.current) observer?.observe(trigger.current)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      observer?.disconnect()
    }
  }, [Boolean(pane)])
  useLayoutEffect(() => {
    if (!pane || !placement || !focusIntent.current) return
    const intent = focusIntent.current
    focusIntent.current = null
    if (pane === 'model' && showSearch && !window.matchMedia?.('(pointer: coarse)').matches) search.current?.focus({ preventScroll: true })
    else {
      const desired = pane === 'model' ? refs.current.get(activeKey) :
        pane === 'effort' ? refs.current.get(keyOf('effort', activeEffort)) : refs.current.get(intent)
      ;(desired ?? menu.current?.querySelector('button:not([disabled])') ?? menu.current)?.focus({ preventScroll: true })
    }
  }, [pane, placement, showSearch, activeKey, activeEffort])
  useLayoutEffect(() => {
    if (pane === 'model' && activeKey) refs.current.get(activeKey)?.scrollIntoView?.({ block: 'nearest' })
  }, [pane, activeKey])

  function close(restore = false) {
    setPane(null)
    if (restore) trigger.current?.focus({ preventScroll: true })
  }
  function open() {
    if (locked) return
    setQuery(''); setHighlight(null); setSelectionError('')
    focusIntent.current = current || selected ? 'model' : 'drill'
    setPane(current || selected ? 'root' : 'model')
    void directory.load().catch(() => {})
    void catalog.load()
    void quota.load(false)
  }
  function drill(next) {
    if (next === 'model') { setQuery(''); setHighlight(null) }
    focusIntent.current = next === 'root' ? pane : 'drill'
    setPane(next)
  }
  function back() { if (pane === 'root' || (!current && !selected && pane === 'model')) close(true); else drill('root') }
  function report(error) { setSelectionError(`${t('selectError')}: ${messageOf(error)}`) }

  async function chooseNative(target, changeEffort = false) {
    const data = directory.store.getSnapshot()
    if (locked || activity.current || data.pending != null) return
    if (!editable(input.state.getSnapshot())) { report(t('busy')); return }
    const operation = new AbortController()
    const generation = connection.getSnapshot()
    activity.current = operation
    setLocalPending(true); setSelectionError('')
    const isCurrent = () => alive.current && !operation.signal.aborted && connection.getSnapshot() === generation && binding()
    try {
      const result = await chooseNativeRoute({ directory, input, target, changeEffort, isCurrent, setRoute,
        waitEditable: () => waitEditable(input.state, operation.signal, connection) })
      if (!isCurrent()) return
      if (result.kind === 'success') close(true)
      else if (result.kind === 'busy') report(t('busy'))
      else if (result.kind === 'error') report(result.error?.code === 'session/writer-held' ? t('inUse') : result.error?.message ?? t('selectError'))
    } catch (error) { if (isCurrent()) report(error) }
    finally {
      if (activity.current === operation) activity.current = null
      if (alive.current) setLocalPending(false)
    }
  }
  function chooseAgy(model, effort) {
    if (blocked || busy || !isId(model.id)) return
    if (!setRoute({ kind: 'agy', model: model.id, effort, modelLabel: model.name,
      effortLabel: reasoningLabel(model.reasoning, effort, model.reasoning ? t('default') : undefined) })) {
      report(t('busy')); return
    }
    close(true)
  }
  function chooseRow(row) {
    if (!row || blocked || busy) return
    const { provider, model, kind } = row
    if (kind === 'agy') {
      chooseAgy(model, selected?.model === model.id ? selected.effort : model.reasoning?.defaultEffort)
      return
    }
    void chooseNative({ provider, model: model.id, reasoningEffort: model.reasoning?.defaultEffort })
  }
  function chooseEffort(level) {
    if (!current || blocked || busy) return
    if (selected) chooseAgy(current.model, level.id)
    else if (level.id === activeEffort) close(true)
    else void chooseNative({ provider: current.provider, model: current.model.id, reasoningEffort: level.id }, true)
  }
  function keydown(event) {
    if (event.nativeEvent?.isComposing || event.keyCode === 229) return
    const key = event.key
    if (!pane) {
      if (event.target === trigger.current && ['ArrowUp', 'ArrowDown'].includes(key)) { event.preventDefault(); event.stopPropagation(); open() }
      return
    }
    const focusedSearch = event.target === search.current
    const keyboardRows = pane === 'model' ? rows.map(row => row.key) : pane === 'effort'
      ? levels.map(level => keyOf('effort', level.id)) : ['model', ...(reasoning ? ['effort'] : []), ...(selected ? ['native'] : [])]
    if (key === 'Escape' || key === 'ArrowLeft' && !focusedSearch || key === 'Tab' && event.shiftKey) {
      event.preventDefault(); event.stopPropagation(); back(); return
    }
    if (key === 'ArrowDown' || key === 'ArrowUp' || (!focusedSearch && (key === 'Home' || key === 'End'))) {
      if (keyboardRows.length === 0) return
      event.preventDefault(); event.stopPropagation()
      const cursor = pane === 'model' && (focusedSearch || event.target === trigger.current) ? keyboardRows.indexOf(activeKey)
        : keyboardRows.findIndex(rowKey => refs.current.get(rowKey) === event.target)
      const index = key === 'Home' ? 0 : key === 'End' ? keyboardRows.length - 1 : key === 'ArrowDown'
        ? (cursor + 1) % keyboardRows.length : cursor < 0 ? keyboardRows.length - 1 : (cursor - 1 + keyboardRows.length) % keyboardRows.length
      const item = keyboardRows[index]
      if (pane === 'model') setHighlight(item)
      if (!focusedSearch) refs.current.get(item)?.focus()
      return
    }
    if (focusedSearch && key === 'Enter' && activeKey && !blocked && !busy) {
      event.preventDefault(); event.stopPropagation(); chooseRow(rows.find(row => row.key === activeKey)); return
    }
    if (pane === 'root' && key === 'ArrowRight' && (event.target === refs.current.get('model') || event.target === refs.current.get('effort'))) {
      event.preventDefault(); event.stopPropagation(); drill(event.target === refs.current.get('effort') ? 'effort' : 'model')
    }
  }
  function blur(event) {
    if (!pane) return
    const next = event.relatedTarget
    if (next && !trigger.current?.contains(next) && !menu.current?.contains(next)) close()
  }
  const status = (text, key = text) => h('div', { className: 'agym-note', role: 'status', key }, text)
  const retry = (text, action, key = text) => h('div', { className: 'agym-note agym-warning', key },
    h('span', null, text), h('button', { type: 'button', onClick: action }, t('retry')))
  const reloadNative = () => { setSelectionError(''); void directory.load().catch(() => {}) }
  const reloadAgy = () => { void catalog.load(true); void quota.load(true) }
  const cell = (key, title, contents, onClick, arrow = true) => h('button', { ref: refFor(key), className: 'agym-row', type: 'button', role: 'menuitem', onClick },
    h('span', null, title), h('span', { className: 'agym-value' }, contents), arrow && h(Chevron, { direction: 'right' }))
  const panel = pane && placement && h('div', { id: `${id}-menu`, tabIndex: -1, className: 'agym-menu', ref: menu, style: placement,
    role: pane === 'model' ? 'group' : 'menu', 'aria-label': t('model'), 'aria-busy': busy || undefined },
    pane !== 'root' && h('div', { className: 'agym-toolbar' }, h('button', { type: 'button', onClick: back, 'aria-label': t('back') }, h(Chevron, { direction: 'left' })),
      h('span', null, t(pane)), pane === 'model' && h('button', { type: 'button', onClick: reloadAgy, disabled: acp.status === 'loading',
        title: t('refresh'), 'aria-label': t('refresh') }, '↻')),
    selectionError && h('div', { role: 'alert', className: 'agym-note agym-warning' }, selectionError),
    pane === 'root' && h(React.Fragment, null,
      cell('model', t('model'), current ? h(BadgeName, { model: current.model, resolveText }) : currentName, () => drill('model')),
      reasoning && cell('effort', t('effort'), effortLabel, () => drill('effort')),
      selected && cell('native', t('nativeReturn'), currentNative?.model.name ?? native.current?.model, () => void chooseNative(null), false),
      !current && status(t('retired'))),
    pane === 'model' && h(React.Fragment, null,
      showSearch && h('div', { className: 'agym-search' }, h('input', { type: 'search', role: 'searchbox', ref: search, 'aria-label': t('search'),
        placeholder: t('search'), value: query, onChange: event => { setQuery(event.target.value); setHighlight(null) },
        'aria-controls': `${id}-models`, 'aria-activedescendant': activeKey ? modelId(rows.findIndex(row => row.key === activeKey)) : undefined }),
        query && h('button', { type: 'button', onClick: () => { setQuery(''); setHighlight(null); search.current?.focus() }, 'aria-label': t('clear') }, '×')),
      h('div', { className: 'agym-scroll scrollable', id: `${id}-models`, role: 'menu', 'aria-label': t('model') },
        native.status === 'loading' && status(t('loading')),
        native.error && native.status === 'error' && (!selectionError) && retry(`${t('loadError')}: ${native.error}`, reloadNative, 'native-error'),
        ...native.failures.map((f, i) => retry(`${f.id === 'deepseek-account' ? t('account') : f.name}: ${f.message}`, reloadNative, `native-${i}`)),
        ...visible.map(group => h('div', { role: 'group', key: group.key, 'aria-label': group.name, className: 'agym-group' },
          h('div', { className: 'agym-heading', 'aria-hidden': true }, group.name),
          ...group.rows.map(row => {
            const checked = row.key === current?.key
            const pending = row.kind === 'native' && sameNative(native.pending, { provider: row.provider, model: row.model.id })
            return h('button', { id: modelId(rows.indexOf(row)), key: row.key, ref: refFor(row.key), type: 'button', role: 'menuitemradio',
              tabIndex: showSearch ? -1 : 0, 'aria-checked': checked, 'data-highlighted': row.key === activeKey || undefined,
              title: row.model.description ?? row.model.name, disabled: blocked || busy,
              onFocus: () => setHighlight(row.key), onPointerMove: () => setHighlight(row.key), onClick: () => chooseRow(row), className: 'agym-row' },
            h(BadgeName, { model: row.model, resolveText }), h('span', { className: 'agym-mark', 'aria-hidden': true }, pending ? '…' : checked ? '✓' : ''))
          }))),
        acp.status === 'loading' && status(t('agyLoading')),
        acp.error && retry(`${t('agyError')} · ${['auth', 'missing', 'timeout'].includes(acp.error) ? t(acp.error) : acp.error}`, reloadAgy, 'agy-error'),
        ...acp.failures.map((f, i) => retry(`${f.name}: ${f.message ?? t('agyError')}`, reloadAgy, `agy-${i}`)),
        rows.length === 0 && !['idle', 'loading'].includes(acp.status) && native.status !== 'loading' && status(t(allRows.length ? 'noResults' : 'empty')))),
    pane === 'effort' && h('div', { className: 'agym-scroll scrollable' }, ...levels.map(level => {
      const key = keyOf('effort', level.id)
      return h('button', { key, ref: refFor(key), className: 'agym-row', type: 'button', role: 'menuitemradio',
        'aria-checked': level.id === activeEffort, disabled: busy || blocked, onClick: () => chooseEffort(level), title: level.description },
      h('span', { className: 'agym-name' }, level.name), h('span', { className: 'agym-mark', 'aria-hidden': true }, level.id === activeEffort ? '✓' : ''))
    })))

  return h('div', { className: 'agym-anchor', 'data-agy-active': selected ? 'true' : undefined, onKeyDown: keydown, onBlur: blur },
    h('button', { ref: trigger, type: 'button', className: 'agym-trigger', disabled: locked, title: buttonTitle, 'aria-label': `${t('model')}: ${buttonTitle}`,
      'aria-haspopup': 'menu', 'aria-expanded': !!pane, 'aria-controls': pane ? `${id}-menu` : undefined, 'aria-busy': busy || undefined,
      onClick: () => pane ? close(true) : open() },
    h(ModelIcon), h('span', { className: 'agym-trigger-name' },
      selected && h('small', { className: 'agym-badge', 'aria-hidden': true }, 'ACP'),
      current ? h(BadgeName, { model: current.model, resolveText }) : currentName),
    effortLabel && h('span', { className: 'agym-trigger-effort' }, effortLabel), busy ? h('span', { className: 'agym-spinner', 'aria-hidden': true }) : h(Chevron)),
    panel && createPortal(panel, document.body))
}

function waitEditable(state, signal, connection) {
  if (editable(state.getSnapshot()) || signal.aborted) return Promise.resolve()
  return new Promise(resolve => {
    const finish = () => { offState(); offReset(); signal.removeEventListener('abort', finish); resolve() }
    const offState = state.subscribe(() => { if (editable(state.getSnapshot())) finish() })
    const offReset = connection.subscribe(finish)
    signal.addEventListener('abort', finish, { once: true })
  })
}

function UserBubble({ node, loadImage, renderFactorySlot }) {
  const text = typeof node?.data?.text === 'string' ? node.data.text : ''
  const attachments = Array.isArray(node?.data?.attachments) ? node.data.attachments : []
  if (text === '' && attachments.length === 0) return null
  // Use the same content factory as DSH's persisted user rows. ACP keeps its
  // own event kind; the surrounding message actions still belong to DSH.
  const fallback = text ? h('div', { className: 'agym-user-fallback' }, text) : null
  const content = renderFactorySlot?.('conversation.chat.user.content', {
    content: { text, attachments, extraBlocks: [] },
    loadImage,
    facts: {},
    interactive: false,
  }, { fallback })
  return h('div', { className: 'agym-user-row' }, content ?? fallback)
}

const replyPaths = {
  copy: 'M8 5h9a2 2 0 0 1 2 2v9M5 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z',
  helpful: 'M7 10l4-6c.8-1.2 2.5-.6 2.5.8V9h5a2 2 0 0 1 2 2.5l-1.5 6A2 2 0 0 1 17 19H7m0-9v9H4a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Z',
  share: 'M8 11l8-5M8 13l8 5M8 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm13-7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm0 14a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
  usage: 'M4 6a8 3 0 0 0 16 0 8 3 0 0 0-16 0Zm0 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0',
  chevron: 'm6 9 6 6 6-6',
}

function ReplyIcon({ name }) {
  const inverted = name === 'unhelpful'
  return h('svg', { viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor',
    strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
  h('path', { d: replyPaths[inverted ? 'helpful' : name], transform: inverted ? 'rotate(180 12 12)' : undefined }))
}

function ReplyProcess({ elapsedMs, status, hasProcess, children, t }) {
  const seconds = Math.max(1, Math.round(elapsedMs / 1000))
  const duration = [seconds >= 3600 && activityText(t, 'reply.hours', { n: Math.floor(seconds / 3600) }),
    seconds >= 60 && activityText(t, 'reply.minutes', { n: Math.floor(seconds / 60) % 60 }),
    activityText(t, 'reply.seconds', { n: seconds % 60 })].filter(Boolean).join('')
  const label = statusBadge(status, t)?.text ?? activityText(t, 'reply.finished', { duration })
  return hasProcess ? h('details', { className: 'agym-reply-process' },
    h('summary', { className: 'agym-reply-summary' }, label, h(ReplyIcon, { name: 'chevron' })), children)
    : h('div', { className: 'agym-reply-summary' }, label)
}

function ReplyFooter({ reply, replyId, viewer, t }) {
  const storageKey = `${NS}:reply-rating:v1:${replyId}`
  const [rating, setRating] = useState(() => {
    try { return viewer ? null : window.localStorage.getItem(storageKey) } catch { return null }
  })
  const [notice, setNotice] = useState('')
  const selected = value => {
    const next = rating === value ? null : value
    try {
      if (next) window.localStorage.setItem(storageKey, next)
      else window.localStorage.removeItem(storageKey)
      setRating(next)
      setNotice(t(next ? 'reply.ratingSaved' : 'reply.ratingRemoved'))
    } catch {
      setNotice(t('reply.ratingError'))
    }
  }
  const copy = async () => {
    setNotice('')
    try { await navigator.clipboard.writeText(reply.agyReply.text); setNotice(t('reply.copied')) }
    catch { setNotice(t('reply.copyError')) }
  }
  const share = async () => {
    setNotice('')
    const text = reply.agyReply.text
    try {
      if (typeof navigator.share === 'function' && (typeof navigator.canShare !== 'function' || navigator.canShare({ text }))) {
        await navigator.share({ text })
        return
      }
      await navigator.clipboard.writeText(text)
      setNotice(t('reply.shareCopy'))
    } catch (error) {
      if (error?.name !== 'AbortError') setNotice(t('reply.shareError'))
    }
  }
  const action = (name, fn, pressed) => h('button', { type: 'button', className: 'agym-reply-action',
    'aria-label': t(`reply.${name}`), title: t(`reply.${name}`), 'aria-pressed': pressed, onClick: fn }, h(ReplyIcon, { name }))
  const tokens = reply.agyReply.totalTokens
  const date = Number.isFinite(reply.time) ? new Date(reply.time) : null
  const validDate = date && Number.isFinite(date.valueOf())
  return h('div', { className: 'agym-reply-footer', role: 'group', 'aria-label': t('reply.actions') },
    action('copy', copy),
    !viewer && action('helpful', () => selected('helpful'), rating === 'helpful'),
    !viewer && action('unhelpful', () => selected('unhelpful'), rating === 'unhelpful'),
    action('share', share),
    tokens !== undefined && h('span', { className: 'agym-reply-usage',
      title: activityText(t, 'reply.usageExact', { tokens: tokens.toLocaleString() }) },
    h(ReplyIcon, { name: 'usage' }), activityText(t, 'reply.usage', {
      tokens: new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(tokens),
    })),
    validDate && h('time', { dateTime: date.toISOString(), title: date.toLocaleString() },
      date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })),
    h('span', { role: 'status', className: 'agym-reply-notice' }, notice))
}

function statusBadge(status, t) {
  switch (status) {
    case 'aborted': return { text: t('activity.aborted'), tone: 'muted' }
    case 'error': return { text: t('activity.error'), tone: 'error' }
    case 'unconfirmed-exit': return { text: t('activity.unconfirmed'), tone: 'warn' }
    case 'max-tokens': return { text: t('activity.maxTokens'), tone: 'warn' }
    case 'refusal': return { text: t('activity.refusal'), tone: 'warn' }
    default: return null
  }
}

const ThinkIcon = () => primitives?.IconThinkOutlineRegular ? h(primitives.IconThinkOutlineRegular, { size: 14 }) : h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
  h('path', { d: 'M8 2a4.25 4.25 0 0 0-2.4 7.75c.46.32.77.82.85 1.38l.05.37h3l.05-.37c.08-.56.39-1.06.85-1.38A4.25 4.25 0 0 0 8 2Zm-1.5 11.5h3', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round' }))

function ToolIcon({ kind }) {
  const stroke = { stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round' }
  switch (kind) {
    case 'read':
      return h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M4 2.25h5.25L12.5 5.5v8.25a.75.75 0 0 1-.75.75H4a.75.75 0 0 1-.75-.75V3a.75.75 0 0 1 .75-.75Zm5 0V5.5h3.5M5.5 8.5h5M5.5 11h3.5', ...stroke }))
    case 'edit':
      return h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M11.2 2.8a1.4 1.4 0 0 1 2 2L6 12l-3 .75.75-3 7.45-6.95Z', ...stroke }))
    case 'delete':
      return h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M3 4.5h10M6 4.5V3a.75.75 0 0 1 .75-.75h2.5A.75.75 0 0 1 10 3v1.5m-5.5 0 .6 8.3a.75.75 0 0 0 .75.7h4.3a.75.75 0 0 0 .75-.7l.6-8.3', ...stroke }))
    case 'move':
      return h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M3 8h10m0 0L9.5 4.5M13 8l-3.5 3.5', ...stroke }))
    case 'search':
      return h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M7.25 12a4.75 4.75 0 1 0 0-9.5 4.75 4.75 0 0 0 0 9.5Zm6.25 1.5-2.85-2.85', ...stroke }))
    case 'execute':
      return h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M2.75 4.5 6.25 8l-3.5 3.5M8 11.5h5.25', ...stroke }))
    case 'think':
      return h(ThinkIcon)
    case 'fetch':
      return h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M8 13.75a5.75 5.75 0 1 0 0-11.5 5.75 5.75 0 0 0 0 11.5ZM2.5 8h11M8 2.25c1.6 1.5 2.4 3.5 2.4 5.75S9.6 12.25 8 13.75C6.4 12.25 5.6 10.25 5.6 8S6.4 3.75 8 2.25Z', ...stroke }))
    default:
      return h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M10.4 3.1a3 3 0 0 0-3.7 3.7L3.1 10.4a1.25 1.25 0 0 0 1.8 1.8l3.6-3.6a3 3 0 0 0 3.7-3.7l-1.5 1.5-1.8-.3-.3-1.8 1.8-1.2Z', ...stroke }))
  }
}

function thoughtPreview(text, live) {
  if (typeof text !== 'string') return ''
  const lines = text.split(/\r?\n/u).map(line => line.trim()).filter(Boolean)
  if (!lines.length) return ''
  const chosen = live ? lines[lines.length - 1] : lines[0]
  return chosen.replaceAll('**', '')
}

function DisclosureLine({ icon, title, fixedTitle, summary, keepSummaryWhenOpen, streaming, running, summaryStatus, expandable, open, onToggle, children }) {
  const detailsId = useId()
  const showSummary = Boolean(summary) && (keepSummaryWhenOpen || !open)
  const leading = expandable
    ? (open
      ? h('span', { className: 'agym-leading', 'aria-hidden': true }, h(Chevron, { direction: 'down' }))
      : h('span', { className: 'agym-leading', 'aria-hidden': true },
        h('span', { className: 'agym-leading-idle' }, icon),
        h('span', { className: 'agym-leading-hover' }, h(Chevron, { direction: 'right' }))))
    : h('span', { className: 'agym-leading', 'aria-hidden': true }, icon)
  const rowChildren = [
    leading,
    h('span', { className: 'agym-row-title', 'data-fixed': fixedTitle || undefined, title }, title),
    showSummary && h('span', { className: 'agym-sep', 'aria-hidden': true }),
    showSummary && h('span', {
      className: 'agym-row-summary',
      'data-streaming': streaming || undefined,
      'data-status': summaryStatus || undefined,
      title: typeof summary === 'string' ? summary : undefined,
    }, summary),
  ]
  return h('div', { className: 'agym-disclosure', 'data-open': open || undefined },
    expandable
      ? h('button', {
        type: 'button', className: 'agym-disclosure-row', 'data-expandable': '',
        'data-running': running || undefined, 'aria-expanded': open, 'aria-controls': detailsId, onClick: onToggle,
      }, ...rowChildren)
      : h('div', { className: 'agym-disclosure-row', 'data-running': running || undefined }, ...rowChildren),
    expandable && h('div', { id: detailsId, hidden: !open, className: 'agym-disclosure-body' }, open && children))
}

function ThinkRow({ thought, live, t, renderFactorySlot }) {
  const [open, setOpen] = useState(false)
  const preview = useMemo(() => thoughtPreview(thought, live), [thought, live])
  const fallback = open && h('div', { className: 'agym-thought-fallback' }, thought)
  return h(DisclosureLine, {
    icon: h(ThinkIcon),
    title: t('activity.thinking'),
    fixedTitle: true,
    summary: preview,
    keepSummaryWhenOpen: false,
    streaming: Boolean(live),
    running: Boolean(live),
    expandable: true,
    open,
    onToggle: () => setOpen(v => !v),
  }, open && h('div', { className: 'agym-thought-body' },
    renderFactorySlot?.('conversation.chat.reasoning.content', { text: normalizeFileLinks(thought), running: Boolean(live) }, { fallback }) ?? fallback))
}

const NATIVE_ACTIVITY_ICONS = {
  read: 'IconBrowseOutlineRegular', create: 'IconEditOutlineRegular', write: 'IconEditOutlineRegular',
  edit: 'IconEditOutlineRegular', list: 'IconFolderOpenOutlineRegular', search: 'IconSearchOutlineRegular',
  find: 'IconSearchOutlineRegular', grep: 'IconSearchOutlineRegular', execute: 'IconApiOutlineRegular',
  build: 'IconCodeOutlineRegular', review: 'IconInspectOutlineRegular', verify: 'IconCodeOutlineRegular', webSearch: 'IconGlobeOutlineRegular', fetch: 'IconBrowseOutlineRegular',
  plan: 'IconChecklistOutlineRegular', mcp: 'IconCordisPluginOutlineRegular',
  delete: 'IconTrashOutlineRegular', permission: 'IconQuestionOutlineRegular', think: 'IconThinkOutlineRegular',
}
const FALLBACK_ACTIVITY_ICONS = {
  create: 'edit', write: 'edit', list: 'read', find: 'search', grep: 'search',
  verify: 'execute', webSearch: 'fetch', plan: 'other',
}
function activityIcon(type) {
  const Icon = primitives?.[NATIVE_ACTIVITY_ICONS[type]]
  return Icon ? h(Icon, { size: 14, 'aria-hidden': true }) : h(ToolIcon, { kind: FALLBACK_ACTIVITY_ICONS[type] ?? type })
}

function activityText(t, key, values) {
  return t(key).replace(/\{(\w+)\}/gu, (match, name) => values?.[name] ?? match)
}

function ActivityDisclosure({ icon, title, summary, running, expandable, open, onToggle, children }) {
  const Native = primitives?.DisclosureRow
  if (Native) return h(Native, {
    rowClassName: 'agym-native-row', titleClassName: 'agym-native-title', icon, title, running,
    expandable, open, expandOnRowClick: true, keepContentWhenOpen: true, onToggle,
    collapsedContent: summary,
  }, open && children)
  return h(DisclosureLine, {
    icon, title, summary, fixedTitle: true, keepSummaryWhenOpen: true, running, expandable, open, onToggle,
  }, children)
}

function CopyActivityPath({ value, t }) {
  const [copied, setCopied] = useState(false)
  return h('button', {
    type: 'button', className: 'agym-copy-path',
    onClick: async () => {
      try { await navigator.clipboard.writeText(value); setCopied(true) } catch { setCopied(false) }
    },
  }, t(copied ? 'tool.copied' : 'tool.copyPath'))
}

function NativeActivityDiff({ content, t }) {
  if (!content || !primitives?.DiffBlock) return null
  let blocks
  try { blocks = JSON.parse(content) } catch { return null }
  if (!Array.isArray(blocks)) return null
  const diffs = blocks.filter(block => block?.type === 'diff' && typeof block.path === 'string'
    && typeof block.newText === 'string' && (block.oldText == null || typeof block.oldText === 'string'))
    .map(block => ({ path: block.path, newText: block.newText, oldText: block.oldText ?? null }))
  if (!diffs.length) return null
  return h(primitives.DiffBlock, { diffs, maxLines: 18, labels: {
    copy: t('tool.copyDiff'), copied: t('tool.copied'),
    expand: count => activityText(t, 'tool.expandDiff', { value: count }),
    expandAria: count => activityText(t, 'tool.expandDiff', { value: count }),
    collapse: t('tool.collapseDiff'), collapseAria: t('tool.collapseDiff'),
    codeLabel: t('tool.content'), wrapLabel: t('tool.wrap'), unwrapLabel: t('tool.unwrap'),
  } })
}

function ToolDetails({ row, openFile, t }) {
  const { tool, detail, locations, command } = row
  const pane = (label, value) => value && h('div', { className: 'agym-tool-pane' },
    h('div', { className: 'agym-tool-label' }, t(label)),
    h('pre', { className: 'agym-tool-output scrollable', tabIndex: 0, 'aria-label': t(label) }, h('code', null, value)))
  const provenance = [...new Set([tool.name, tool.title !== command ? tool.title : null].filter(Boolean))].join(' · ')
  return h('div', { className: 'agym-tool-body' },
    (provenance || tool.permission) && h('div', { className: 'agym-tool-banner' }, provenance,
      tool.permission && h('span', null, t(`tool.${tool.permission}`))),
    locations.length > 0 && h('div', { className: 'agym-tool-pane' },
      h('div', { className: 'agym-tool-label' }, t('tool.locations')),
      h('ul', { className: 'agym-tool-locations' }, locations.map(location => {
        const { path, openPath, line } = location
        return h('li', { key: path }, typeof openFile === 'function'
          ? h('button', { type: 'button', className: 'agym-tool-location-link', title: openPath,
            onClick: () => void openFile(openPath, line ? { line } : undefined),
          }, h('code', null, openPath))
          : h('code', null, openPath),
        line && h('span', null, ` #L${line}`),
        h(CopyActivityPath, { value: openPath, t }))
      }))),
    pane('tool.originalTitle', tool.rawTitle),
    pane('tool.command', command),
    pane('tool.input', tool.input),
    pane('tool.output', tool.output ?? detail.output),
    tool.changes?.length > 0 && h(NativeActivityDiff, { content: tool.content, t }),
    pane('tool.content', tool.content),
    tool.detailsClipped && h('div', { className: 'agym-tool-pane agym-tool-label' }, t('tool.detailsClipped')))
}

function activityMeta(row, t) {
  const { tool, detail, location } = row
  const meta = []
  const start = tool.startLine ?? location?.line
  if (start) meta.push(tool.endLine > start ? `#L${start}–${tool.endLine}` : `#L${start}`)
  const changes = tool.changes
  const size = tool.bytes ?? (changes?.length === 1 ? changes[0].bytes : undefined)
  if (size !== undefined) meta.push(size < 1024 ? `${size} B` : `${Number((size / 1024).toFixed(1))} KB`)
  if (changes?.length && changes.every(change => change.added !== undefined && change.removed !== undefined)) {
    meta.push(h('span', { key: 'diff', className: 'agym-diff' },
      h('span', { className: 'agym-diff-added' }, `+${changes.reduce((n, change) => n + change.added, 0)}`), ' ',
      h('span', { className: 'agym-diff-removed' }, `-${changes.reduce((n, change) => n + change.removed, 0)}`)))
  }
  if (tool.count !== undefined) meta.push(activityText(t, 'tool.count', { value: tool.count }))
  if (detail.exitCode !== undefined) meta.push(activityText(t, 'tool.exit', { value: detail.exitCode }))
  if (detail.elapsed !== undefined) meta.push(activityText(t, 'tool.duration', { value: Number((detail.elapsed / 1000).toFixed(2)) }))
  const state = row.permission ? 'awaiting_permission' : row.failed ? 'failed'
    : ['denied', 'withdrawn'].includes(tool.permission) ? tool.permission
      : tool.status === 'completed' ? null : tool.status
  if (state) meta.push(t(`tool.${state}`))
  if (tool.error) meta.push(tool.error)
  return meta
}

function ActivityToolRow({ row, openFile, t }) {
  const [open, setOpen] = useState(false)
  const { tool, type, label, location, commandInfo } = row
  const description = tool.description || (tool.title !== row.command && tool.title !== tool.name && !/^File\s/u.test(tool.title ?? '')
    && tool.title !== 'Tool' ? tool.title : '')
  const target = description || label?.primary || (commandInfo.key && activityText(t, `action.${commandInfo.key}`, commandInfo))
    || tool.object || row.command || (tool.title !== 'Tool' ? tool.title : tool.name)
  const showFile = label && target !== label.primary
  const meta = activityMeta(row, t)
  const splitPath = label && target === label.primary && target.endsWith('/' + label.shortName)
  const obj = h('span', { className: 'agym-target', title: location?.openPath || target }, splitPath
    ? h(React.Fragment, null, h('span', { className: 'agym-path-prefix' }, target.slice(0, -label.shortName.length)),
      h('span', { className: 'agym-path-name' }, label.shortName)) : target)
  return h('li', { className: 'agym-tool', 'data-state': row.failed ? 'failed' : tool.status },
    h(ActivityDisclosure, {
      icon: activityIcon(row.permission ? 'permission' : type),
      title: t(row.permission ? 'type.permission' : `type.${type}`),
      summary: h('span', { className: 'agym-activity-summary' },
        row.fileType && h('span', { className: 'agym-file-type', title: row.fileType }, row.fileType),
        obj,
        showFile && h('span', { className: 'agym-object-secondary', title: location.full }, label.primary),
        label?.secondary && h('span', { className: 'agym-object-secondary', title: location.full }, label.secondary),
        ...meta.map((item, i) => h('span', { key: i, className: 'agym-activity-extra', title: typeof item === 'string' ? item : undefined }, item))),
      running: tool.status === 'in_progress' && !row.permission,
      expandable: true,
      open,
      onToggle: () => setOpen(value => !value),
    }, open && h(ToolDetails, { row, openFile, t })))
}

function ActivityRun({ group, openFile, t }) {
  const [choice, setChoice] = useState(null)
  const grouped = group.rows.length >= 3
  const open = choice ?? !grouped
  const sample = [...new Set(group.rows.slice(0, 3).map(row => row.label?.primary || row.tool.description || row.tool.object).filter(Boolean))].join(' · ')
  const rows = open && h('ul', { className: 'agym-tools', onFocusCapture: grouped ? undefined : () => setChoice(true) },
    group.rows.map(row => h(ActivityToolRow, { key: row.tool.key ?? row.tool.id, row, openFile, t })))
  return h('li', { className: 'agym-group', 'data-grouped': grouped || undefined },
    grouped
      ? h(ActivityDisclosure, {
        icon: activityIcon(group.type),
        title: activityText(t, 'activity.run', { kind: t(`type.${group.type}`), value: group.rows.length }),
        summary: sample && h('span', { className: 'agym-target agym-group-sample', title: sample }, sample),
        expandable: true,
        open,
        onToggle: () => setChoice(!open),
      }, rows)
      : rows)
}

function ActivityCard({ thought, thoughts, tools, cwd, droppedTools, status, diagnostic, live, hasText, retry, onCancel, openFile, t, renderFactorySlot }) {
  const toolList = Array.isArray(tools) ? tools : []
  const { entries, completed, thoughtCount } = useMemo(
    () => activityTimeline(activityRows(toolList, cwd), thoughts, thought),
    [toolList, cwd, thoughts, thought],
  )
  const hasActiveTool = Boolean(live && toolList.some(tool => tool?.status === 'pending' || tool?.status === 'in_progress'))
  const hasDiagnostic = typeof diagnostic === 'string' && diagnostic.trim().length > 0
  const badge = live ? null : statusBadge(status, t)
  const runningLabel = live && retry?.attempt > 0
    ? t('activity.retrying').replace('{attempt}', String(retry.attempt)).replace('{max}', String(retry.max || 5))
    : t('activity.running')
  if (!live && !entries.length && !badge && !hasDiagnostic) return null
  return h('div', { className: 'agym-activity' },
    completed >= 6 && h('div', { className: 'agym-tool-meta' }, activityText(t, 'activity.completed', { value: completed })),
    entries.map(entry => entry.kind === 'thought'
      ? h(ThinkRow, {
        key: entry.id,
        thought: entry.text,
        live: Boolean(live && entry.index === thoughtCount - 1 && entry.afterTools >= toolList.length && !hasActiveTool && !hasText),
        t,
        renderFactorySlot,
      })
      : h('ul', { key: entry.id, className: 'agym-tools agym-runs' },
        entry.groups.map(group => h(ActivityRun, { key: group.id, group, openFile, t })))),
    droppedTools > 0 && h('div', { className: 'agym-tool-meta' }, `+${droppedTools} · ${t('activity.moreTools')}`),
    hasDiagnostic && h('div', { role: 'alert', className: 'agym-error-row' },
      h('span', { className: 'agym-error-dot', 'data-tone': badge?.tone === 'warn' ? 'warn' : undefined, 'aria-hidden': true }),
      h('div', { className: 'agym-error-copy' },
        badge && h('span', { className: 'agym-error-title', 'data-tone': badge.tone === 'warn' ? 'warn' : undefined }, badge.text),
        h('span', { className: 'agym-error-text' }, diagnostic))),
    !hasDiagnostic && badge && h('span', { className: 'agym-status-tag', 'data-tone': badge.tone !== 'muted' ? badge.tone : undefined }, badge.text),
    live && h('div', { className: 'agym-running', 'data-divided': entries.length > 0 || undefined },
      h('span', { className: 'agym-spinner', 'aria-hidden': true }),
      h('span', { className: 'agym-running-label' }, runningLabel),
      onCancel && h('button', { type: 'button', className: 'agym-cancel', onClick: onCancel }, t('activity.cancel'))))
}

function AgyStats({ route, store, useProjection, t }) {
  const selected = useSyncExternalStore(route.subscribe, route.getSnapshot)
  const progress = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const stats = useProjection(STATS_KEY)
  const nativePressure = useProjection('contextPressure')
  const nativeRing = nativePressure?.contextWindow !== undefined
    && (nativePressure?.projectedTokens ?? nativePressure?.pressureTokens) !== undefined
  const [mode, setMode] = useState(null)
  const [position, setPosition] = useState(null)
  const trigger = useRef(null), panel = useRef(null), timer = useRef(null), keyboardFocus = useRef(false)
  const id = useId()
  const { rounds, tokens, cache, context } = statsReadings(stats, progress?.context)
  const available = Boolean(selected) && (rounds !== null || context !== null)
  const open = available && mode !== null
  const pinned = mode === 'pinned'
  const preview = () => { clearTimeout(timer.current); setMode(value => value ?? 'preview') }
  const leave = () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      if (!keyboardFocus.current) setMode(value => value === 'preview' ? null : value)
    }, 180)
  }
  const close = () => { clearTimeout(timer.current); setMode(null) }
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => { keyboardFocus.current = false; close() }, [selected?.model, available])
  useLayoutEffect(() => {
    if (!open) { setPosition(null); return }
    const place = () => {
      if (!trigger.current || !panel.current) return
      const next = capsulePosition(trigger.current.getBoundingClientRect(), panel.current.getBoundingClientRect(), {
        width: window.innerWidth, height: window.innerHeight,
      })
      setPosition(old => old?.top === next.top && old.left === next.left ? old : next)
    }
    const outside = event => {
      if (!trigger.current?.contains(event.target) && !panel.current?.contains(event.target)) close()
    }
    const escape = event => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        if (document.activeElement === trigger.current) event.preventDefault()
        close()
      }
    }
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null
    if (panel.current) observer?.observe(panel.current)
    if (trigger.current) observer?.observe(trigger.current)
    place()
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      observer?.disconnect()
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open])
  if (!available) return null
  const locale = typeof document === 'undefined' ? undefined : document.documentElement?.lang || undefined
  const number = new Intl.NumberFormat(locale).format
  const label = (key, value) => t(key).replace('{value}', number(value))
  const tone = contextTone(context)
  const warning = tone ? t(`stats.${tone}`) : null
  const summary = rounds === null ? null : t('stats.sample')
    .replace('{rounds}', number(rounds)).replace('{tokens}', number(tokens))
  const cacheTitle = cache === null ? null : t('stats.cacheSample')
    .replace('{value}', number(cache)).replace('{rounds}', number(stats.cacheRounds))
  const contextTitle = context === null ? null : t('stats.context')
    .replace('{used}', number(context.used)).replace('{size}', number(context.size))
    .replace('{percent}', number(context.percent))
  const bar = (percent, kind, state) => h('div', { className: 'agym-stat-track', 'data-kind': kind, 'data-tone': state, 'aria-hidden': true },
    h('span', { style: { width: `${Math.max(0, Math.min(100, percent))}%` } }))
  const detail = open && createPortal(h('div', { id, ref: panel, role: 'region', 'aria-label': t('stats.details'),
    className: 'agym-stat-popover', style: position ?? { visibility: 'hidden' },
    onPointerEnter: () => clearTimeout(timer.current), onPointerLeave: leave },
  h('header', null, h('strong', null, t('stats.details')), h('span', null, t(pinned ? 'stats.pinned' : 'stats.pinHint'))),
  context && h('section', null,
    h('strong', { 'data-tone': tone }, label('stats.contextLabel', context.percent)),
    bar(context.percent, 'context', tone), h('div', null, contextTitle), warning && h('div', { 'data-tone': tone }, warning)),
  cache !== null && h('section', null,
    h('strong', null, label('stats.cache', cache)), bar(cache, 'cache'), h('div', null, cacheTitle),
    h('div', null, t('stats.cacheSplit').replace('{read}', number(stats.cacheRead)).replace('{input}', number(stats.cacheInput)))),
  summary && h('section', null, h('strong', null, t('stats.usage')), h('div', null, summary))), document.body)
  return h('div', { className: 'agym-stats' },
    h('button', { type: 'button', className: 'agym-stat-trigger', ref: trigger,
      'aria-label': [t('stats.details'), contextTitle, warning, cacheTitle, summary].filter(Boolean).join(' · '),
      'aria-expanded': open, 'aria-controls': open ? id : undefined, 'data-pinned': pinned || undefined,
      onPointerEnter: event => { if (event.pointerType === 'mouse') preview() },
      onPointerLeave: event => { if (event.pointerType === 'mouse') leave() },
      onFocus: event => { if (event.currentTarget.matches(':focus-visible')) { keyboardFocus.current = true; preview() } },
      onBlur: () => { keyboardFocus.current = false; leave() },
      onClick: () => { clearTimeout(timer.current); setMode(value => value === 'pinned' ? null : 'pinned') },
    },
    h('span', { className: 'agym-stats-brand' }, 'AGY'),
    context && h('span', { className: 'agym-stat-segment', 'data-tone': tone },
      tone ? h('span', { className: 'agym-stat-alert', 'aria-hidden': true }, '!') : !nativeRing && h('svg', { width: 13, height: 13, viewBox: '0 0 14 14', 'aria-hidden': true },
        h('circle', { cx: 7, cy: 7, r: 5, fill: 'none', stroke: 'currentColor', strokeWidth: 2, opacity: .3 }),
        h('circle', { cx: 7, cy: 7, r: 5, pathLength: 100, fill: 'none', stroke: 'currentColor', strokeWidth: 2,
          strokeDasharray: `${context.percent} 100`, transform: 'rotate(-90 7 7)' })), label('stats.contextLabel', context.percent)),
    cache !== null && h('span', { className: 'agym-stat-segment' }, label('stats.cacheShort', cache)),
    context === null && cache === null && h('span', { className: 'agym-stat-segment' }, label('stats.rounds', rounds)),
    h(Chevron, { direction: open ? 'down' : 'right' })), detail)
}

function AgySettingsIcon({ size = 16 }) {
  return h('svg', {
    width: size, height: size, viewBox: '0 0 16 16', fill: 'none',
    stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
  },
  h('path', { d: 'M8 2.2 13 13.5 8 10.6 3 13.5 8 2.2Z' }))
}

function AgySettingsSection({ settings, embedded, t }) {
  const saved = useSyncExternalStore(settings.store.subscribe, settings.store.getSnapshot)
  const toDraft = (val) => {
    const out = {}
    for (const key of Object.keys(SETTINGS_BOUNDS)) out[key] = String(val[key])
    out.notifyEnabled = Boolean(val.notifyEnabled)
    out.notifyWhenFocused = Boolean(val.notifyWhenFocused)
    return out
  }
  const [draft, setDraft] = useState(() => toDraft(saved))
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const [perm, setPerm] = useState(() => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission))
  const dirtyRef = useRef(false)

  useEffect(() => { void settings.load(true) }, [settings])
  useEffect(() => {
    if (!dirtyRef.current) setDraft(toDraft(saved))
  }, [saved])

  const errors = useMemo(() => {
    const map = {}
    for (const [key, [min, max]] of Object.entries(SETTINGS_BOUNDS)) {
      const raw = String(draft[key] ?? '').trim()
      if (!/^\d+$/u.test(raw)) { map[key] = t('settings.invalidRange').replace('{min}', String(min)).replace('{max}', String(max)); continue }
      const num = Number(raw)
      if (!Number.isInteger(num) || num < min || num > max) {
        map[key] = t('settings.invalidRange').replace('{min}', String(min)).replace('{max}', String(max))
      }
    }
    return map
  }, [draft, t])

  const hasError = Object.keys(errors).length > 0
  const dirty = Object.keys(SETTINGS_BOUNDS).some(k => String(saved[k]) !== String(draft[k]))
    || saved.notifyEnabled !== draft.notifyEnabled
    || saved.notifyWhenFocused !== draft.notifyWhenFocused
  dirtyRef.current = dirty

  const setField = (key, value) => {
    setDraft(prev => ({ ...prev, [key]: value }))
    setFeedback(null)
  }

  const onSave = async () => {
    if (busy || hasError || !dirty) return
    setBusy(true)
    setFeedback(null)
    try {
      const payload = { notifyEnabled: draft.notifyEnabled, notifyWhenFocused: draft.notifyWhenFocused }
      for (const key of Object.keys(SETTINGS_BOUNDS)) payload[key] = Number(String(draft[key]).trim())
      const next = await settings.save(payload)
      dirtyRef.current = false
      setDraft(toDraft(next))
      setFeedback({ kind: 'ok', text: t('settings.saved') })
    } catch (error) {
      setFeedback({ kind: 'error', text: messageOf(error) })
    } finally {
      setBusy(false)
    }
  }

  const onDiscard = () => {
    dirtyRef.current = false
    setDraft(toDraft(saved))
    setFeedback(null)
  }

  const onResetDefaults = () => {
    setDraft(toDraft(DEFAULT_SETTINGS))
    setFeedback(null)
  }

  const onRequestPerm = async () => {
    if (typeof Notification === 'undefined') return
    try {
      const next = await Notification.requestPermission()
      setPerm(next)
    } catch {}
  }

  const onTestNotify = () => {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
    try { new Notification(t('settings.notifyTestTitle'), { body: t('settings.notifyTestBody') }) } catch {}
  }

  const numberField = (key) => {
    const [min, max] = SETTINGS_BOUNDS[key]
    const err = errors[key]
    return h('div', { className: 'agym-setting-row', key },
      h('div', { className: 'agym-setting-copy' },
        h('label', { className: 'agym-setting-label', htmlFor: `agym-cfg-${key}` }, t(`settings.${key}`)),
        h('div', { className: 'agym-setting-hint' }, t(`settings.${key}Hint`)),
        err && h('div', { className: 'agym-setting-err', role: 'alert' }, err)),
      h('input', {
        id: `agym-cfg-${key}`,
        className: 'agym-setting-input',
        type: 'number',
        inputMode: 'numeric',
        min, max, step: 1,
        disabled: busy,
        value: draft[key],
        'aria-invalid': Boolean(err) || undefined,
        onChange: e => setField(key, e.target.value),
      }))
  }

  const boolField = (key) => h('div', { className: 'agym-setting-row', key },
    h('div', { className: 'agym-setting-copy' },
      h('label', { className: 'agym-setting-label', htmlFor: `agym-cfg-${key}` }, t(`settings.${key}`)),
      h('div', { className: 'agym-setting-hint' }, t(`settings.${key}Hint`))),
    h('label', { className: 'agym-switch' },
      h('input', {
        id: `agym-cfg-${key}`,
        type: 'checkbox',
        disabled: busy,
        checked: Boolean(draft[key]),
        onChange: e => setField(key, e.target.checked),
      }),
      h('span', { className: 'agym-switch-track', 'aria-hidden': true })))

  const permLabel = perm === 'granted' ? t('settings.notifyPermGranted')
    : perm === 'denied' ? t('settings.notifyPermDenied')
      : perm === 'default' ? t('settings.notifyPermDefault')
        : t('settings.notifyPermUnsupported')

  return h('div', { className: 'agym-settings', 'data-embedded': embedded ? '' : undefined },
    !embedded && h('div', { className: 'agym-settings-head' },
      h('h2', { className: 'agym-settings-title' }, t('settings.title')),
      h('p', { className: 'agym-settings-sub' }, t('settings.subtitle'))),
    h('section', { className: 'agym-settings-group' },
      h('h3', { className: 'agym-settings-group-title' }, t('settings.group.timeouts')),
      numberField('chatTimeoutMin'),
      numberField('idleTimeoutMin'),
      numberField('questionTimeoutMin')),
    h('section', { className: 'agym-settings-group' },
      h('h3', { className: 'agym-settings-group-title' }, t('settings.group.retry')),
      numberField('maxRetries'),
      numberField('retryBaseDelaySec')),
    h('section', { className: 'agym-settings-group' },
      h('h3', { className: 'agym-settings-group-title' }, t('settings.group.quota')),
      numberField('quotaPollActiveSec'),
      numberField('quotaPollIdleSec'),
      numberField('quotaCacheTtlSec')),
    h('section', { className: 'agym-settings-group' },
      h('h3', { className: 'agym-settings-group-title' }, t('settings.group.notify')),
      boolField('notifyEnabled'),
      boolField('notifyWhenFocused'),
      h('div', { className: 'agym-setting-row' },
        h('div', { className: 'agym-setting-copy' },
          h('div', { className: 'agym-setting-label' }, t('settings.notifyPerm')),
          h('div', { className: 'agym-setting-hint' }, permLabel)),
        h('div', { className: 'agym-setting-inline-actions' },
          perm === 'default' && h('button', { type: 'button', className: 'agym-btn', onClick: onRequestPerm }, t('settings.notifyRequest')),
          perm === 'granted' && h('button', { type: 'button', className: 'agym-btn', onClick: onTestNotify }, t('settings.notifyTest'))))),
    h('div', { className: 'agym-settings-footer' },
      h('button', { type: 'button', className: 'agym-btn', disabled: busy, onClick: onResetDefaults }, t('settings.resetDefaults')),
      h('div', { className: 'agym-settings-footer-right' },
        feedback && h('span', { className: 'agym-settings-feedback', 'data-kind': feedback.kind, role: 'status' }, feedback.text),
        dirty && h('button', { type: 'button', className: 'agym-btn', disabled: busy, onClick: onDiscard }, t('settings.discard')),
        h('button', { type: 'button', className: 'agym-btn agym-btn-primary', disabled: busy || !dirty || hasError, onClick: onSave },
          busy ? t('settings.saving') : t('settings.save')))))
}

function bringWindowToFront(ctx, sessionId) {
  if (sessionId) {
    try { ctx.get?.('uiWorkspace')?.openSession?.(sessionId) } catch {}
  }
  try { window.focus() } catch {}
  try {
    if (typeof navigator !== 'undefined' && /electron/iu.test(navigator.userAgent) && typeof document !== 'undefined' && document.body) {
      const frame = document.createElement('iframe')
      frame.style.display = 'none'
      frame.src = 'dsh://open'
      document.body.append(frame)
      setTimeout(() => frame.remove(), 1000)
    }
  } catch {}
}

function makeClient() {
  return {
    inject: ['slots', 'locale', 'sessions', 'conversation', 'uiConversation', 'modelDirectories', 'inputTriggers', 'commandUi', 'remote', 'remote.commands'],
    apply(ctx) {
      const routes = createRoutes(() => window.localStorage)
      const catalog = createCatalog(fetchCatalog)
      const quota = createQuota(fetchQuota)
      const settings = createSettingsStore(fetchSettings, putSettings)
      const t = ctx.locale.bind(NS)
      const viewer = window.__DSH_LIVESHARE_VIEWER__ !== undefined
      let disposed = false
      const sessionTitleOf = (sessionId) => {
        if (!sessionId) return ''
        try { return ctx.sessions.list?.getSnapshot?.()?.byId?.[sessionId]?.title ?? '' } catch { return '' }
      }
      const emitNotices = (list) => {
        const prefs = settings.store.getSnapshot()
        if (disposed || viewer || !prefs.notifyEnabled || typeof Notification === 'undefined' || Notification.permission !== 'granted') return
        const pageActive = typeof document !== 'undefined' && !document.hidden && (typeof document.hasFocus !== 'function' || document.hasFocus())
        if (pageActive && !prefs.notifyWhenFocused) return
        for (const notice of list) {
          const formatted = formatSessionNotice(notice, sessionTitleOf(notice?.sessionId), t)
          if (!formatted) continue
          try {
            const opts = { ...(formatted.body ? { body: formatted.body } : {}), tag: `agy-notice-${notice.sessionId ?? ''}-${notice.seq ?? ''}` }
            const n = new Notification(formatted.title, opts)
            n.onclick = () => {
              n.close()
              bringWindowToFront(ctx, notice.sessionId)
            }
          } catch {}
        }
      }
      const activeSessions = createActiveSessions(fetchActiveSessions, emitNotices)
      const liveRuns = createLiveStore(
        fetchLive,
        () => { void quota.load(true); void activeSessions.sync(true) },
        (id, running) => activeSessions.mark(id, running),
      )
      const connection = observable(0)
      ctx.effect(() => ctx.locale.register(NS, DICT), `${NS}: locale`)
      ctx.effect(() => {
        if (typeof document === 'undefined' || !document.head) return () => {}
        const tag = document.createElement('style')
        tag.dataset.plugin = NS
        tag.textContent = STYLE
        document.head.append(tag)
        return () => tag.remove()
      }, `${NS}: style`)
      const live = (id, binding) => !disposed && !viewer && !!binding && ctx.sessions.binding(id) === binding
        && ctx.sessions.subagentAddress(id) === undefined && binding.session.getSnapshot().removed !== true
      const inputFor = binding => ctx.conversation.input.for(binding.ctx)
      const ensureNotificationPermission = () => {
        try {
          if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
            void Notification.requestPermission?.()
          }
        } catch {}
      }
      const getClaim = (id, binding, token = ROUTE_TOKEN) => ({
        name: ROUTE.slice(1), token, hint: t('route.hint'), attachments: true,
        async submit(text, scope, attachments) {
          const selection = live(id, binding) && binding.ctx === scope ? routes.forSession(id).getSnapshot() : null
          const prompt = stripExplicitRoute(text)
          // Even if Enter races the scheduled editor update, do not pass a
          // native slash command through the implicit AGY claim.
          if (selection && prompt.trimStart().startsWith('/')) return { kind: 'error', text: t('route.slash') }
          if (selection && (prompt.trim() || attachments.length)) ensureNotificationPermission()
          return sendClaim(ctx.remote, id, selection, prompt, attachments, t, (commandId) => liveRuns.watch(id, commandId))
        },
      })
      ctx.effect(() => () => { disposed = true; catalog.dispose(); quota.dispose(); settings.dispose(); activeSessions.dispose(); liveRuns.dispose(); routes.dispose(); connection.set(connection.getSnapshot() + 1); connection.clear() }, `${NS}: stores`)
      ctx.on('connection/reset', () => { connection.set(connection.getSnapshot() + 1); catalog.reset(); quota.reset(); settings.reset(); activeSessions.reset(); liveRuns.reset() })

      const events = ctx.uiConversation.events
      for (const definition of replayDefinitions(events)) ctx.effect(() => events.register(definition), `${NS}: ${definition.kind}`)
      ctx.effect(() => ctx.slots.inject(SLOT_NODE, () => ctx.slots.register({ name: SLOT_NODE, key: INPUT_NODE }, UserBubble)), `${NS}: user bubble`)
      function ActivityNodeView({ node, cwd, openFile, renderFactorySlot }) {
        const data = node?.data
        if (!data) return null
        const props = { ...data, cwd: data.cwd ?? cwd, live: false, openFile, t, renderFactorySlot }
        if (data.elapsedMs === undefined) return h(ActivityCard, props)
        const hasProcess = Boolean(data.tools.length || data.thought.trim() || data.thoughts?.length || data.droppedTools)
        return h(React.Fragment, null,
          h(ReplyProcess, { elapsedMs: data.elapsedMs, status: data.status, hasProcess, t },
            hasProcess && h(ActivityCard, { ...props, status: 'completed', diagnostic: '' })),
          data.diagnostic && h(ActivityCard, { status: data.status, diagnostic: data.diagnostic, live: false, t }))
      }
      ctx.effect(() => ctx.slots.inject(SLOT_NODE, () => ctx.slots.register({ name: SLOT_NODE, key: ACTIVITY_NODE }, ActivityNodeView)), `${NS}: activity node`)
      function FooterNodeView({ node, useChat }) {
        const reply = useChat(snapshot => snapshot.nodes.get(node.data.replyKey)?.data)
        if (typeof reply?.agyReply?.text !== 'string' || !reply.agyReply.text.trim()) return null
        return h(ReplyFooter, { key: node.data.replyId, replyId: node.data.replyId, reply, viewer, t })
      }
      ctx.effect(() => ctx.slots.inject(SLOT_NODE, () => ctx.slots.register({ name: SLOT_NODE, key: FOOTER_NODE }, FooterNodeView)), `${NS}: reply footer`)
      // The raw command card remains for live progress and errors; success is
      // shown by the durable activity/reply nodes. Do not register the legacy key.
      function CommandView({ node, sessionId, openFile, renderFactorySlot }) {
        return h(AgyCommandView, { node, sessionId, openFile, t, viewer, liveRuns, renderFactorySlot })
      }
      ctx.effect(() => ctx.slots.inject(SLOT_COMMAND, () => ctx.slots.register({ name: SLOT_COMMAND, key: COMMAND }, CommandView)), `${NS}: native command outcome`)
      if (viewer) return
      ctx.effect(() => ctx.inputTriggers.registerSource({
        trigger: '/', name: NS, showGroupTitle: false, candidates: async () => [], onPick: () => undefined,
        async matchClaim(session, token) {
          const id = session.sessionId, binding = ctx.sessions.binding(id)
          if (token === ROUTE && live(id, binding) && routes.forSession(id).getSnapshot()) return getClaim(id, binding)
        },
        async matchEnter(session, line) {
          const id = session.sessionId, binding = ctx.sessions.binding(id)
          if (tokenAtStart(line, ROUTE)) return { claim: getClaim(id, binding) }
          if (live(id, binding) && routes.forSession(id).getSnapshot()) {
            // Unrecognized slash input is not permission to send to either backend.
            throw new Error(t('route.slash'))
          }
        },
      }), `${NS}: slash route fallback`)
      function Activity({ sessionId, inputActions }) {
        const binding = ctx.sessions.binding(sessionId)
        useEffect(() => { if (live(sessionId, binding)) liveRuns.probe(sessionId) }, [sessionId, binding])
        useLayoutEffect(() => {
          if (!live(sessionId, binding)) return undefined
          const input = inputFor(binding)
          return bindComposer(binding.ctx, { state: input.state, actions: inputActions }, routes.forSession(sessionId),
            getClaim(sessionId, binding), () => live(sessionId, binding))
        }, [sessionId, binding, inputActions])
        return null // Shadows the multi-agent picker without adding a second icon.
      }
      function Seat(props) {
        const { sessionId } = props
        const binding = ctx.sessions.binding(sessionId)
        if (!live(sessionId, binding)) return null
        const input = inputFor(binding)
        const directory = ctx.modelDirectories.directoryFor(sessionId)
        return h(ModelSeat, { ...props, key: sessionId, t: props.t ?? t, input, directory, catalog, quota, connection,
          binding: () => live(sessionId, binding), route: routes.forSession(sessionId), resolveText: text => ctx.locale.resolveText(text),
          setRoute: value => live(sessionId, binding) && editable(input.state.getSnapshot()) && routes.set(sessionId, value) })
      }
      function QuotaSeat(props) {
        const { sessionId } = props
        const binding = ctx.sessions.binding(sessionId)
        if (!live(sessionId, binding)) return null
        return h(AgyComposerQuota, { key: sessionId, route: routes.forSession(sessionId), liveStore: liveRuns.forSession(sessionId), catalog, quota, settings, t: props.t ?? t })
      }
      function StatsSeat({ sessionId, useProjection, t: translate }) {
        const binding = ctx.sessions.binding(sessionId)
        if (!live(sessionId, binding) || typeof useProjection !== 'function') return null
        return h(AgyStats, { key: sessionId, route: routes.forSession(sessionId), store: liveRuns.forSession(sessionId),
          useProjection, t: translate ?? t })
      }
      function SidebarRunningSeat({ sessionId }) {
        const runningIds = useSyncExternalStore(activeSessions.store.subscribe, activeSessions.store.getSnapshot)
        useEffect(() => activeSessions.retain(), [])
        if (!sessionId || !runningIds.has(sessionId)) return null
        return h('span', { className: 'agym-sidebar-running', 'data-agy-running': '' },
          StateDot
            ? h(StateDot, { state: 'ongoing' })
            : h('span', { className: 'agym-spinner', 'aria-hidden': true }),
          h('span', { className: 'agym-sr-only' }, t('activity.running')))
      }
      function SettingsPage(props) {
        return h(AgySettingsSection, { settings, embedded: false, t: props.t ?? t })
      }
      function EmbeddedSettingsPage(props) {
        return h(AgySettingsSection, { settings, embedded: true, t: props.t ?? t })
      }
      ctx.effect(() => ctx.slots.inject(SLOT_SETTINGS_SECTION, () => ctx.slots.register({ name: SLOT_SETTINGS_SECTION, id: SETTINGS_SECTION_ID, order: 16, label: () => t('settings.nav'), locale: NS }, SettingsPage)), `${NS}: settings section`)
      ctx.effect(() => ctx.slots.inject(SLOT_SETTINGS_ICON, () => ctx.slots.register({ name: SLOT_SETTINGS_ICON, id: SETTINGS_SECTION_ID }, AgySettingsIcon)), `${NS}: settings icon`)
      ctx.effect(() => ctx.slots.inject(SLOT_BUNDLE_CONFIG, () => ctx.slots.register({ name: SLOT_BUNDLE_CONFIG, key: NS, locale: NS }, EmbeddedSettingsPage)), `${NS}: plugin bundle config`)
      ctx.effect(() => ctx.slots.inject(SLOT_SIDEBAR_LEADING, () => ctx.slots.register({ name: SLOT_SIDEBAR_LEADING, id: SIDEBAR_RUNNING_ID, order: 10, locale: NS }, SidebarRunningSeat)), `${NS}: sidebar running indicator`)
      ctx.effect(() => ctx.slots.inject(SLOT_DOCK, () => ctx.slots.register({ name: SLOT_DOCK, id: 'agy-model-menu-stats', order: 2, locale: NS }, StatsSeat)), `${NS}: composer statistics`)
      ctx.effect(() => ctx.slots.inject(SLOT_RIGHT, () => ctx.slots.register({ name: SLOT_RIGHT, id: QUOTA_SLOT_ID, order: 14, locale: NS }, QuotaSeat)), `${NS}: composer quota`)
      ctx.effect(() => ctx.slots.inject(SLOT_MODEL, () => ctx.slots.register({ name: SLOT_MODEL, priority: PRIORITY, locale: NS }, Seat)), `${NS}: unified model seat`)
      ctx.effect(() => ctx.slots.inject(SLOT_ACTIVITY, () => ctx.slots.register({ name: SLOT_ACTIVITY, priority: PRIORITY }, Activity)), `${NS}: composer route`)
    },
  }
}

function AgyCommandView({ node, sessionId, openFile, t, viewer, liveRuns, renderFactorySlot }) {
  const store = useMemo(() => (sessionId && !viewer ? liveRuns.forSession(sessionId) : null), [sessionId, viewer, liveRuns])
  const live = useSyncExternalStore(
    fn => (store ? store.subscribe(fn) : () => {}),
    () => (store ? store.getSnapshot() : null),
  )
  if (node?.outcome?.kind === 'error') {
    return h('div', { role: 'alert', className: 'agym-error-row' },
      h('span', { className: 'agym-error-dot', 'aria-hidden': true }),
      h('div', { className: 'agym-error-copy' },
        h('span', { className: 'agym-error-text' }, node.outcome.text)))
  }
  if (!live || (live.commandId && node?.commandId && live.commandId !== node.commandId)) return null
  return h(ActivityCard, {
    thought: live.thought ?? '', thoughts: live.thoughts ?? [], tools: live.tools ?? [], cwd: live.cwd, openFile, droppedTools: live.droppedTools ?? 0,
    live: true, hasText: Boolean(live.hasText), retry: live.retry ?? null, onCancel: () => void postCancel(sessionId), t, renderFactorySlot,
  })
}
