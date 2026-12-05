// 心情换装面板：四个页签（QQ / 抖音 / B站 / 通用），点一下开关就保存。
const PLATFORMS = [
  { id: 'qq', label: 'QQ', key: 'qq', fields: ['nickname', 'signature', 'avatar'], note: '昵称、签名、头像都能改；头像要先预览、再点确认才会真的上传。' },
  { id: 'douyin', label: '抖音', key: 'douyin', fields: ['nickname', 'signature', 'avatar'], note: '抖音资料操作已停用，只生成候选，不打开网页、不修改账号。' },
  { id: 'bilibili', label: 'B站', key: 'bili', fields: ['nickname', 'signature', 'avatar'], note: '昵称通过网页适配器写入并读回核验；签名能直接写（最多 70 字），头像预览确认后上传。' },
]
const FIELD_LABEL = { nickname: '昵称', signature: '签名', avatar: '头像' }
const KEY_OF = { nickname: 'Nickname', signature: 'Signature', avatar: 'Avatar' }
const INPUT_STYLE = {
  minWidth: 0,
  padding: '7px 9px',
  borderRadius: 8,
  border: '1px solid rgba(255,255,255,.14)',
  background: 'rgba(0,0,0,.22)',
  color: 'inherit',
  fontSize: 13,
  fontFamily: 'inherit',
}

// 面板接口一律走 POST + JSON：宿主 call() 的 GET 分支只适合空体，POST 才能把中文原样带过去。
const callPost = (p, body) => call(p, body || {})

