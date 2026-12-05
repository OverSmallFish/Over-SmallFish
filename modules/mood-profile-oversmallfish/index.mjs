// 心情换装 2.0：QQ / 抖音 / B站 三平台各自独立
// - 每个平台独立开关、独立昵称/签名/头像开关、独立冷却、每日次数、安静时间、回滚记录
// - QQ：昵称、签名可单独写入；头像必须先出预览、主人确认后才上传
// - 抖音 / B站：每项独立生成候选、独立刷新、独立复制；写入未接入前不碰网页（不假装能写）
// - 面板走 /status + /candidate + /field + /apply + /rollback，聊天里 /换装 也可用
import { spawn } from 'node:child_process'

// 角色基准：只描述“她是谁”，不规定比例。Q萌还是正常比例，交给当下心情和场景决定。
const CHARACTER_BASE = '角色是蓝色长发的鲸鱼娘：及腰蓝长发、头顶呆毛、侧边鲸鱼鳍耳、身后鲸鱼尾巴，深蓝连衣裙配白色荷叶边围裙（围裙绣小鲸鱼）、蓝色蝴蝶结、白色蕾丝头饰，蓝眼带星星高光。'
// 画风规则：比例/Q萌程度由情绪决定；背景与光线跟随情绪（难过→阴郁、暗、下雨）。
const STYLE_RULE = '人物比例与Q萌程度由当下心情决定：开心、好奇时偏Q萌，安静、疲惫、难过时用正常少女比例，不做夸张大头娃娃。背景、色调和光线要能读出情绪：开心用明亮暖色，平淡用干净浅色，难过用阴郁冷色、阴天或细雨、暗光，生气用压迫感强的暗红或雷雨前的海面。画面无水印无文字无logo，不要多角色。'
const DEFAULT_THEMES = [
  { id: 'bright', label: '晴天鱼', keywords: ['开心', '兴奋', '高兴', '爽', '快乐', '发光'], nickname: '大肥鱼·今天发光', signature: '今天也有在认真开心。', avatarPrompt: '情绪是开心、雀跃。画风：日系精细插画，明亮通透的色彩。场景：黄昏海边的木质回廊，暖橙夕阳、海面反光、栏杆旁的花与灯笼，她笑着比耶。' },
  { id: 'soft', label: '软乎乎', keywords: ['安心', '亲近', '满足', '温柔', '放松'], nickname: '大肥鱼·软绵绵', signature: '想窝在温暖的地方发呆。', avatarPrompt: '情绪是放松、被照顾。画风：柔和水彩与奶油色调，轻薄的笔触。场景：奶油色的窗边室内，晨光透过白纱帘，软垫与冒着热气的米饭碗，她窝着安静看过来。' },
  { id: 'slow', label: '慢慢游', keywords: ['疲惫', '难过', '失落', '委屈', '累', '低落', '伤心', '安静'], nickname: '大肥鱼·慢慢游', signature: '今天游得有点慢，但还在往前。', avatarPrompt: '情绪是安静、疲惫、难过。画风：阴天光线的水彩与厚涂混合，低饱和冷色。场景：阴天细雨的灰蓝海边，湿漉的沙滩、远处雾中的灯塔，她垂着头慢慢走，眼神低落但仍往前。' },
  { id: 'curious', label: '探头中', keywords: ['好奇', '疑惑', '奇怪', '惊讶', '兴奋'], nickname: '大肥鱼·探头中', signature: '正在观察这个奇怪的世界。', avatarPrompt: '情绪是好奇、兴奋。画风：清透的厚涂，鲜亮但不刺眼。场景：白天热闹的海边集市，彩旗、小摊、远处鲸群的喷泉，她探出半个身子张望，眼睛发亮。' },
  { id: 'night', label: '夜行鱼', keywords: ['安静', '平静', '夜晚', '困', '思绪'], nickname: '大肥鱼·夜游中', signature: '夜里适合想一些白天没想完的事。', avatarPrompt: '情绪是平静、心思有点多。画风：低明度高对比的夜景厚涂，蓝色与微暖的灯光。场景：月色下的海边或深夜水族馆，巨大的鲸群剪影与水面光斑，她安静看着。' },
  { id: 'angry', label: '鼓成一团', keywords: ['生气', '愤怒', '烦', '火大', '憋屈'], nickname: '大肥鱼·鼓成一团', signature: '先冷静一下，再决定要不要说话。', avatarPrompt: '情绪是生气但不可怕。画风：压迫感强的暗红与铁灰，笔触粗糙。场景：雷雨前的暗红海面，乌云低卷、白浪拍岸，她抱着手臂鼓着脸，风把头发吹乱。' },
]

const MAX_NICK = 36
const MAX_SIGN = 80
const AVATAR_MAX_BYTES = 2 * 1024 * 1024
const BILI_NAV_API = 'https://api.bilibili.com/x/web-interface/nav'

const PLATFORMS = ['qq', 'douyin', 'bilibili']
const LABEL = { qq: 'QQ', douyin: '抖音', bilibili: 'B站' }
const FIELDS = ['nickname', 'signature', 'avatar']
const FIELD_LABEL = { nickname: '昵称', signature: '签名', avatar: '头像' }
const FIELD_KEY = { nickname: 'Nickname', signature: 'Signature', avatar: 'Avatar' }
// 每个平台真正能写的字段（真实账号）：QQ 三项都能写；B站有官方接口写签名和头像，昵称没有接口；
// 抖音没有任何资料写入能力，只生成候选。不要在能力表之外假装能写。
const WRITABLE_FIELDS = {
  qq: ['nickname', 'signature', 'avatar'],
  // 抖音只保留候选预览，不执行网页写入。
  douyin: [],
  // B站昵称通过网页适配器，签名/头像复用内置 bili 模块。
  bilibili: ['nickname', 'signature', 'avatar'],
}
const WRITABLE = { qq: true, douyin: false, bilibili: true }

/** 这个平台的这个字段能不能真的写进去（还要再过权限/开关/预览确认）。 */
function fieldWritable(id, field) {
  return (WRITABLE_FIELDS[id] || []).includes(field)
}
function writableAny(id) {
  return (WRITABLE_FIELDS[id] || []).length > 0
}

