/**
 * 画风底座的存储与护栏。
 *
 * 为什么要这个模块：插件的生图会把 imageGen.stylePrompt 拼在每条提示词最前面
 * （插件 src/features/imagegen.js：const full = [c.stylePrompt, prompt].join('，')），
 * 而 imageGen 是插件内置配置，插件升级/换模板时被覆盖，写好的角色提示词就没了。
 * 这里把整套预设存在模块自己的模块数据里（modules-data/fish-style/presets.json），
 * 再根据开关把它写进 imageGen.stylePrompt；发现被改掉时自动写回，并留备份。
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  DEFAULT_CHARACTER, DEFAULT_COMPOSITIONS, DEFAULT_CONSTRAINTS, DEFAULT_EMOTION,
  DEFAULT_PROPORTION, DEFAULT_SCENES, composePrompt,
} from './presets.js'

export const CURRENT = 1

export const DEFAULTS = {
  enabled: true,
  guard: true,
  guardEvery: 5,
  autoBackup: true,
  maxBackups: 20,
  roleProportion: false,
  extra: '',
}

/** 一份全新的预设。 */
export function freshPresets() {
  return {
    schema: CURRENT,
    updatedAt: 0,
    character: DEFAULT_CHARACTER,
    proportion: DEFAULT_PROPORTION,
    emotion: DEFAULT_EMOTION,
    constraints: DEFAULT_CONSTRAINTS,
    scenes: DEFAULT_SCENES.map((s) => ({ ...s })),
    compositions: DEFAULT_COMPOSITIONS.map((c) => ({ ...c })),
  }
}

const clean = (v, max) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, max)
const pathOf = (dir) => join(dir, 'presets.json')
const backupsRoot = (dir) => join(dir, 'backups')

function stamp() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

/** 把外部传入的任意形状整理成合法的预设（缺的补默认，多的丢掉）。 */
export function normalize(raw) {
  const base = freshPresets()
  const r = raw && typeof raw === 'object' ? raw : {}
  const out = {
    schema: CURRENT,
    updatedAt: Number(r.updatedAt) > 0 ? Number(r.updatedAt) : 0,
    character: clean(r.character, 2000) || base.character,
    proportion: clean(r.proportion, 1000) || base.proportion,
    emotion: clean(r.emotion, 1000) || base.emotion,
    constraints: clean(r.constraints, 500) || base.constraints,
    scenes: [],
    compositions: [],
  }
  for (const s of Array.isArray(r.scenes) ? r.scenes : []) {
    if (!s || typeof s !== 'object') continue
    const id = clean(s.id, 40).toLowerCase().replace(/[^a-z0-9-]/g, '')
    if (!id) continue
    out.scenes.push({
      id,
      label: clean(s.label, 40) || id,
      mood: clean(s.mood, 200),
      style: clean(s.style, 500),
      scene: clean(s.scene, 800),
    })
  }
  if (!out.scenes.length) out.scenes = base.scenes
  for (const c of Array.isArray(r.compositions) ? r.compositions : []) {
    if (!c || typeof c !== 'object') continue
    const id = clean(c.id, 40).toLowerCase().replace(/[^a-z0-9-]/g, '')
    if (!id) continue
    out.compositions.push({ id, label: clean(c.label, 40) || id, text: clean(c.text, 500) })
  }
  if (!out.compositions.length) out.compositions = base.compositions
  return out
}

export function listBackups(dataDir) {
  const dir = backupsRoot(dataDir)
  try {
    if (!existsSync(dir)) return []
    const out = []
    for (const name of readdirSync(dir)) {
      if (!/^presets-\d{8}-\d{6}\.json$/.test(name)) continue
      const full = join(dir, name)
      let size = 0
      let updatedAt = 0
      try {
        const buf = readFileSync(full)
        size = buf.length
        updatedAt = Math.max(0, Number(JSON.parse(buf.toString('utf8')).updatedAt) || 0)
      } catch (error) { /* 读不到就当空 */ }
      out.push({ name, size, updatedAt })
    }
    return out.sort((a, b) => (a.name < b.name ? 1 : -1))
  } catch (error) {
    return []
  }
}

/** 存储：读写 presets.json + 备份，全部落在模块自己的目录里。 */
export function createStore(dataDir) {
  const file = pathOf(dataDir)
  const ensureDir = () => { if (!existsSync(dataDir)) mkdirSync(dataDir, { recursive: true }) }

  const read = () => {
    try {
      if (!existsSync(file)) return null
      return normalize(JSON.parse(readFileSync(file, 'utf8')))
    } catch (error) {
      // 坏了就当没有，但留一份现场，别让用户的心血因为一次手滑全没
      try { renameSync(file, `${file}.broken-${stamp()}`) } catch (e) { /* 无所谓 */ }
      return null
    }
  }

  const write = (presets) => {
    ensureDir()
    const data = normalize({ ...presets, updatedAt: Date.now() })
    writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8')
    return data
  }

  const backup = (presets, max = 20) => {
    ensureDir()
    const dir = backupsRoot(dataDir)
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    const name = `presets-${stamp()}.json`
    writeFileSync(join(dir, name), JSON.stringify(normalize(presets), null, 2) + '\n', 'utf8')
    const keep = Math.max(1, Math.min(200, Number(max) || 20))
    for (const old of listBackups(dataDir).slice(keep)) {
      try { rmSync(join(dir, old.name), { force: true }) } catch (error) { /* 忽略 */ }
    }
    return name
  }

  const readBackup = (name) => {
    const safe = String(name || '')
    if (!/^presets-\d{8}-\d{6}\.json$/.test(safe)) throw new Error('备份名不对')
    const full = join(backupsRoot(dataDir), safe)
    if (!existsSync(full)) throw new Error('找不到这个备份')
    return normalize(JSON.parse(readFileSync(full, 'utf8')))
  }

  const removeBackup = (name) => {
    const safe = String(name || '')
    if (!/^presets-\d{8}-\d{6}\.json$/.test(safe)) throw new Error('备份名不对')
    rmSync(join(backupsRoot(dataDir), safe), { force: true })
  }

  return { file, read, write, backup, readBackup, removeBackup, dataDir }
}

export { composePrompt }