return function MoodProfilePanel(props) {
  const settings = props.settings || {}
  const save = props.save
  const toast = props.toast
  const [tab, setTab] = React.useState('qq')
  const [st, setSt] = React.useState(null)
  const [ov, setOv] = React.useState({})
  const [txt, setTxt] = React.useState({})
  const [cand, setCand] = React.useState({})
  const [shot, setShot] = React.useState(null)
  const [themes, setThemes] = React.useState(null)
  const [note, setNote] = React.useState('')

  const say = (msg) => { setNote(msg); if (toast) toast(msg) }

  const val = (key) => (Object.prototype.hasOwnProperty.call(ov, key) ? ov[key] : settings[key])
  const on = (key) => {
    const v = val(key)
    if (v === undefined || v === null || v === '') return Boolean(settings[key])
    return Boolean(v)
  }
  const shown = (key, fb) => {
    const v = val(key)
    if (v === undefined || v === null || v === '') return String(fb === undefined ? '' : fb)
    return String(v)
  }

  async function refresh() {
    try {
      const r = await callPost('/status')
      if (!r || r.ok === false) throw new Error((r && r.message) || '读不到状态')
      setSt(r)
    } catch (e) {
      setNote('读取状态失败：' + e.message)
    }
  }

  React.useEffect(() => { refresh() }, [])

  async function setCfg(patch) {
    setOv((prev) => Object.assign({}, prev, patch))
    try {
      const r = await save(patch)
      if (r && r.ok === false) throw new Error(r.message || '保存失败')
      setNote('已保存')
      await refresh()
    } catch (e) {
      setNote('没存上：' + (e && e.message ? e.message : e))
      if (toast) toast('没存上：' + (e && e.message ? e.message : e))
    }
  }

  async function callRoute(path, body) {
    const r = body === undefined ? await call(path) : await call(path, body)
    return r || {}
  }

  async function applyText(pid, field, value) {
    try {
      const r = await callRoute('/field', { platform: pid, field: field, force: true, value: String(value || '') })
      say(r.message || (r.ok ? '改好了' : '没改成'))
      await refresh()
    } catch (e) { say('没改成：' + e.message) }
  }

  async function rollbackField(pid, field) {
    try {
      const r = await callRoute('/rollback', { platform: pid, field: field })
      say(r.message || (r.ok ? '恢复好了' : '没恢复成'))
      await refresh()
    } catch (e) { say('没恢复成：' + e.message) }
  }

  async function applyAll(pid) {
    try {
      const r = await callRoute('/apply', { platform: pid, force: true })
      say(r.message || (r.ok ? '换好了' : '没换成'))
      await refresh()
    } catch (e) { say('没换成：' + e.message) }
  }

  async function reloadCand(pid, field) {
    try {
      const r = await callRoute('/candidate?platform=' + encodeURIComponent(pid) + '&field=' + encodeURIComponent(field))
      if (!r || r.ok === false) throw new Error((r && r.message) || '没有候选')
      const v = (r.candidate && r.candidate[field]) || ''
      setCand((prev) => Object.assign({}, prev, { [pid + '.' + field]: v }))
      setTxt((prev) => Object.assign({}, prev, { [pid + '.' + field]: v }))
      say('换了个候选')
    } catch (e) { say('没换成候选：' + e.message) }
  }

  async function genAvatar(pid) {
    try {
      const r = await callRoute('/avatar/preview?platform=' + encodeURIComponent(pid))
      if (!r || r.ok === false) throw new Error((r && r.message) || '生不出来')
      setShot({ platform: pid, dataUrl: r.dataUrl || '', prompt: r.prompt || '' })
      say(r.message || '预览好了，确认再上传')
    } catch (e) { say('没生成出来：' + e.message) }
  }

  async function confirmAvatar(pid) {
    try {
      const r = await callRoute('/avatar/apply', { platform: pid, confirmed: true })
      say(r.message || (r.ok ? '换好了' : '没换成'))
      if (r.ok) setShot(null)
      await refresh()
    } catch (e) { say('没换成：' + e.message) }
  }

  function toggleRow(key, label, hint) {
    return h(ui.Row, { key: key, label: label, hint: hint },
      h(ui.Switch, { on: on(key), onChange: (v) => setCfg({ [key]: v }) }))
  }

  function numRow(key, label, hint, fallback) {
    return h(ui.Row, { key: key, label: label, hint: hint },
      h('input', {
        type: 'number',
        style: Object.assign({ width: 110 }, INPUT_STYLE),
        value: shown(key, fallback),
        onChange: (e) => setOv((prev) => Object.assign({}, prev, { [key]: e.target.value })),
        onBlur: (e) => setCfg({ [key]: Number(e.target.value) }),
      }))
  }

  function textRow(key, label, hint, fallback) {
    return h(ui.Row, { key: key, label: label, hint: hint },
      h('input', {
        type: 'text',
        style: Object.assign({ width: 170 }, INPUT_STYLE),
        value: shown(key, fallback),
        onChange: (e) => setOv((prev) => Object.assign({}, prev, { [key]: e.target.value })),
        onBlur: (e) => setCfg({ [key]: String(e.target.value) }),
      }))
  }

  function fieldRow(p, field) {
    const pid = p.id
    const cur = (p.current && p.current[field]) || ''
    const applied = (p.applied && p.applied[field]) || ''
    const canWrite = Boolean(p.writable && p.writable[field])
    const enabled = Boolean(p.fields && p.fields[field])
    const k = pid + '.' + field
    const listCand = (p.candidate && p.candidate[field]) || ''
    const base = cand[k] !== undefined ? cand[k] : listCand
    const value = txt[k] !== undefined ? txt[k] : base
    const head = h('div', { key: 'h', className: 'ab-flex', style: { flexWrap: 'wrap', gap: 8 } },
      h('b', null, FIELD_LABEL[field]),
      h('span', { className: 'ab-muted small' }, '现在：' + (cur || '读不到')),
      applied ? h('span', { className: 'ab-muted small' }, '上次改的：' + String(applied).slice(0, 24)) : null)
    const input = h('input', {
      key: 'i',
      type: 'text',
      style: Object.assign({ flex: 1 }, INPUT_STYLE),
      value: value,
      placeholder: canWrite ? '候选或自己写一句' : '候选（复制去网页改）',
      onChange: (e) => setTxt((prev) => Object.assign({}, prev, { [k]: e.target.value })),
    })
    const acts = h('div', { key: 'a', className: 'ab-flex', style: { gap: 8 } },
      h(ui.Btn, { small: true, onClick: () => reloadCand(pid, field) }, '换一个候选'),
      h(ui.Btn, { small: true, kind: 'primary', disabled: !canWrite || !enabled, onClick: () => applyText(pid, field, value) }, canWrite ? '应用' : '仅候选'),
      h(ui.Btn, { small: true, disabled: !applied, onClick: () => rollbackField(pid, field) }, '恢复上一套'))
    const tip = canWrite
      ? (enabled ? '' : '设置里这一项是关着的，打开上面的开关才能改。')
      : '这个平台没有这一项的写入接口，只能当候选。'
    return h('div', { key: k, style: { display: 'grid', gap: 8, padding: '12px 0', borderTop: '1px dashed rgba(255,255,255,.1)' } },
      head, input, acts, tip ? h('div', { className: 'ab-muted small' }, tip) : null)
  }

  function avatarBlock(p) {
    const canWrite = Boolean(p.writable && p.writable.avatar)
    const prompt = (p.candidate && p.candidate.avatarPrompt) || ''
    const mine = shot && shot.platform === p.id ? shot : null
    const kids = []
    if (mine && mine.dataUrl) kids.push(h('img', { key: 'img', src: mine.dataUrl, style: { width: 132, height: 132, borderRadius: 16, objectFit: 'cover', border: '1px solid rgba(255,255,255,.18)' } }))
    kids.push(h('div', { key: 'b', className: 'ab-flex', style: { gap: 8, flexWrap: 'wrap' } },
      h(ui.Btn, { small: true, onClick: () => genAvatar(p.id) }, mine ? '再生成一张' : '生成预览'),
      h(ui.Btn, { small: true, kind: 'primary', disabled: !canWrite || !mine, onClick: () => confirmAvatar(p.id) }, '确认上传'),
      mine ? h(ui.Btn, { small: true, onClick: () => setShot(null) }, '不要了') : null))
    kids.push(h('div', { key: 'p', className: 'ab-muted small' }, '提示词：' + (prompt || '（空）')))
    return h('div', { style: { display: 'grid', gap: 10, padding: '12px 0 4px' } }, kids)
  }

  function platformView(p) {
    const s0 = st && st.platforms ? st.platforms[p.id] : null
    if (!s0) return h(ui.Empty, { text: '还没读到模块状态，点右上「刷新状态」再试' })
    const gate = s0.gate || {}
    const switches = [toggleRow(p.key + 'Enabled', '启用这个平台', '关掉后' + p.label + '什么都不会动。')]
    for (const f of p.fields) {
      const canWrite = Boolean(s0.writable && s0.writable[f])
      const hint = canWrite
        ? (f === 'avatar' ? '仍然要先预览、再点确认，才会真的上传。' : '可以单项改，改完能一键恢复。')
        : '这个平台没有这一项的写入接口，只生成候选。'
      switches.push(toggleRow(p.key + KEY_OF[f], '允许' + (canWrite ? '修改' : '生成') + FIELD_LABEL[f], hint))
    }
    const rows = [fieldRow(s0, 'nickname'), fieldRow(s0, 'signature')]
    const use = h(ui.Btn, { small: true, kind: 'primary', onClick: () => applyAll(p.id) }, '按心情换这一套')
    const info = h('div', { className: 'ab-muted small', style: { lineHeight: 1.7 } },
      p.note,
      h('br'),
      '当前：' + (s0.current && s0.current.nickname ? s0.current.nickname : '（读不到）') + ' / ' + (s0.current && s0.current.signature ? s0.current.signature : '（签名读不到）'),
      h('br'),
      '节奏：' + (gate.ok ? '现在可以换' : (gate.message || '暂时不能换')) + ' · 今天已换 ' + (s0.todayCount || 0) + ' 次')
    return h('div', { style: { display: 'grid', gap: 14 } },
      h(ui.Card, { title: p.label + ' · 开关', icon: null }, h('div', { style: { display: 'grid', gap: 4 } }, switches)),
      h(ui.Card, { title: p.label + ' · 资料' }, rows),
      h(ui.Card, { title: p.label + ' · 头像' }, [avatarBlock(s0)]),
      h(ui.Card, { title: p.label + ' · 说明与一键' }, h('div', { style: { display: 'grid', gap: 10 } }, info, h('div', { className: 'ab-flex', style: { gap: 8 } }, use))))
  }

  function historyView() {
    const list = (st && Array.isArray(st.history) ? st.history : []).slice(-20).reverse()
    if (!list.length) return h('div', { className: 'ab-muted small' }, '还没有换装记录')
    return h('div', { style: { display: 'grid', gap: 6 } }, list.map((it, i) => {
      const label = PLATFORMS.find((p) => p.id === it.platform)
      const changes = (it.changes || []).map((c) => FIELD_LABEL[c.field] + '→' + String(c.to || '').slice(0, 20)).join('，')
      const when = it.at ? new Date(it.at).toLocaleString('zh-CN', { hour12: false }) : ''
      return h('div', { key: i, className: 'ab-muted small' }, when + ' · ' + (label ? label.label : it.platform || '') + ' · ' + (it.themeLabel || it.themeId || '') + '：' + (changes || '无变化'))
    }))
  }

  function generalView() {
    const s0 = st || {}
    const mode = shown('mode', 'suggest')
    return h('div', { style: { display: 'grid', gap: 14 } },
      h(ui.Card, { title: '通用 · 总开关与模式' },
        h('div', { style: { display: 'grid', gap: 4 } },
          toggleRow('enabled', '启用心情换装', '总开关。关掉后三个平台都不读心情、不改资料。'),
          h(ui.Row, { label: '工作模式', hint: '建议只生成候选；自主满足条件后自己写（只对可写的平台生效）；只观察只记录。' },
            h(ui.Seg, {
              value: mode,
              options: [{ value: 'suggest', label: '建议' }, { value: 'auto', label: '自主' }, { value: 'observe', label: '只观察' }],
              onChange: (v) => setCfg({ mode: v }),
            })))),
      h(ui.Card, { title: '通用 · 换装节奏' },
        h('div', { style: { display: 'grid', gap: 4 } },
          numRow('moodDeltaThreshold', '心情变化阈值', '和上次换装时的心情差够这个数才自动换（按平台各算各的）。', 18),
          numRow('cooldownHours', '两次之间至少隔几小时', '三个平台共用这个间隔，各自计时。', 6),
          numRow('dailyLimit', '每天每个平台最多换几次', '超过就不再自动换，手动点按钮不受限。', 2),
          textRow('quietHours', '安静时间', '例如 01:00-07:00，这段时间不自动换。', '01:00-07:00'),
          toggleRow('requireOwnerConfirm', '首次修改需要主人确认', '第一次换某个平台的资料前先问一句。'))),
      h(ui.Card, { title: '通用 · 主题' },
        h('div', { style: { display: 'grid', gap: 8 } },
          h('textarea', {
            style: Object.assign({ minHeight: 120, resize: 'vertical' }, INPUT_STYLE),
            value: themes === null ? String(settings.themesJson || '') : themes,
            placeholder: '留空用内置主题。格式见 README。',
            onChange: (e) => setThemes(e.target.value),
          }),
          h('div', { className: 'ab-flex', style: { gap: 8 } },
            h(ui.Btn, { small: true, kind: 'primary', onClick: () => setCfg({ themesJson: themes === null ? String(settings.themesJson || '') : themes }) }, '保存主题'),
            h(ui.Btn, { small: true, onClick: () => { setThemes(String(settings.themesJson || '')) } }, '撤回')))),
      h(ui.Card, { title: '通用 · 运行状态' },
        h('div', { style: { display: 'grid', gap: 8 } },
          h('div', { className: 'ab-muted small' },
            '版本 ' + (s0.version || '?') + ' · 心情 ' + ((s0.mood && s0.mood.label) || '读不到') + '（' + ((s0.mood && s0.mood.value) || 0) + '）· 主题 ' + ((s0.theme && s0.theme.label) || '?')),
          h('div', { className: 'ab-flex', style: { gap: 8 } },
            h(ui.Btn, { small: true, onClick: () => refresh() }, '刷新状态'),
            h(ui.Btn, { small: true, onClick: () => { setOv({}); setTxt({}); setCand({}); setShot(null); refresh() } }, '撤掉没保存的改动')))),
      h(ui.Card, { title: '通用 · 最近的换装' }, historyView()))
  }

  const tabs = [
    { value: 'qq', label: 'QQ' },
    { value: 'douyin', label: '抖音' },
    { value: 'bilibili', label: 'B站' },
    { value: 'general', label: '通用' },
  ]
  const active = PLATFORMS.find((p) => p.id === tab)

  return h('div', { style: { display: 'grid', gap: 14 } },
    h(ui.Card, {
      title: '心情换装',
      desc: '点一下开关就保存，不用再点「保存设置」。三个平台各在自己的页签里。',
      right: h(ui.Btn, { small: true, onClick: () => refresh() }, '刷新状态'),
    }, h('div', { style: { display: 'grid', gap: 10 } },
      h(ui.Seg, { value: tab, options: tabs, onChange: setTab }),
      note ? h('div', { className: 'ab-muted small' }, note) : null)),
    active ? platformView(active) : generalView())
}
