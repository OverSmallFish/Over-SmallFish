/**
 * 内置的默认画风底座：角色基准 + 画风 + 情绪场景 + 生成约束。
 * 模块所有的预设都从这一份开始，用户在面板里改的是自己的想法副本，
 * 插件升级或模块升级都不会覆盖它们（副本存在 modules-data/fish-style/presets.json）。
 */

/** 角色基准：只说「她是谁、长什么样」，不掺情绪和画风。 */
export const DEFAULT_CHARACTER =
  '角色是蓝色长发的鲸鱼娘：及腰蓝长发、头顶呆毛、侧边鲸鱼鳍耳、身后鲸鱼尾巴，深蓝连衣裙配白色荷叶边围裙（围裙绣小鲸鱼）、蓝色蝴蝶结、白色蕾丝头饰，蓝眼带星星高光。'

/** 比例规则：Q 萌程度由心情决定，不做夸张大头。 */
export const DEFAULT_PROPORTION =
  '人物比例与Q萌程度由当下心情决定：开心、好奇时偏Q萌，安静、疲惫、难过时用正常少女比例，不做夸张大头娃娃。'

/** 背景跟情绪走。 */
export const DEFAULT_EMOTION =
  '背景、色调和光线要能读出情绪：开心用明亮暖色，平淡用干净浅色，难过用阴郁冷色、阴天或细雨、暗光，生气用压迫感强的暗红或雷雨前的海面。'

/** 落款约束：每条提示词最后都会带上。 */
export const DEFAULT_CONSTRAINTS =
  '画面无水印无文字无logo，不要多角色。'

/** 构图：头像、半身、全身共用一句话，用户可在面板里改。 */
export const DEFAULT_COMPOSITIONS = [
  { id: 'avatar', label: '头像（正方形）', text: '正方形构图，胸部以上到半身，脸和发型清楚，适合当头像。' },
  { id: 'bust', label: '半身像', text: '半身构图，腰以上，人物居中，背景留出呼吸感。' },
  { id: 'full', label: '全身立绘', text: '全身构图，人物完整入画，脚下有地面或水面，背后有环境。 ' },
]

/** 六种情绪场景：心情换装的六个主题与这里一一对应。 */
export const DEFAULT_SCENES = [
  {
    id: 'bright', label: '晴天', mood: '开心、雀跃',
    style: '日系精细插画，明亮通透的色彩',
    scene: '黄昏海边的木质回廊，暖橙夕阳、海面反光、栏杆旁的花与灯笼',
  },
  {
    id: 'soft', label: '柔软', mood: '放松、被照顾',
    style: '柔和水彩与奶油色调，轻薄的笔触',
    scene: '奶油色的窗边室内，晨光、软垫、冒着热气的米饭碗',
  },
  {
    id: 'slow', label: '低潮', mood: '安静、疲惫、难过',
    style: '阴天光线的水彩与厚涂混合，低饱和冷色',
    scene: '阴天细雨的灰蓝海边，湿漉的沙滩、远处雾中的灯塔',
  },
  {
    id: 'curious', label: '好奇', mood: '好奇、兴奋',
    style: '清透的厚涂，鲜亮但不刺眼',
    scene: '白天热闹的海边集市，彩旗、小摊、远处传来鲸群的喷泉',
  },
  {
    id: 'night', label: '夜行', mood: '平静、思绪多',
    style: '低明度高对比的夜景厚涂，蓝色与微暖的灯光',
    scene: '月色下的海边或深夜水族馆，巨大的鲸群剪影与水面光斑',
  },
  {
    id: 'angry', label: '雷雨', mood: '生气、憋着火',
    style: '压迫感强的暗红与铁灰，笔触粗糙',
    scene: '雷雨前的暗红海面，翻卷的乌云与拍岸的白浪',
  },
]

/** 把一份预设按顺序拼成完整提示词。 */
export function composePrompt(presets, { sceneId = 'bright', compositionId = 'avatar', extra = '' } = {}) {
  const p = presets || {}
  const scene = (p.scenes || []).find((s) => s.id === sceneId) || (p.scenes || [])[0] || {}
  const comp = (p.compositions || []).find((c) => c.id === compositionId) || {}
  const head = [p.character, scene.mood ? `此刻的情绪：${scene.mood}。` : '', scene.style ? `画风：${scene.style}。` : '', scene.scene ? `场景：${scene.scene}。` : ''].filter(Boolean).join('')
  const asked = String(extra || '').trim()
  const tail = [asked ? `这一画面：${asked}。` : '', p.proportion, p.emotion, comp.text, p.constraints].filter(Boolean).join('')
  return head + tail
}

/** 只算角色基准部分，用于「只保留角色」这类拼接。 */
export function characterOnly(presets) {
  const p = presets || {}
  return [p.character, p.proportion, p.constraints].filter(Boolean).join('')
}
