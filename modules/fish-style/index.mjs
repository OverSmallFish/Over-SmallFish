/**
 * 鱼鱼画风底座：把「她长什么样、什么心情画成什么样」固定下来。
 *
 * 插件每次生图都会把 imageGen.stylePrompt 拼在提示词最前面，可这份配置属于插件，
 * 升级、换模板、别人一键导入都可能把它冲掉。本模块把整套预设存在自己的模块数据里，
 * 再按开关把它同步进 imageGen.stylePrompt；被改掉会写回去，改之前先备份。
 *
 * 另外给心情换装（模块 id 里带 mood-profile）提供同角色的情绪提示词与参考图。
 */
import { composePrompt, createStore, DEFAULTS, freshPresets, listBackups, normalize } from './lib/store.js'
const ID = 'fish-style'
const VERSION = '1.0.0'
const API = 1
/** 从插件配置里读 imageGen 这一段（不写，只读）。 */
function imageGenOf(api) {
  try {
    const cfg = typeof api.config === 'function' ? api.config() : null
    const gen = cfg && typeof cfg === 'object' ? cfg.imageGen : null
    return gen && typeof gen === 'object' ? gen : {}
  } catch (error) {
    return {}
  }
}
/** 心情换装那边的人设图（插件 personas.look().image）。拿不到就返回 null。 */
function referenceImage(api) {
  try {
    const look = api.core && api.core.personas && typeof api.core.personas.look === 'function' ? api.core.personas.look() : null
    const image = look && look.image
    return image && typeof image.length === 'number' && image.length > 0 ? Buffer.from(image) : null
  } catch (error) {
    return null
  }
}
export default {
  id: ID,
  name: '鱼鱼画风底座',
  version: VERSION,
  api: API,
  panel: 'panel.js',
  description: '把她的角色外观、六种情绪场景、画风与生成约束存成一套可编辑的画风底座；自动守住插件生图的 imageGen.stylePrompt，被升级覆盖时写回去并留备份。',
  settings: [
    { key: 'enabled', type: 'switch', label: '启用画风底座', hint: '关掉后不再往插件的 stylePrompt 写东西，预设本身仍然保留。' },
    { key: 'guard', type: 'switch', label: '守住 stylePrompt', hint: '每 5 分钟检查一次：发现 stylePrompt 被改掉就写回画风底座，改之前先备份被覆盖的值。' },
    { key: 'guardEvery', type: 'number', label: '检查间隔（分钟）', hint: '1~60 分钟。', min: 1, max: 60, step: 1 },
    { key: 'autoBackup', type: 'switch', label: '改预设前自动备份', hint: '每次保存预设前先把上一版存进模块数据里的 backups/。' },
    { key: 'maxBackups', type: 'number', label: '最多保留几份备份', hint: '1~200 份，超出的删最旧的。', min: 1, max: 200, step: 1 },
    { key: 'roleProportion', type: 'switch', label: '比例规则单独生效', hint: '默认关：比例规则只写进本模块自己的预设，不塞进 stylePrompt，由心情换装按情绪决定。' },
    { key: 'extra', type: 'text', label: '额外补充', hint: '追加在每条提示词里的个人偏好，例如「不要画竖排文字」。' },
  ],
  setup(api) {
    const store = createStore(api.dataDir())
    const s = () => api.settings() || {}
    let lastGuardAt = 0
    let lastGuardNote = ''
    let lastGuardOk = true
    /** 当前预设：有文件用文件，没有就用内置默认。 */
    function presets() {
      return store.read() || normalize(freshPresets())
    }
    function savePresets(raw) {
      const current = store.read()
      let backupName = ''
      if (current && s().autoBackup !== false) {
        try { backupName = store.backup(current, s().maxBackups) } catch (error) { backupName = '' }
      }
      const next = store.write(normalize(raw))
      lastGuardAt = 0
      if (s().enabled !== false) applyToStylePrompt(next)
      return { presets: next, backup: backupName }
    }
    /** 写给插件：把底座拼成一句话，塞进 imageGen.stylePrompt。 */
    function stylePromptOf(p) {
      const parts = [
        [p.character, p.proportion, p.emotion, p.constraints].filter(Boolean).join(''),
        String(s().extra || '').trim(),
      ]
      return parts.filter(Boolean).join('')
    }
    function applyToStylePrompt(p) {
      const want = stylePromptOf(p)
      const gen = imageGenOf(api)
      const got = typeof gen.stylePrompt === 'string' ? gen.stylePrompt : ''
      if (got === want) {
        lastGuardOk = true
        lastGuardNote = '已经是最新，无需改写'
        lastGuardAt = Date.now()
        return { changed: false, prompt: want }
      }
      // 被别的来源改过：先留一份，再写回
      if (got.trim() && s().guard !== false) {
        try { store.backup({ ...p, schema: p.schema }, s().maxBackups) } catch (error) { /* 留不下也不挡 */ }
      }
      try {
        if (typeof api.setConfig !== 'function') throw new Error('宿主没有提供 setConfig，无法写入 imageGen.stylePrompt')
        api.setConfig({ imageGen: { stylePrompt: want } })
        const after = imageGenOf(api).stylePrompt
        if (after !== want) throw new Error('写入后回读不一致，已停止继续覆盖')
        lastGuardOk = true
        lastGuardNote = got.trim() ? '已写回（原值已备份）' : '已写入并回读确认'
      } catch (error) {
        lastGuardOk = false
        lastGuardNote = `写不进去：${error && error.message ? error.message : String(error)}`
      }
      lastGuardAt = Date.now()
      return { changed: true, prompt: want }
    }
    // 启动就对一次：刚装好是空的，装好就有；被插件覆盖了也在这里抢回来
    const initial = presets()
    if (s().enabled !== false) applyToStylePrompt(initial)
    api.every(Math.max(1, Math.min(60, Number(s().guardEvery) || 5)) * 60_000, () => {
      if (s().guard === false) return
      applyToStylePrompt(presets())
    })
    // ---- 路由都在 /aurabot/api/ext/fish-style/ 下 ----
    api.route('/status', async () => {
      const p = presets()
      const gen = imageGenOf(api)
      const got = typeof gen.stylePrompt === 'string' ? gen.stylePrompt : ''
      const want = stylePromptOf(p)
      return {
        ok: true,
        version: VERSION,
        enabled: s().enabled !== false,
        guard: s().guard !== false,
        guardEvery: Number(s().guardEvery) || 5,
        stylePrompt: {
          current: got,
          expected: want,
          inSync: got === want,
          length: got.length,
          conflicts: got.trim() && got !== want,
        },
        presets: p,
        reference: Boolean(referenceImage(api)),
        lastGuardAt,
        lastGuardOk,
        lastGuardNote,
        backups: listBackups(api.dataDir()).slice(0, 10),
        files: { presets: store.file, dataDir: api.dataDir() },
      }
    })
    api.route('/presets', async (req) => {
      if (!req || String(req.method || '').toUpperCase() !== 'POST') return { ok: true, presets: presets() }
      const body = (await api.core.http.body(req)) || {}
      const next = savePresets(body.presets || body)
      return { ok: true, presets: next.presets, backup: next.backup }
    })
    api.route('/reset', async (req) => {
      const keepStyle = req && String(req.method || '').toUpperCase() === 'POST' ? Boolean((await api.core.http.body(req) || {}).keepStyle) : false
      const next = savePresets(freshPresets())
      return { ok: true, presets: next.presets, backup: next.backup, keepStyle, note: keepStyle ? '只重置了预设' : '已重置并写回 stylePrompt' }
    })
    api.route('/style/apply', async () => {
      const r = applyToStylePrompt(presets())
      return { ok: true, ...r }
    })
    api.route('/style/restore', async () => {
      const r = applyToStylePrompt(presets())
      return { ok: true, ...r }
    })
    api.route('/prompt', async (req) => {
      const q = (api.core.http.query(req) || {})
      const text = composePrompt(presets(), {
        sceneId: q.scene || 'bright',
        compositionId: q.composition || 'avatar',
        extra: q.extra || '',
      })
      return { ok: true, prompt: text, length: text.length }
    })
    api.route('/backups', async (req) => {
      if (!req || String(req.method || '').toUpperCase() !== 'POST') return { ok: true, backups: listBackups(api.dataDir()) }
      const body = (await api.core.http.body(req)) || {}
      if (body.action === 'restore' && body.name) {
        const restored = store.readBackup(body.name)
        const r = savePresets(restored)
        return { ok: true, presets: r.presets, note: `已恢复 ${body.name}` }
      }
      if (body.action === 'delete' && body.name) {
        store.removeBackup(body.name)
        return { ok: true, backups: listBackups(api.dataDir()) }
      }
      return { ok: false, message: '不认识的操作' }
    })
    // ---- 对外控件：给心情换装等模块复用同一套角色设定 ----
    const control = {
      /** 按情绪场景拼一条生图提示词。scene 用内置 id（bright/soft/slow/curious/night/angry）或自定义 id。 */
      prompt(themeId, options = {}) {
        return composePrompt(presets(), { sceneId: themeId, compositionId: options.composition || 'avatar', extra: options.extra || '' })
      },
      /** 她的参考人设图，没有就 null。 */
      reference() {
        return referenceImage(api)
      },
      /** 当前整份预设。 */
      presets() {
        return presets()
      },
      /** 写进插件 stylePrompt 的那句原话。 */
      stylePrompt() {
        return stylePromptOf(presets())
      },
    }
    api.log?.info?.(`鱼鱼画风底座 ${VERSION} 已就绪：${listBackups(api.dataDir()).length} 份备份，stylePrompt ${imageGenOf(api).stylePrompt ? '已有内容' : '原来为空'}`)
    return control
  },
}