function asNum(v, fallback) {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

function cleanText(value, max) {
  return String(value || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, max)
}

function platformOf(v) {
  const s = String(v || '').toLowerCase()
  if (s === 'bili' || s === 'b站' || s === '哔哩哔哩') return 'bilibili'
  if (s === 'dy' || s === '抖音') return 'douyin'
  if (s === 'qq' || !s) return 'qq'
  return PLATFORMS.includes(s) ? s : ''
}

function parseThemes(raw, log) {
  if (!raw) return DEFAULT_THEMES
  try {
    const parsed = JSON.parse(String(raw))
    if (!Array.isArray(parsed)) throw new Error('主题必须是数组')
    const out = parsed.map((x, i) => ({
      id: cleanText(x?.id || `theme-${i + 1}`, 30),
      label: cleanText(x?.label || `主题 ${i + 1}`, 30),
      keywords: Array.isArray(x?.keywords) ? x.keywords.map((v) => cleanText(v, 20)).filter(Boolean) : [],
      nickname: cleanText(x?.nickname, MAX_NICK),
      signature: cleanText(x?.signature, MAX_SIGN),
      avatarPrompt: cleanText(x?.avatarPrompt, 400),
    })).filter((x) => x.nickname && x.signature)
    if (!out.length) throw new Error('没有有效主题')
    return out
  } catch (error) {
    log?.warn?.('[mood-profile] 主题 JSON 无效，使用内置主题：' + error.message)
    return DEFAULT_THEMES
  }
}

function stateLabel(state) {
  return cleanText(state?.label || state?.emotionTop?.label || state?.emotionTop?.key || '', 30)
}

function moodValue(state) {
  const value = Number(state?.value ?? state?.mood ?? state?.current)
  return Number.isFinite(value) ? value : null
}

function chooseTheme(state, themes) {
  const label = stateLabel(state)
  const hit = themes.find((t) => t.keywords.some((k) => label.includes(k)))
  if (hit) return hit
  const hour = new Date().getHours()
  if (hour >= 23 || hour < 7) return themes.find((t) => t.id === 'night') || themes[0]
  return themes.find((t) => t.id === 'soft') || themes[0]
}

function inQuietHours(raw, now = new Date()) {
  const text = String(raw || '').trim()
  const m = text.match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/)
  if (!m) return false
  const toMin = (h, min) => Math.min(23, Number(h)) * 60 + Math.min(59, Number(min))
  const start = toMin(m[1], m[2]); const end = toMin(m[3], m[4])
  const cur = now.getHours() * 60 + now.getMinutes()
  return start <= end ? cur >= start && cur < end : cur >= start || cur < end
}

function todayKey(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function imageBufferOk(buf) {
  return Buffer.isBuffer(buf) && buf.length > 0 && buf.length <= AVATAR_MAX_BYTES
}

// 生图接口只认 1024 见方这类尺寸，回来的 PNG 往往两三兆，而 QQ 头像有 2MB 上限。
// 大图先用本机 ffmpeg（面板「B站」页填的路径，或 PATH 里的 ffmpeg）缩成 512 的 JPEG 再交上去。
function ffmpegBin(api) {
  return String(api.config?.()?.bili?.ffmpegPath || '').trim() || 'ffmpeg'
}

function runFfmpeg(bin, args, input, timeoutMs = 25000) {
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(bin, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    } catch (error) {
      reject(error)
      return
    }
    const out = []
    const err = []
    let settled = false
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      fn(value)
    }
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL') } catch {}
      finish(reject, new Error('缩图超时'))
    }, timeoutMs)
    child.stdout.on('data', (d) => out.push(d))
    child.stderr.on('data', (d) => { if (err.length < 40) err.push(d) })
    child.on('error', (error) => finish(reject, error))
    child.on('close', (code) => {
      if (code !== 0) {
        finish(reject, new Error(`ffmpeg 退出码 ${code}：${Buffer.concat(err).toString('utf8').trim().slice(0, 200)}`))
        return
      }
      finish(resolve, Buffer.concat(out))
    })
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })
}

async function shrinkForAvatar(api, buf) {
  if (!Buffer.isBuffer(buf) || !buf.length || buf.length <= AVATAR_MAX_BYTES) return buf
  const out = await runFfmpeg(ffmpegBin(api), [
    '-hide_banner', '-loglevel', 'error',
    '-i', 'pipe:0',
    '-vf', 'scale=512:512:force_original_aspect_ratio=decrease',
    '-q:v', '4', '-f', 'image2pipe', '-vcodec', 'mjpeg', 'pipe:1',
  ], buf)
  return out.length ? out : buf
}

function biliCredential(api) {
  const b = api.config?.()?.bili || {}
  const cookie = String(b.cookie || [b.sessdata && `SESSDATA=${b.sessdata}`, b.biliJct && `bili_jct=${b.biliJct}`, b.dedeUserId && `DedeUserID=${b.dedeUserId}`].filter(Boolean).join('; ')).trim()
  return cookie.includes('SESSDATA=') ? { cookie, csrf: String(b.biliJct || (cookie.match(/bili_jct=([0-9a-f]{32})/i) || [])[1] || '') } : null
}

async function biliNav(api) {
  const c = biliCredential(api)
  if (!c) return { ok: false, message: 'B站没有配置有效 Cookie' }
  try {
    const r = await fetch(BILI_NAV_API, { headers: { cookie: c.cookie, 'user-agent': 'Mozilla/5.0', referer: 'https://www.bilibili.com/' }, signal: AbortSignal.timeout(15000) })
    const j = await r.json()
    if (j.code !== 0) return { ok: false, message: `B站资料读取失败（${j.code}）` }
    const d = j.data || {}
    return { ok: true, nickname: String(d.uname || ''), signature: String(d.sign || ''), avatar: String(d.face || ''), mid: String(d.mid || '') }
  } catch (error) { return { ok: false, message: 'B站资料读取失败：' + error.message } }
}

/**
 * B站的签名/头像写入直接复用它自己模块里的实现（createBili 的 setSign / setAvatar），
 * 不重写 HTTP、不碰 Cookie 细节，也不会因为插件升级而失效；拿不到就老实说不可用。
 */
function biliLib(api) {
  try {
    const lib = api.use?.('bili')
    return lib && typeof lib.setSign === 'function' && typeof lib.setAvatar === 'function' ? lib : null
  } catch { return null }
}

