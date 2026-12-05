/**
 * 鱼鱼画风底座 · 面板
 * 四个页签：角色与画风 / 情绪场景 / 拼接预览 / 守护与备份。
 * 面板只负责编辑与调用模块接口，「真正写进插件」都走 index.mjs。
 */

const TABS = [
  { value: 'base', label: '角色与画风' },
  { value: 'scenes', label: '情绪场景' },
  { value: 'preview', label: '拼接预览' },
  { value: 'guard', label: '守护与备份' },
]

const AREA = { width: '100%', minHeight: 84, resize: 'vertical', fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12, lineHeight: 1.6 }
const INPUT = { width: '100%' }
const CHIP_ON = { outline: '2px solid rgba(120,170,255,.6)' }
const MONO = { fontFamily: 'ui-monospace, Consolas, monospace' }
// 面板接口一律走 POST + JSON：宿主 call() 的 GET 分支传不了中文，POST 才能原样带过去。
const callGet = (p) => call(p)
const callPost = (p, body) => call(p, body || {})

return function FishStylePanel({ settings, save, toast }) {
  const [tab, setTab] = React.useState('base')
  const [st, setSt] = React.useState(null)
  const [draft, setDraft] = React.useState(null)
  const [busy, setBusy] = React.useState('')
  const [note, setNote] = React.useState('')
  const [sceneId, setSceneId] = React.useState('bright')
  const [compositionId, setCompositionId] = React.useState('avatar')
  const [extra, setExtra] = React.useState('')
  const [composed, setComposed] = React.useState('')
  const [backups, setBackups] = React.useState([])
  const [collapsed, setCollapsed] = React.useState({})

  const running = async (name, fn) => {
    setBusy(name)
    try {
      const r = await fn()
      if (r && r.ok === false) setNote(r.message || '没成功')
      else if (r && r.message) setNote(r.message)
      return r
    } catch (error) {
      setNote(String(error && error.message ? error.message : error))
      return null
    } finally {
      setBusy('')
    }
  }

  const refresh = () => running('status', async () => {
    const r = await callPost('/status')
    if (r && r.presets) {
      setSt(r)
      setDraft(JSON.parse(JSON.stringify(r.presets)))
    }
    return r
  })

  React.useEffect(() => { refresh() }, [])
  React.useEffect(() => { if (tab === 'guard') loadBackups() }, [tab])

  const cfg = settings || {}
  const setCfg = async (patch) => {
    if (typeof save === 'function') await save(patch)
    setNote('设置已保存')
  }

  const setField = (key, value) => setDraft((d) => (d ? { ...d, [key]: value } : d))
  const setScene = (i, key, value) => setDraft((d) => {
    if (!d) return d
    const scenes = d.scenes.slice()
    scenes[i] = { ...scenes[i], [key]: value }
    return { ...d, scenes }
  })
  const setComp = (i, key, value) => setDraft((d) => {
    if (!d) return d
    const comps = d.compositions.slice()
    comps[i] = { ...comps[i], [key]: value }
    return { ...d, compositions: comps }
  })

  const savePresets = () => running('save', async () => {
    if (!draft) return null
    const r = await call('/presets', { presets: draft })
    if (r && r.ok) {
      setNote(r.backup ? `已保存，上一版备份为 ${r.backup}` : '已保存')
      await refresh()
    }
    return r
  })

  const composeNow = (copy) => running('compose', async () => {
    const q = `?scene=${encodeURIComponent(sceneId)}&composition=${encodeURIComponent(compositionId)}&extra=${encodeURIComponent(extra)}`
    const r = await callPost('/prompt' + q)
    if (r && r.prompt) {
      setComposed(r.prompt)
      if (copy) {
        try {
          await navigator.clipboard.writeText(r.prompt)
          setNote('已复制到剪贴板')
        } catch (error) {
          setNote('浏览器不让直接写剪贴板，请手动选中复制')
        }
      }
    }
    return r
  })

  const applyStyle = () => running('apply', async () => {
    const r = await call('/style/apply', {})
    if (r && r.ok) setNote(r.changed ? '已写进插件的 stylePrompt' : '已经是最新，无需改写')
    await refresh()
    return r
  })

  const resetAll = () => running('reset', async () => {
    const r = await call('/reset', {})
    if (r && r.ok) { setNote('已恢复内置默认'); await refresh() }
    return r
  })

  const loadBackups = () => running('backups', async () => {
    const r = await callPost('/backups')
    if (r && r.backups) setBackups(r.backups)
    return r
  })

  const restoreBackup = (name) => running('restore-' + name, async () => {
    const r = await call('/backups', { action: 'restore', name })
    if (r && r.ok) { setNote(r.note || '已恢复'); await refresh(); await loadBackups() }
    return r
  })

  const deleteBackup = (name) => running('delete-' + name, async () => {
    const r = await call('/backups', { action: 'delete', name })
    if (r && r.ok && r.backups) setBackups(r.backups)
    return r
  })

  const baseTextRows = (d) => [
    { key: 'character', label: '角色外观', hint: '描述「她是谁」：发色、鳍耳、尾巴、服装。所有生图都从这里出发。' },
    { key: 'proportion', label: '比例规则', hint: 'Q 萌程度怎么跟着情绪走。' },
    { key: 'emotion', label: '情绪配色规则', hint: '背景、色调和光线怎么反映心情。' },
    { key: 'constraints', label: '生成约束', hint: '不要水印、不要文字、不要多角色这类。' },
  ]

  const baseRows = (d) => baseTextRows(d).map((row) => h(ui.Row, { key: row.key, label: row.label, hint: row.hint },
    h('textarea', { style: AREA, value: d[row.key] || '', onChange: (e) => setField(row.key, e.target.value) })))

  const compRows = (d) => h(ui.Row, { label: '构图预设', hint: '头像、半身、全身各一句，预览页里可以选。' },
    h('div', { style: { display: 'grid', gap: 8 } }, (d.compositions || []).map((c, i) => h('div', { key: c.id, style: { display: 'grid', gridTemplateColumns: '120px 1fr', gap: 8 } },
      h('input', { className: 'ab-input', style: INPUT, value: c.label || '', onChange: (e) => setComp(i, 'label', e.target.value) }),
      h('input', { className: 'ab-input', style: INPUT, value: c.text || '', onChange: (e) => setComp(i, 'text', e.target.value) })))))

  const saveRow = (text) => h(ui.Row, { hint: '保存在模块自己的模块数据里，插件升级不会覆盖。' },
    h(ui.Btn, { kind: 'primary', onClick: savePresets, disabled: busy === 'save' }, busy === 'save' ? '保存中…' : text))

  const sceneInputs = (s, i) => h('div', { style: { display: 'grid', gap: 8, marginTop: 8 } },
    h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 } },
      h('input', { className: 'ab-input', value: s.id, disabled: true, title: 'id 是心情换装用来对上的，不能改' }),
      h('input', { className: 'ab-input', value: s.label || '', onChange: (e) => setScene(i, 'label', e.target.value) }),
      h('input', { className: 'ab-input', value: s.mood || '', placeholder: '情绪：安静、疲惫、难过', onChange: (e) => setScene(i, 'mood', e.target.value) })),
    h('input', { className: 'ab-input', value: s.style || '', placeholder: '画风', onChange: (e) => setScene(i, 'style', e.target.value) }),
    h('textarea', { style: { ...AREA, minHeight: 60 }, value: s.scene || '', placeholder: '场景', onChange: (e) => setScene(i, 'scene', e.target.value) }))

  const sceneCard = (s, i) => {
    const open = !collapsed[s.id]
    const toggle = () => setCollapsed((c) => ({ ...c, [s.id]: open }))
    return h('div', { key: s.id, style: { border: '1px solid rgba(120,150,200,.25)', borderRadius: 10, padding: 10 } },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }, onClick: toggle },
        h('span', { style: { fontWeight: 600 } }, s.label || s.id),
        h('span', { className: 'ab-muted ab-small' }, `${s.id} · ${s.mood || '没写情绪'}`),
        h('span', { style: { marginLeft: 'auto' } }, open ? '收起' : '展开')),
      open ? sceneInputs(s, i) : null)
  }

  const sceneChip = (s) => h('button', {
    key: s.id,
    type: 'button',
    className: 'ab-btn' + (sceneId === s.id ? ' on' : ''),
    onClick: () => setSceneId(s.id),
    style: sceneId === s.id ? CHIP_ON : null,
  }, s.label || s.id)

  const compChip = (c) => h('button', {
    key: c.id,
    type: 'button',
    className: 'ab-btn' + (compositionId === c.id ? ' on' : ''),
    onClick: () => setCompositionId(c.id),
    style: compositionId === c.id ? CHIP_ON : null,
  }, c.label || c.id)

  const status = st && st.stylePrompt ? st.stylePrompt : null
  const list = backups.length ? backups : (st && st.backups ? st.backups : [])

  const backupRow = (b) => h('div', { key: b.name, style: { display: 'flex', alignItems: 'center', gap: 8 } },
    h('span', { className: 'ab-small', style: MONO }, `${b.name}（${b.size} 字节）`),
    h(ui.Btn, { small: true, onClick: () => restoreBackup(b.name), disabled: Boolean(busy) }, '恢复'),
    h(ui.Btn, { small: true, onClick: () => deleteBackup(b.name), disabled: Boolean(busy) }, '删除'))

  const baseCard = (d) => h(ui.Card, { title: '角色基准', desc: '这里是「她是谁」：外观、比例、情绪配色、生成约束与构图。改完点下面的保存。' },
    baseRows(d), compRows(d), saveRow('保存预设'))

  const scenesCard = (d) => h(ui.Card, { title: '六种情绪场景', desc: '心情换装的六个主题（晴天/柔软/低潮/好奇/夜行/雷雨）用这里的 id 对上的。点标题展开编辑。' },
    h('div', { style: { display: 'grid', gap: 10 } }, (d.scenes || []).map(sceneCard)),
    h('div', { style: { marginTop: 10 } }, h(ui.Btn, { kind: 'primary', onClick: savePresets, disabled: busy === 'save' }, '保存场景')))

  const previewCard = (d) => h(ui.Card, { title: '拼接预览', desc: '按顺序拼成一条完整提示词：角色 → 情绪 → 画风 → 场景 → 比例 → 配色 → 构图 → 约束。' },
    h(ui.Row, { label: '情绪场景' }, h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } }, (d.scenes || []).map(sceneChip))),
    h(ui.Row, { label: '构图' }, h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } }, (d.compositions || []).map(compChip))),
    h(ui.Row, { label: '这次想画', hint: '只影响这一次预览，不写进预设。' },
      h('input', { className: 'ab-input', value: extra, placeholder: '例如：捧着冒尖的米饭碗，回头看', onChange: (e) => setExtra(e.target.value) })),
    h(ui.Row, { hint: '预览用的是已保存的预设；别的页改了记得先保存。' },
      h('div', { style: { display: 'flex', gap: 8 } },
        h(ui.Btn, { kind: 'primary', onClick: () => composeNow(false), disabled: busy === 'compose' }, '看一下'),
        h(ui.Btn, { onClick: () => composeNow(true), disabled: busy === 'compose' }, '复制提示词'))),
    composed ? h('div', { style: { marginTop: 8 } },
      h('div', { className: 'ab-muted ab-small', style: { marginBottom: 4 } }, `共 ${composed.length} 字`),
      h('textarea', { style: { ...AREA, minHeight: 160 }, readOnly: true, value: composed })) : null)

  const guardCard = () => h(ui.Card, { title: '守护与备份', desc: '插件每次生图都会在提示词前面加上 stylePrompt。这里守住它，丢了就从备份找回来。' },
    status ? h(ui.Row, { label: '现在是同步的吗', hint: status.inSync ? '和画风底座完全一致。' : '和画风底座不一致：可能是插件升级覆盖了，或者有人在生图页手改过。' },
      h('span', { className: 'ab-pill' + (status.inSync ? '' : ' warn') }, status.inSync ? '已同步' : `不一样（${status.length} 字）`)) : null,
    status && !status.inSync ? h(ui.Row, { label: '插件里的内容', hint: '这是被覆盖后的现场，写回前会自动备份。' },
      h('textarea', { style: { ...AREA, minHeight: 80 }, readOnly: true, value: status.current || '（空）' })) : null,
    h(ui.Row, { label: '写回', hint: '把画风底座重新写进 imageGen.stylePrompt。' },
      h(ui.Btn, { kind: 'primary', onClick: applyStyle, disabled: busy === 'apply' }, '立即写回')),
    h(ui.Row, { label: '预设文件', hint: st && st.files ? st.files.presets : '' },
      h('span', { className: 'ab-muted ab-small' }, st && st.files ? st.files.dataDir : '')),
    h(ui.Row, { label: '备份', hint: '每次保存预设、或被别的东西覆盖时都会存一份。' },
      h('div', { style: { display: 'grid', gap: 6 } },
        list.map(backupRow),
        list.length ? null : h('span', { className: 'ab-muted ab-small' }, '还没有备份'))))

  const bodyOf = (d) => {
    if (tab === 'scenes') return scenesCard(d)
    if (tab === 'preview') return previewCard(d)
    if (tab === 'guard') return guardCard()
    return baseCard(d)
  }

  const card = draft && st
    ? bodyOf(draft)
    : h(ui.Card, null, h('div', { className: 'ab-muted' }, busy === 'status' ? '读取中…' : '等一下，正在读取画风底座…'))

  const setting = (key) => ({ on: Boolean(cfg[key]), onChange: (v) => setCfg({ [key]: v }) })
  const intBox = (key, min, max, fallback, step) => h('input', {
    className: 'ab-input', type: 'number', min: min, max: max, step: step || 1, value: cfg[key] || fallback,
    onChange: (e) => setCfg({ [key]: Math.max(min, Math.min(max, Number(e.target.value) || fallback)) }),
  })

  const subtitle = []
  subtitle.push(`模块 v${st ? st.version : '…'}`)
  subtitle.push(cfg.enabled === false ? '底座已关闭（不会写 stylePrompt）' : '底座开着')
  subtitle.push(cfg.guard === false ? '守护关着' : `每 ${cfg.guardEvery || 5} 分钟检查一次`)
  subtitle.push(st && st.reference ? '已找到她的人设图（心情换装会用它当参考）' : '没找到人设图')

  const tail = h(ui.Card, { title: '底座开关', desc: '这几项会立刻保存。', collapsible: true, defaultOpen: false },
    h(ui.Row, { label: '启用画风底座', hint: '关掉后不再往插件写 stylePrompt，预设仍然保留。' }, h(ui.Switch, setting('enabled'))),
    h(ui.Row, { label: '守住 stylePrompt', hint: '发现被覆盖就写回。' }, h(ui.Switch, setting('guard'))),
    h(ui.Row, { label: '检查间隔（分钟）', hint: '1~60。' }, intBox('guardEvery', 1, 60, 5)),
    h(ui.Row, { label: '改预设前自动备份', hint: '保存前一版到 backups/。' }, h(ui.Switch, setting('autoBackup'))),
    h(ui.Row, { label: '最多保留几份备份', hint: '1~200。' }, intBox('maxBackups', 1, 200, 20)),
    h(ui.Row, { label: '比例规则单独生效', hint: '默认关：比例规则只在本模块的预设里，不进 stylePrompt。' }, h(ui.Switch, setting('roleProportion'))),
    h(ui.Row, { label: '额外补充', hint: '追加到写进 stylePrompt 的那句话后面。' },
      h('input', { className: 'ab-input', value: cfg.extra || '', placeholder: '例如：不要画竖排文字', onChange: (e) => setCfg({ extra: e.target.value }) })))

  const buttons = h('div', { style: { display: 'flex', gap: 8, marginTop: 10 } },
    h(ui.Btn, { kind: 'primary', onClick: savePresets, disabled: Boolean(busy) }, '保存预设'),
    h(ui.Btn, { onClick: resetAll, disabled: Boolean(busy) }, '恢复内置默认'),
    h(ui.Btn, { onClick: () => { refresh(); if (toast) toast('已刷新') }, disabled: Boolean(busy) }, '刷新'))

  const noteRow = note ? h('div', { className: 'ab-note', style: { marginTop: 8 } }, note) : null

  return h('div', null,
    h(ui.Seg, { value: tab, options: TABS, onChange: setTab }),
    h('div', { className: 'ab-muted ab-small', style: { margin: '6px 0 10px' } }, subtitle.join(' · ')),
    card,
    tail,
    buttons,
    noteRow)
}