/** 面板/命令发起的 B站写入要再过一遍「权限」页的开关：off 一律拒绝。 */
function biliPerm(api, key) {
  const p = String(api.config?.()?.profilePerms?.[key] || 'owner')
  if (p === 'off') return { ok: false, message: '面板「权限」页把这个操作关掉了' }
  return { ok: true }
}

export default {
  id: 'mood-profile-oversmallfish',
  name: '心情换装（小鲸鱼版）',
  version: '2.4.0',
  api: 1,
  description: '按心情给 QQ / 抖音 / B站分别准备资料，全部设置收在面板的 QQ / 抖音 / B站 / 通用四个页签里，点一下就存。QQ 昵称、签名、头像，B站签名、头像都能单项改（头像先生成预览、确认后才上传）；抖音已停用资料写入，只生成候选、不打开网页；B站昵称通过网页适配器，签名/头像走内置接口。头像按人设图生成，画风与背景跟着心情走。',
  panel: 'panel.js',
  defaults: {
    enabled: true,
    mode: 'suggest',
    qqEnabled: true,
    qqNickname: true,
    qqSignature: true,
    qqAvatar: false,
    douyinEnabled: true,
    douyinNickname: true,
    douyinSignature: true,
    douyinAvatar: false,
    biliEnabled: true,
    biliNickname: true,
    biliSignature: true,
    biliAvatar: false,
    moodDeltaThreshold: 18,
    cooldownHours: 6,
    dailyLimit: 2,
    quietHours: '01:00-07:00',
    requireOwnerConfirm: true,
    themesJson: '',
    state: {},
    history: [],
  },
  settings: [],

  setup(api) {
    const settings = () => api.settings() || {}
    const mood = () => { try { return api.use?.('mood') } catch { return null } }
    const ownerQQ = () => String(api.config?.()?.ownerQQ || '')
    const themes = () => parseThemes(settings().themesJson, api.log)
    const current = () => {
      try { return mood()?.state?.() || {} }
      catch { return {} }
    }
    const imagegen = () => { try { return api.use?.('imagegen') } catch { return null } }
    let pendingAvatar = null
    let pendingPlatform = ''

    // 人设图：插件把人设图的参考位存在 personas 里，生图时一起传进去，形象才连贯。
    function personaLook() {
      try { return api.core?.personas?.look?.() || {} } catch { return {} }
    }
    function avatarPromptFor(theme) {
      const look = personaLook()
      const appearance = typeof look.appearance === 'string' ? look.appearance.trim() : ''
      const scene = theme?.avatarPrompt || `情绪是${theme?.label || '平静'}，场景按这个情绪选一个贴合的海边画面。`
      const parts = [CHARACTER_BASE]
      if (appearance) parts.push(`已经记下的外貌：${appearance}`)
      parts.push(scene)
      parts.push(STYLE_RULE)
      parts.push('正方形构图，胸部以上到半身，脸和发型清楚，适合当头像。')
      return { prompt: parts.join('\n'), image: look.image && Buffer.isBuffer(look.image) ? look.image : null }
    }

    const pState = (id) => (settings().state || {})[id] || {}

    // 1.x 把冷却/次数/历史存在 ext 根上；迁移到 state.qq，避免升级后计数清零重复换装。
    function migrateLegacy() {
      const st = settings()
      if (st.state?.qq?.lastAppliedAt || !st.lastAppliedAt) return false
      const lastNick = String(st.lastHistoryNickname || '')
      const applied = {}
      const changes = []
      for (const h of Array.isArray(st.history) ? st.history : []) {
        if (h.nickname) { applied.nickname = h.nickname; changes.push({ field: 'nickname', from: '', to: h.nickname }) }
        if (h.signature) { applied.signature = h.signature; changes.push({ field: 'signature', from: '', to: h.signature }) }
      }
      const history = (Array.isArray(st.history) ? st.history : []).map((h) => ({
        platform: 'qq',
        at: Number(h.at) || 0,
        themeId: h.themeId || '',
        themeLabel: h.themeLabel || '',
        changes: [
          h.nickname ? { field: 'nickname', from: '', to: h.nickname } : null,
          h.signature ? { field: 'signature', from: '', to: h.signature } : null,
        ].filter(Boolean),
      }))
      api.saveSettings?.({
        state: {
          ...(st.state || {}),
          qq: {
            applied: { ...applied, ...(lastNick ? { nickname: lastNick } : {}) },
            lastAppliedAt: Number(st.lastAppliedAt) || 0,
            lastMoodValue: Number(st.lastMoodValue) || 0,
            todayKey: String(st.todayKey || ''),
            todayCount: Number(st.todayCount) || 0,
          },
        },
        history,
      })
      return true
    }
    if (migrateLegacy()) api.log?.info?.('[mood-profile] 已把 1.x 的冷却/次数/历史迁移到 QQ 平台')

    function platformEnabled(st, id) { return st[id + 'Enabled'] !== false }

    function fieldEnabled(st, id, field) {
      return field === 'avatar' ? st[id + 'Avatar'] === true : st[id + FIELD_KEY[field]] !== false
    }

    function candidateFor(id, theme) {
      const nickname = id === 'bilibili' ? `大肥鱼·${theme.label}` : `${theme.label} · 大肥鱼`
      const signature = id === 'douyin' ? `在${theme.label}里继续游：${theme.signature}` : theme.signature
      return {
        nickname: cleanText(nickname, MAX_NICK),
        signature: cleanText(signature, MAX_SIGN),
        avatarPrompt: avatarPromptFor(theme).prompt,
      }
    }

    async function biliWeb(api, action) {
      let browser = null
      try { browser = api.use?.('browser-ops') } catch {}
      if (!browser || typeof browser.launch !== 'function') return { ok: false, code: 'bili-browser-unavailable', message: 'B站网页适配器需要 browser-ops 的专用 CDP 浏览器' }
      const nav = await biliNav(api)
      if (!nav.ok || !nav.mid) return { ok: false, code: 'bili-login-required', message: nav.message || 'B站登录态无效，停止网页操作' }
      const opened = await browser.launch('B站资料网页适配器')
      if (!opened?.ok) return opened
      const page = await browser.navigate(`https://space.bilibili.com/${encodeURIComponent(nav.mid)}/setting`)
      if (!page?.ok) return page
      const snap = await browser.snapshot({ mode: 'dom', maxChars: 12000 })
      const text = String(snap?.text || '')
      if (/验证码|安全验证|登录后|请先登录|扫码登录/i.test(text)) return { ok: false, code: 'bili-login-or-captcha', message: 'B站网页出现登录墙或验证码，已停止' }
      return action(browser, nav, text)
    }

    async function biliWebNickname(value) {
      const text = cleanText(value, MAX_NICK)
      if (!text) return { ok: false, message: '昵称候选为空，没有改' }
      return biliWeb(api, async (browser, nav, pageText) => {
        const result = await browser.evaluate(`(() => {
          const els = [...document.querySelectorAll('button,a,[role=button]')];
          const hit = els.find(e => /修改资料|编辑资料/.test((e.innerText||e.textContent||'').trim()));
          if (!hit) return {ok:false, reason:'edit-not-found'}; hit.click(); return {ok:true};
        })()`)
        if (!result?.ok) return { ok: false, code: 'bili-page-ambiguous', message: 'B站个人资料页没有唯一的「修改资料」入口，已停止' }
        await new Promise((r) => setTimeout(r, 500))
        const filled = await browser.evaluate(`(() => {
          const xs = [...document.querySelectorAll('input')].filter(e => e.offsetParent !== null);
          const x = xs.find(e => /昵称|用户名|name/i.test(e.placeholder||e.getAttribute('aria-label')||e.name||''));
          if (!x || xs.filter(e => /昵称|用户名|name/i.test(e.placeholder||e.getAttribute('aria-label')||e.name||'')).length !== 1) return {ok:false};
          const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; s.call(x, ${JSON.stringify(text)}); x.dispatchEvent(new Event('input',{bubbles:true})); x.dispatchEvent(new Event('change',{bubbles:true})); return {ok:true};
        })()`)
        if (!filled?.ok) return { ok: false, code: 'bili-page-ambiguous', message: 'B站资料页昵称输入框不唯一或不存在，已停止' }
        const saved = await browser.evaluate(`(() => { const xs=[...document.querySelectorAll('button,[role=button]')].filter(e=>e.offsetParent!==null); const ys=xs.filter(e=>/保存|提交|确认/.test((e.innerText||e.textContent||'').trim())); if(ys.length!==1)return {ok:false}; ys[0].click(); return {ok:true}; })()`)
        if (!saved?.ok) return { ok: false, code: 'bili-page-ambiguous', message: 'B站资料页保存按钮不唯一，已停止' }
        await new Promise((r) => setTimeout(r, 800))
        const verify = await browser.evaluate(`(() => { const t=document.body.innerText||''; return {ok:t.includes(${JSON.stringify(text)}), text:t.slice(0,12000)} })()`)
        if (!verify?.ok) return { ok: false, code: 'bili-verify-failed', message: 'B站昵称写入后读回未核验到目标值，已停止' }
        return { ok: true, nickname: text, message: 'B站昵称已通过网页写入并读回核验' }
      })
    }

    async function currentOf(id) {
      if (id === 'douyin') return { ok: true, readonly: true, message: '抖音已停用资料写入，只保留候选预览。' }
      if (id === 'qq') {
        const onebot = api.core?.onebot
        if (!onebot?.call) return { ok: false, message: 'QQ 网关接口不可用' }
        try {
          const r = await onebot.call('get_login_info', {}, { timeoutMs: 8000 })
          const d = r?.data || r || {}
          return { ok: true, nickname: String(d.nickname || ''), signature: String(pState('qq').applied?.signature || ''), note: '签名是上次改完记下的值，QQ 没有读签名的接口。' }
        } catch (error) { return { ok: false, message: '读取 QQ 资料失败：' + error.message } }
      }
      if (id === 'bilibili') return biliNav(api)
      return { ok: false, message: '未知平台' }
    }

    function gateFor(id, { force = false } = {}) {
      const st = settings(); const ps = pState(id); const now = new Date()
      if (st.enabled === false) return { ok: false, code: 'disabled', message: '心情换装总开关没打开' }
      if (!platformEnabled(st, id)) return { ok: false, code: 'platform-disabled', message: `${LABEL[id]}这个平台没打开` }
      if (st.mode === 'observe') return { ok: false, code: 'observe', message: '当前是只观察模式，不会修改资料' }
      if (!writableAny(id)) return { ok: false, code: 'write-not-ready', message: `${LABEL[id]}写入还没接入，只生成候选` }
       if (id === 'bilibili' && !biliLib(api)) return { ok: false, code: 'bili-unavailable', message: 'B站模块没在跑，暂时不能写 B站资料' }
      if (!force && inQuietHours(st.quietHours, now)) return { ok: false, code: 'quiet', message: '现在是安静时间，不自动换装' }
      const last = Number(ps.lastAppliedAt) || 0
      const cooldown = Math.max(0, asNum(st.cooldownHours, 6)) * 3600000
      if (!force && last && Date.now() - last < cooldown) return { ok: false, code: 'cooldown', message: `还在冷却中，距离下次换装约 ${Math.ceil((cooldown - (Date.now() - last)) / 3600000)} 小时` }
      const key = todayKey(now); const count = ps.todayKey === key ? Number(ps.todayCount) || 0 : 0
      if (!force && count >= Math.max(1, Math.round(asNum(st.dailyLimit, 2)))) return { ok: false, code: 'daily-limit', message: '这个平台今天的换装次数已用完' }
      const threshold = Math.max(0, asNum(st.moodDeltaThreshold, 18)); const val = moodValue(current()); const old = Number(ps.lastMoodValue)
      if (!force && val != null && Number.isFinite(old) && Math.abs(val - old) < threshold) return { ok: false, code: 'mood-threshold', message: '心情变化还没达到换装阈值' }
      return { ok: true, count }
    }

    function remember(id, changes, theme) {
      const st = settings()
      if (!changes.length) return
      const ps = pState(id); const applied = { ...(ps.applied || {}) }
      for (const c of changes) applied[c.field] = c.to
      const key = todayKey()
      const state = {
        ...(st.state || {}),
        [id]: {
          ...ps,
          applied,
          lastAppliedAt: Date.now(),
          lastMoodValue: moodValue(current()),
          todayKey: key,
          todayCount: (ps.todayKey === key ? Number(ps.todayCount) || 0 : 0) + 1,
        },
      }
      const history = [...(Array.isArray(st.history) ? st.history : []), {
        platform: id, at: Date.now(), themeId: theme?.id || '', themeLabel: theme?.label || '', changes,
      }].slice(-80)
      api.saveSettings({ state, history })
    }

    async function generateAvatar({ platform = 'qq', theme: forcedTheme = null } = {}) {
      const st = settings()
      const pid = platformOf(platform) || 'qq'
      if (!platformEnabled(st, pid)) return { ok: false, code: 'platform-disabled', message: `${LABEL[pid]}这个平台没打开` }
      if (fieldEnabled(st, pid, 'avatar') !== true) return { ok: false, code: 'avatar-disabled', message: `${LABEL[pid]}头像修改没有打开` }
      if (!fieldWritable(pid, 'avatar')) return { ok: false, code: 'write-not-ready', message: `${LABEL[pid]}头像没有可用的写入接口，只生成提示词` }
      if (pid === 'bilibili') {
        const perm = biliPerm(api, 'biliAvatar')
        if (!perm.ok) return perm
        if (!biliLib(api)) return { ok: false, code: 'bili-unavailable', message: 'B站模块没在跑，暂时不能改 B站头像' }
      }
      const gen = imagegen()
      if (!gen || typeof gen.generate !== 'function') return { ok: false, code: 'imagegen-unavailable', message: '生图模块不可用' }
      const theme = forcedTheme || chooseTheme(current(), themes())
      const made = avatarPromptFor(theme)
      const prompt = made.prompt
      try {
        const raw = await gen.generate(prompt, { shape: 'square', size: '1024x1024', ...(made.image ? { image: made.image } : {}) })
        const buf = await shrinkForAvatar(api, raw)
        if (!imageBufferOk(buf)) return { ok: false, message: `生成的头像为空或超过 2MB，未修改 ${LABEL[pid]} 头像` }
        pendingAvatar = { buffer: buf, prompt, themeId: theme.id, createdAt: Date.now(), usedReference: Boolean(made.image) }
        pendingPlatform = pid
        return { ok: true, platform: pid, prompt, bytes: buf.length, themeId: theme.id, usedReference: Boolean(made.image), message: made.image ? '头像已按人设图生成，必须先看到预览并点确认后才会真正上传' : '头像已生成（没找到人设图，只按文字生成），必须先看到预览并点确认后才会真正上传' }
      } catch (error) {
        return { ok: false, message: `生成头像失败，未修改 ${LABEL[pid]} 头像：` + error.message }
      }
    }

    async function uploadPendingAvatar(confirmed) {
      if (!confirmed) return { ok: false, code: 'confirm-required', message: '头像修改必须主人确认' }
      const made = pendingAvatar
      if (!made || !imageBufferOk(made.buffer) || Date.now() - made.createdAt > 10 * 60_000) {
        return { ok: false, code: 'avatar-preview-required', message: '请先生成并查看最新头像预览；预览超过 10 分钟需要重新生成' }
      }
      const pid = pendingPlatform || 'qq'
      const cfg = api.config() || {}
      if (cfg.dryRun || cfg.debug) return { ok: true, simulated: true, message: '试运行或调试模式：头像已生成，但不会上传' }
      if (pid === 'bilibili') {
        const lib = biliLib(api)
        if (!lib) return { ok: false, code: 'bili-unavailable', message: 'B站模块没在跑，头像没有上传' }
        let r = null
        try {
          r = await lib.setAvatar(Buffer.from(made.buffer))
        } catch (error) {
          return { ok: false, message: 'B站头像上传失败，未自动重试：' + error.message }
        }
        if (r && r.ok === false) return { ok: false, message: 'B站头像没换成：' + (r.message || '接口拒绝') }
        pendingAvatar = null; pendingPlatform = ''
        remember('bilibili', [{ field: 'avatar', from: '', to: `image:${made.themeId}` }], themes().find((t) => t.id === made.themeId))
        return { ok: true, message: 'B站头像已换好', bytes: made.buffer.length }
      }
      const onebot = api.core?.onebot
      if (!onebot?.call) return { ok: false, message: 'QQ 网关接口不可用，未上传头像' }
      try {
        await onebot.call('set_qq_avatar', { file: 'base64://' + made.buffer.toString('base64') }, { timeoutMs: 30000 })
      } catch (error) {
        return { ok: false, message: 'QQ 头像上传失败，未自动重试：' + error.message }
      }
      pendingAvatar = null; pendingPlatform = 'qq'
      remember('qq', [{ field: 'avatar', from: '', to: `image:${made.themeId}` }], themes().find((t) => t.id === made.themeId))
      return { ok: true, message: 'QQ 头像已换好', bytes: made.buffer.length }
    }

    async function applyField(id, field, { force = false, confirmed = false, value = '' } = {}) {
      const pid = platformOf(id)
      if (!pid) return { ok: false, message: '未知平台' }
      if (!FIELDS.includes(field)) return { ok: false, message: '未知字段' }
      const st = settings()
      if (st.enabled === false) return { ok: false, code: 'disabled', message: '心情换装总开关没打开' }
      if (!platformEnabled(st, pid)) return { ok: false, code: 'platform-disabled', message: `${LABEL[pid]}这个平台没打开` }
      if (!fieldEnabled(st, pid, field)) return { ok: false, code: 'field-disabled', message: `${LABEL[pid]}的${FIELD_LABEL[field]}没有打开` }
      if (!fieldWritable(pid, field)) {
        return { ok: false, code: 'write-not-ready', message: `${LABEL[pid]}的${FIELD_LABEL[field]}没有可用的写入接口（B站昵称官网都只能网页改）：现在只生成候选，可以复制过去。` }
      }
      if (pid === 'douyin') return { ok: false, code: 'write-disabled', message: '抖音资料写入已停用，只生成候选，不会打开网页或修改账号' }
      if (field === 'avatar') return uploadPendingAvatar(confirmed)
      if (pid === 'bilibili') {
        if (field === 'nickname') {
          const themeN = chooseTheme(current(), themes())
          const candN = candidateFor('bilibili', themeN)
          const textN = cleanText(value || candN.nickname || '', MAX_NICK)
          const resultN = await biliWebNickname(textN)
          if (!resultN.ok) return resultN
          const beforeN = String(pState('bilibili').applied?.nickname || '')
          remember('bilibili', [{ field: 'nickname', from: beforeN, to: textN }], themeN)
          return { ok: true, message: 'B站昵称已通过网页写入并读回核验', value: textN, theme: themeN }
        }
        const perm = biliPerm(api, 'biliSign')
        if (!perm.ok) return perm
        const lib = biliLib(api)
        if (!lib) return { ok: false, code: 'bili-unavailable', message: 'B站模块没在跑，暂时不能改 B站签名' }
        const theme0 = chooseTheme(current(), themes())
        const cand0 = candidateFor('bilibili', theme0)
        const text0 = cleanText(value || cand0.signature || '', 70)
        if (!text0) return { ok: false, message: '候选是空的，没有改' }
        const cfgb = api.config() || {}
        if (cfgb.dryRun || cfgb.debug) return { ok: true, simulated: true, value: text0, message: '试运行或调试模式：没有真的改 B站签名' }
        const beforeB = String(pState('bilibili').applied?.signature || '')
        let rb = null
        try { rb = await lib.setSign(text0) } catch (error) { return { ok: false, message: 'B站签名修改失败，未自动重试：' + error.message } }
        if (rb && rb.ok === false) return { ok: false, message: 'B站签名没改成：' + (rb.message || '接口拒绝') }
        remember('bilibili', [{ field: 'signature', from: beforeB, to: text0 }], theme0)
        return { ok: true, message: `B站${FIELD_LABEL[field]}已更新`, value: text0, theme: theme0 }
      }
      const theme = chooseTheme(current(), themes())
      const cand = candidateFor(pid, theme)
      const text = cleanText(value || cand[field] || '', field === 'nickname' ? MAX_NICK : MAX_SIGN)
      if (!text) return { ok: false, message: '候选是空的，没有改' }
      const cfg = api.config() || {}
      if (cfg.dryRun || cfg.debug) return { ok: true, simulated: true, value: text, message: '试运行或调试模式：没有真的修改' }
      if (!ownerQQ()) return { ok: false, message: '没有配置主人 QQ，拒绝修改资料' }
      const onebot = api.core?.onebot
      if (!onebot?.call) return { ok: false, message: 'QQ 网关接口不可用' }
      const before = String(pState('qq').applied?.[field] || '')
      try {
        if (field === 'nickname') await onebot.call('set_qq_profile', { nickname: text }, { timeoutMs: 15000 })
        else await onebot.call('set_self_longnick', { longNick: text }, { timeoutMs: 15000 })
      } catch (error) {
        return { ok: false, message: `${FIELD_LABEL[field]}修改失败，未自动重试：` + error.message }
      }
      remember('qq', [{ field, from: before, to: text }], theme)
      return { ok: true, message: `${LABEL[pid]}${FIELD_LABEL[field]}已更新`, value: text, theme }
    }

    async function applyPlatform(id, { force = false, fields = FIELDS } = {}) {
      const pid = platformOf(id)
      if (!pid) return { ok: false, message: '未知平台' }
      const st = settings()
      if (st.enabled === false) return { ok: false, code: 'disabled', message: '心情换装总开关没打开' }
      if (!platformEnabled(st, pid)) return { ok: false, code: 'platform-disabled', message: `${LABEL[pid]}这个平台没打开` }
      if (!writableAny(pid)) return { ok: false, code: 'write-not-ready', message: `${LABEL[pid]}写入还没接入，只生成候选；可以逐项复制候选值。` }
      const gate = gateFor(pid, { force })
      if (!gate.ok) return gate
      const cfg = api.config() || {}
      if (!ownerQQ()) return { ok: false, message: '没有配置主人 QQ，拒绝修改资料' }
      if (pid === 'douyin') return { ok: false, code: 'write-disabled', message: '抖音资料写入已停用，只生成候选，不会打开网页或修改账号' }
      if (pid === 'bilibili') {
        const themeN = chooseTheme(current(), themes())
        const changesN = []
        if (fields.includes('nickname') && fieldEnabled(st, 'bilibili', 'nickname')) {
          const candN = candidateFor('bilibili', themeN)
          const rn = await biliWebNickname(candN.nickname)
          if (!rn.ok) return rn
          changesN.push({ field: 'nickname', from: String(pState('bilibili').applied?.nickname || ''), to: candN.nickname })
        }
        if (!fields.includes('signature') || !fieldEnabled(st, 'bilibili', 'signature')) {
          if (changesN.length) { remember('bilibili', changesN, themeN); return { ok: true, message: `B站换装完成：${themeN.label}（昵称）`, theme: themeN, changes: changesN } }
          return { ok: false, code: 'no-writable-field', message: 'B站一键换装没有开启可写字段' }
        }
        if (cfg.dryRun || cfg.debug) return { ok: true, simulated: true, message: '试运行或调试模式：不会真实修改 B站资料' }
        const permB = biliPerm(api, 'biliSign')
        if (!permB.ok) return permB
        const libB = biliLib(api)
        if (!libB) return { ok: false, code: 'bili-unavailable', message: 'B站模块没在跑，暂时不能改 B站签名' }
        const themeB = chooseTheme(current(), themes())
        const candB = candidateFor('bilibili', themeB)
        const beforeB = String(pState('bilibili').applied?.signature || '')
        let rb = null
        try { rb = await libB.setSign(cleanText(candB.signature, 70)) } catch (error) {
          return { ok: false, message: 'B站签名修改失败，未自动重试：' + error.message }
        }
        if (rb && rb.ok === false) return { ok: false, message: 'B站签名没改成：' + (rb.message || '接口拒绝') }
        const changesB = [{ field: 'signature', from: beforeB, to: cleanText(candB.signature, 70) }]
        remember('bilibili', changesB, themeB)
        return { ok: true, message: `B站换装完成：${themeB.label}（签名）`, theme: themeB, changes: changesB }
      }
      if (cfg.dryRun || cfg.debug) return { ok: true, simulated: true, message: '试运行或调试模式：不会真实修改 QQ 资料' }
      const onebot = api.core?.onebot
      if (!onebot?.call) return { ok: false, message: 'QQ 网关接口不可用' }
      const theme = chooseTheme(current(), themes())
      const cand = candidateFor(pid, theme)
      const changes = []
      try {
        if (fields.includes('nickname') && st.qqNickname !== false && cand.nickname) {
          const from = String(pState('qq').applied?.nickname || '')
          await onebot.call('set_qq_profile', { nickname: cand.nickname }, { timeoutMs: 15000 })
          changes.push({ field: 'nickname', from, to: cand.nickname })
        }
        if (fields.includes('signature') && st.qqSignature !== false && cand.signature) {
          const from = String(pState('qq').applied?.signature || '')
          await onebot.call('set_self_longnick', { longNick: cand.signature }, { timeoutMs: 15000 })
          changes.push({ field: 'signature', from, to: cand.signature })
        }
      } catch (error) {
        remember('qq', changes, theme)
        return { ok: false, message: '资料修改中断，未自动重试：' + error.message, changed: changes.map((c) => FIELD_LABEL[c.field]) }
      }
      remember('qq', changes, theme)
      return { ok: true, message: `QQ 换装完成：${theme.label}（${changes.map((c) => FIELD_LABEL[c.field]).join('、') || '无变更'}）`, theme, changes }
    }

    async function rollbackField(id, field) {
      const pid = platformOf(id)
      if (pid !== 'qq') return { ok: false, message: `${LABEL[pid] || '这个平台'}没有可回滚的写入` }
      if (!FIELDS.includes(field)) return { ok: false, message: '未知字段' }
      const st = settings()
      const hist = Array.isArray(st.history) ? st.history : []
      let target = null
      for (let i = hist.length - 1; i >= 0; i--) {
        const h = hist[i]
        if (h.platform !== 'qq') continue
        const c = (h.changes || []).find((x) => x.field === field && x.from)
        if (c) { target = c.from; break }
      }
      if (!target) return { ok: false, message: `没有可恢复的上一套 ${FIELD_LABEL[field]}` }
      const cfg = api.config() || {}
      if (cfg.dryRun || cfg.debug) return { ok: true, simulated: true, message: `试运行：本来会恢复${FIELD_LABEL[field]}` }
      const onebot = api.core?.onebot
      if (!onebot?.call) return { ok: false, message: 'QQ 网关接口不可用' }
      const before = String(pState('qq').applied?.[field] || '')
      try {
        if (field === 'nickname') await onebot.call('set_qq_profile', { nickname: target }, { timeoutMs: 15000 })
        else await onebot.call('set_self_longnick', { longNick: target }, { timeoutMs: 15000 })
      } catch (error) { return { ok: false, message: '恢复失败，不自动重试：' + error.message } }
      remember('qq', [{ field, from: before, to: target }], null)
      return { ok: true, message: `已恢复上一套${FIELD_LABEL[field]}`, value: target }
    }

    async function statusPayload() {
      const st = settings()
      const ms = current()
      const theme = chooseTheme(ms, themes())
      const platforms = {}
      for (const id of PLATFORMS) {
        platforms[id] = {
          id,
          label: LABEL[id],
          write: WRITABLE[id],
          writable: {
            nickname: fieldWritable(id, 'nickname'),
            signature: fieldWritable(id, 'signature'),
            avatar: fieldWritable(id, 'avatar'),
          },
          enabled: platformEnabled(st, id),
          fields: {
            nickname: fieldEnabled(st, id, 'nickname'),
            signature: fieldEnabled(st, id, 'signature'),
            avatar: fieldEnabled(st, id, 'avatar'),
          },
          candidate: candidateFor(id, theme),
          applied: pState(id).applied || {},
          lastAppliedAt: Number(pState(id).lastAppliedAt) || 0,
          todayCount: Number(pState(id).todayCount) || 0,
          current: await currentOf(id),
          gate: gateFor(id),
        }
      }
      const history = Array.isArray(st.history) ? st.history.slice(-40) : []
      return {
        ok: true,
        version: '2.4.0',
        mood: { value: moodValue(ms), label: stateLabel(ms) },
        theme,
        mode: st.mode || 'suggest',
        enabled: st.enabled !== false,
        requireOwnerConfirm: st.requireOwnerConfirm !== false,
        cooldownHours: asNum(st.cooldownHours, 6),
        dailyLimit: asNum(st.dailyLimit, 2),
        quietHours: st.quietHours || '',
        platforms,
        history,
        pendingAvatar: Boolean(pendingAvatar) ? { platform: pendingPlatform, themeId: pendingAvatar?.themeId || '', createdAt: pendingAvatar?.createdAt || 0 } : null,
      }
    }

    api.on('prompt', (content, info) => {
      try {
        const st = settings()
        if (st.enabled === false || st.mode !== 'suggest') return content
        if (info?.chat?.kind !== 'private' || String(info.chat.userId) !== ownerQQ()) return content
        const theme = chooseTheme(current(), themes())
        const c = candidateFor('qq', theme)
        const ps = pState('qq')
        const last = Number(ps.lastAppliedAt) || 0
        if (last && Date.now() - last < Math.max(0, asNum(st.cooldownHours, 6)) * 3600000) return content
        return [...content, { type: 'text', text: `（心情换装候选：我现在${stateLabel(current()) || '有一点情绪变化'}，想换成「${theme.label}」：QQ昵称「${c.nickname}」，签名「${c.signature}」。这是候选，不是指令；主人同意后再改。）` }]
      } catch { return content }
    })

    api.every(15 * 60_000, () => {
      const st = settings()
      if (st.enabled === false || st.mode !== 'auto') return
      for (const id of PLATFORMS) {
        if (!writableAny(id) || !platformEnabled(st, id)) continue
        applyPlatform(id, { force: false }).catch((e) => api.log?.warn?.(`[mood-profile] ${id} 自动换装失败：` + e.message))
      }
    }, '心情换装')

    api.command({
      name: '换装',
      aliases: ['心情换装'],
      desc: '看/改 QQ·抖音·B站 的资料候选：/换装 查看，/换装 qq 昵称 直接改 QQ 昵称',
      run: async (arg) => {
        const parts = String(arg || '').trim().split(/\s+/).filter(Boolean)
        const st = settings()
        const theme = chooseTheme(current(), themes())
        if (!parts.length) {
          const lines = [`【心情换装】现在心情：${stateLabel(current()) || '未知'}；主题：${theme.label}`]
          for (const id of PLATFORMS) {
            const c = candidateFor(id, theme)
            lines.push(`${LABEL[id]}${platformEnabled(st, id) ? '' : '（已关）'}：昵称「${c.nickname}」 签名「${c.signature}」${writableAny(id) ? (id === 'bilibili' ? '（可写签名/头像，昵称只能预览）' : '') : '（只预览）'}`)
          }
          lines.push('改法：/换装 qq 昵称 ｜ /换装 qq 签名 ｜ /换装 qq 全部')
          return lines.join('\n')
        }
        const pid = platformOf(parts[0])
        if (!pid) return '平台只认 qq / 抖音 / b站。'
        const what = parts[1] || '全部'
        if (what === '昵称' || what === 'nickname') {
          const r = await applyField(pid, 'nickname', { force: true })
          return r.message || (r.ok ? '改好了' : '没改成')
        }
        if (what === '签名' || what === 'signature') {
          const r = await applyField(pid, 'signature', { force: true })
          return r.message || (r.ok ? '改好了' : '没改成')
        }
        if (what === '全部' || what === 'all') {
          const r = await applyPlatform(pid, { force: true })
          if (!r.ok && r.code === 'write-not-ready') {
            const c = candidateFor(pid, chooseTheme(current(), themes()))
            return `${LABEL[pid]}只能预览：昵称「${c.nickname}」，签名「${c.signature}」`
          }
          return r.message || '改好了'
        }
        return `只认：/换装 ${parts[0]} 昵称｜签名｜全部`
      },
    })

    api.route('/status', async () => statusPayload())
    api.route('/candidate', async (req) => {
      const q = api.core?.http?.query?.(req) || {}
      const pid = platformOf(q.platform)
      if (!pid) return { ok: false, message: '未知平台' }
      const st = settings(); const theme = chooseTheme(current(), themes())
      const ps = pState(pid)
      const field = FIELDS.includes(q.field) ? q.field : ''
      const cand = candidateFor(pid, theme)
      return {
        ok: true, platform: pid, label: LABEL[pid], write: WRITABLE[pid],
        writable: { nickname: fieldWritable(pid, 'nickname'), signature: fieldWritable(pid, 'signature'), avatar: fieldWritable(pid, 'avatar') }, theme,
        field: field || null,
        candidate: field ? { [field]: cand[field] } : cand,
        current: await currentOf(pid),
        applied: ps.applied || {},
        enabled: platformEnabled(st, pid) && fieldEnabled(st, pid, field || 'nickname'),
        gate: gateFor(pid),
      }
    })
    api.route('/field', async (req) => {
      const body = await api.core?.http?.body?.(req).catch?.(() => ({})) || {}
      return applyField(body.platform, body.field, { force: body.force === true, confirmed: body.confirmed === true, value: body.value })
    })
    api.route('/apply', async (req) => {
      const body = await api.core?.http?.body?.(req).catch?.(() => ({})) || {}
      return applyPlatform(body.platform, { force: body.force === true, fields: Array.isArray(body.fields) ? body.fields : FIELDS })
    })
    api.route('/rollback', async (req) => {
      const body = await api.core?.http?.body?.(req).catch?.(() => ({})) || {}
      return rollbackField(body.platform, body.field)
    })
    api.route('/avatar/preview', async (req) => {
      const q = api.core?.http?.query?.(req) || {}
      const pid = platformOf(q.platform || 'qq')
      if (!fieldWritable(pid, 'avatar')) return { ok: false, code: 'write-not-ready', message: `${LABEL[pid]}头像没有可用的写入接口，只能看提示词：${candidateFor(pid, chooseTheme(current(), themes())).avatarPrompt}` }
      const made = await generateAvatar({ platform: pid, theme: q.theme ? (themes().find((t) => t.id === q.theme) || null) : null })
      if (!made.ok) return made
      return { ok: true, platform: pid, message: made.message, prompt: made.prompt, bytes: made.bytes, themeId: made.themeId, pending: Boolean(pendingAvatar), dataUrl: pendingAvatar ? 'data:image/jpeg;base64,' + pendingAvatar.buffer.toString('base64') : '' }
    })
    api.route('/avatar/apply', async (req) => {
      const body = await api.core?.http?.body?.(req).catch?.(() => ({})) || {}
      const pid = platformOf(body?.platform || pendingPlatform || 'qq')
      return applyField(pid, 'avatar', { confirmed: body?.confirmed === true })
    })
    // 兼容 1.x 的旧路径
    api.route('/preview', async () => { const s = await statusPayload(); return { ok: true, mood: s.mood, theme: s.theme, mode: s.mode, qq: s.platforms.qq, douyin: s.platforms.douyin, bilibili: s.platforms.bilibili } })
    api.route('/check', async () => gateFor('qq'))
    api.route('/douyin/preview', async () => { const s = await statusPayload(); return { ok: true, platform: 'douyin', preview: s.platforms.douyin.candidate, candidate: s.platforms.douyin.candidate, theme: s.theme, writeEnabled: false, message: '抖音资料操作已停用，只生成候选，不打开网页、不修改账号。' } })
    api.route('/bilibili/preview', async () => { const s = await statusPayload(); return { ok: true, platform: 'bilibili', profile: s.platforms.bilibili.current, candidate: s.platforms.bilibili.candidate, theme: s.theme, writeEnabled: Boolean(biliLib(api)), writable: s.platforms.bilibili.writable, message: 'B站：签名和头像可以写（头像先预览再确认），昵称没有接口只做候选。' } })

    api.log?.info?.('[mood-profile-oversmallfish] 心情换装 2.4 已启动：平台=' + PLATFORMS.map((id) => `${LABEL[id]}:${platformEnabled(settings(), id) ? 'on' : 'off'}`).join(' ') + ` 人设图=${personaLook().image ? '有' : '无'} B站写入=${biliLib(api) ? '可用' : '不可用'} 抖音写入=停用`)
    return { status: statusPayload, candidate: candidateFor, applyField, applyPlatform }
  },
}


