import { computed, reactive } from 'vue'
import type {
  Book,
  BookStatus,
  LibraryFile,
  RepoCoords,
  Settings,
  SortKey,
  SyncErrorKind,
  SyncState,
  Tag,
  TagColor,
} from './types'
import { SCHEMA_VERSION, emptyLibrary, normalizeLibrary, TAG_COLOR_VALUES } from './schema'
import { todayISO, nowISO, toTime, exportFileName } from './format'
import { uuidv4 } from './uuid'
import {
  loadLibrary,
  saveLibrary,
  loadPat,
  savePat,
  clearPat,
  loadRepoCoords,
  saveRepoCoords
} from './storage'
import { isConfigured } from './github'
import { cleanTagRefs, pullAndMerge, runSync } from './sync'

const KEY_TAGS_DIRTY = 'shcf.tagsdirty'

interface ToastItem {
  id: number
  text: string
  tone: 'ok' | 'err' | 'info'
}

interface State {
  books: Book[]
  tags: Tag[]
  settings: Settings
  pat: string
  /** 用户是否动过标签集合（集合级 LWW 的依据，持久化到 localStorage） */
  tagsDirty: boolean
  hydrated: boolean
  syncState: SyncState
  syncError: { kind: SyncErrorKind; message: string } | null
  lastSyncMessage: string
  toast: ToastItem | null
  toastTimer: number | null
}

function readTagsDirty(): boolean {
  try {
    return window.localStorage.getItem(KEY_TAGS_DIRTY) === '1'
  } catch {
    return false
  }
}

function writeTagsDirty(v: boolean): void {
  try {
    if (v) window.localStorage.setItem(KEY_TAGS_DIRTY, '1')
    else window.localStorage.removeItem(KEY_TAGS_DIRTY)
  } catch {
    /* ignore */
  }
}

const state = reactive<State>({
  books: [],
  tags: [],
  settings: emptyLibrary().settings,
  pat: '',
  tagsDirty: false,
  hydrated: false,
  syncState: 'idle',
  syncError: null,
  lastSyncMessage: '',
  toast: null,
  toastTimer: null
})

let toastSeq = 0

/* ------------------------------------------------------------------ *
 * 基础工具
 * ------------------------------------------------------------------ */

function showToast(text: string, tone: 'ok' | 'err' | 'info' = 'info'): void {
  if (state.toastTimer !== null) {
    window.clearTimeout(state.toastTimer)
    state.toastTimer = null
  }
  toastSeq += 1
  state.toast = { id: toastSeq, text, tone }
  state.toastTimer = window.setTimeout(() => {
    state.toast = null
    state.toastTimer = null
  }, 2800)
}

function dismissToast(): void {
  if (state.toastTimer !== null) {
    window.clearTimeout(state.toastTimer)
    state.toastTimer = null
  }
  state.toast = null
}

/** 当前整库快照（写入缓存 / 推送到远端都用它） */
function snapshot(): LibraryFile {
  return {
    schema_version: SCHEMA_VERSION,
    updated_at: nowISO(),
    books: state.books,
    tags: state.tags,
    settings: state.settings
  }
}

function persist(): void {
  saveLibrary(snapshot())
}

function markTagsDirty(): void {
  state.tagsDirty = true
  writeTagsDirty(true)
}

/* ------------------------------------------------------------------ *
 * 派生数据
 * ------------------------------------------------------------------ */

/** 可见书籍（过滤掉删除墓碑） */
const visibleBooks = computed<Book[]>(() => state.books.filter((b) => !b.deleted_at))

/** 待推送变更条数：同步时间之后被改过的书 + 标签集合是否动过 */
const pendingChanges = computed<number>(() => {
  const lastSync = toTime(state.settings.sync.last_synced_at)
  let count = 0
  for (const b of state.books) {
    if (toTime(b.updated_at) > lastSync) count++
  }
  if (state.tagsDirty) count++
  return count
})

/** 同步按钮是否显示脏角标 */
const isDirty = computed<boolean>(() => pendingChanges.value > 0)

/** 是否已配置（PAT + 仓库坐标齐全） */
const configured = computed<boolean>(() =>
  isConfigured(
    {
      owner: state.settings.sync.repo_owner,
      repo: state.settings.sync.repo_name,
      branch: state.settings.sync.branch,
      path: state.settings.sync.file_path
    },
    state.pat
  )
)

const coords = computed<RepoCoords>(() => ({
  owner: state.settings.sync.repo_owner,
  repo: state.settings.sync.repo_name,
  branch: state.settings.sync.branch || 'main',
  path: state.settings.sync.file_path || 'books.json'
}))

/* ------------------------------------------------------------------ *
 * 启动加载
 * ------------------------------------------------------------------ */

function applyLibrary(lib: LibraryFile): void {
  state.books = lib.books
  state.tags = lib.tags
  state.settings = lib.settings
}

export async function hydrate(): Promise<void> {
  if (state.hydrated) return

  const cached = loadLibrary()
  if (cached) {
    applyLibrary(cached)
  }

  state.pat = loadPat()
  state.tagsDirty = readTagsDirty()

  // 仓库坐标：JSON 里的 settings.sync 优先，缺失时用 localStorage 镜像回填
  if (!state.settings.sync.repo_owner) {
    const mirror = loadRepoCoords()
    if (mirror) {
      state.settings.sync.repo_owner = mirror.owner
      state.settings.sync.repo_name = mirror.repo
      state.settings.sync.branch = mirror.branch
      state.settings.sync.file_path = mirror.path
    }
  }

  state.hydrated = true

  // 配置齐全 → 后台静默拉取远端并合并（只拉不推，不改变「手动同步」语义）
  if (configured.value) {
    state.syncState = 'syncing'
    const result = await pullAndMerge({
      coords: coords.value,
      pat: state.pat,
      // 传 getter 而不是快照：远端响应回来时用户可能已经改过书，
      // 必须按「当前内存状态」合并，否则窗口内的改动会被旧快照覆盖丢失（P0）。
      getLocalBooks: () => state.books,
      getLocalTags: () => state.tags,
      getTagsDirty: () => state.tagsDirty,
      getSettings: () => state.settings
    })
    if (result.ok && result.library) {
      applyLibrary(result.library)
      persist()
      if (result.remoteUpdates > 0) {
        state.lastSyncMessage = `已合并 ${result.remoteUpdates} 条远端更新`
      }
      state.syncState = 'idle'
      state.syncError = null
    } else {
      state.syncState = 'error'
      state.syncError = {
        kind: result.errorKind ?? 'unknown',
        message: result.errorMessage ?? '后台拉取失败'
      }
    }
  } else {
    state.syncState = 'idle'
  }
}

/* ------------------------------------------------------------------ *
 * 书籍增删改
 * ------------------------------------------------------------------ */

export interface BookInput {
  title: string
  author: string
  status: BookStatus
  rating: number | null
  tags: string[]
  note: string
  started_at: string | null
  finished_at: string | null
}

export function addBook(input: BookInput): Book {
  const now = nowISO()
  const status = input.status
  const book: Book = {
    id: uuidv4(),
    title: input.title.trim(),
    author: input.author.trim(),
    status,
    rating: input.rating,
    tags: input.tags.slice(),
    note: input.note.trim(),
    started_at: input.started_at || (status === 'reading' ? todayISO() : null),
    finished_at: input.finished_at || (status === 'read' ? todayISO() : null),
    created_at: now,
    updated_at: now,
    deleted_at: null
  }
  state.books = [...state.books, book]
  persist()
  return book
}

export function updateBook(id: string, input: BookInput): void {
  const idx = state.books.findIndex((b) => b.id === id)
  if (idx < 0) return
  const prev = state.books[idx]
  const nextStatus = input.status

  // D2：首次切到 reading 写 started_at、首次切到 read 写 finished_at，不覆盖已有值
  let startedAt = input.started_at
  let finishedAt = input.finished_at
  if (nextStatus === 'reading' && !prev.started_at && !startedAt) startedAt = todayISO()
  if (nextStatus === 'read' && !prev.finished_at && !finishedAt) finishedAt = todayISO()

  const updated: Book = {
    ...prev,
    title: input.title.trim(),
    author: input.author.trim(),
    status: nextStatus,
    rating: input.rating,
    tags: input.tags.slice(),
    note: input.note.trim(),
    started_at: startedAt || null,
    finished_at: finishedAt || null,
    updated_at: nowISO()
  }
  state.books = state.books.map((b) => (b.id === id ? updated : b))
  persist()
}

export function setStatus(id: string, status: BookStatus): void {
  const idx = state.books.findIndex((b) => b.id === id)
  if (idx < 0) return
  const prev = state.books[idx]
  if (prev.status === status) return

  const patch: Partial<Book> = { status, updated_at: nowISO() }
  if (status === 'reading' && !prev.started_at) patch.started_at = todayISO()
  if (status === 'read' && !prev.finished_at) patch.finished_at = todayISO()

  const updated = { ...prev, ...patch } as Book
  state.books = state.books.map((b) => (b.id === id ? updated : b))
  persist()
}

export function setRating(id: string, rating: number | null): void {
  const idx = state.books.findIndex((b) => b.id === id)
  if (idx < 0) return
  const prev = state.books[idx]
  if (prev.rating === rating) return
  const updated: Book = { ...prev, rating, updated_at: nowISO() }
  state.books = state.books.map((b) => (b.id === id ? updated : b))
  persist()
}

/** 软删除：写墓碑，随下次同步传播到远端与其它设备 */
export function deleteBook(id: string): void {
  const idx = state.books.findIndex((b) => b.id === id)
  if (idx < 0) return
  const now = nowISO()
  const updated: Book = { ...state.books[idx], deleted_at: now, updated_at: now }
  state.books = state.books.map((b) => (b.id === id ? updated : b))
  persist()
}

/* ------------------------------------------------------------------ *
 * 标签管理
 * ------------------------------------------------------------------ */

/** 标签被多少本可见书籍引用 */
export function tagUsage(name: string): number {
  return visibleBooks.value.filter((b) => b.tags.includes(name)).length
}

function nextTagColor(): TagColor {
  const used = new Set(state.tags.map((t) => t.color))
  const free = TAG_COLOR_VALUES.find((c) => !used.has(c))
  if (free) return free
  return TAG_COLOR_VALUES[state.tags.length % TAG_COLOR_VALUES.length]
}

export function addTag(rawName: string): { ok: boolean; message?: string } {
  const name = rawName.trim()
  if (!name) return { ok: false, message: '标签名不能为空' }
  if (name.length > 20) return { ok: false, message: '标签名最多 20 个字符' }
  if (state.tags.some((t) => t.name.toLowerCase() === name.toLowerCase())) {
    return { ok: false, message: '已存在同名标签' }
  }
  state.tags = [...state.tags, { name, color: nextTagColor() }]
  markTagsDirty()
  persist()
  return { ok: true }
}

/** 删除标签：同时从所有书上移除该标签引用（不删书） */
export function removeTag(name: string): void {
  state.tags = state.tags.filter((t) => t.name !== name)
  const cleaned = cleanTagRefs(state.books, state.tags)
  if (cleaned.changed > 0) state.books = cleaned.books
  markTagsDirty()
  persist()
}

/** 重命名标签：同步更新书上引用 */
export function renameTag(oldName: string, rawNewName: string): { ok: boolean; message?: string } {
  const newName = rawNewName.trim()
  if (!newName) return { ok: false, message: '标签名不能为空' }
  if (newName.length > 20) return { ok: false, message: '标签名最多 20 个字符' }
  if (oldName === newName) return { ok: true }
  if (state.tags.some((t) => t.name.toLowerCase() === newName.toLowerCase())) {
    return { ok: false, message: '已存在同名标签' }
  }
  const now = nowISO()
  state.tags = state.tags.map((t) => (t.name === oldName ? { ...t, name: newName } : t))
  state.books = state.books.map((b) =>
    b.tags.includes(oldName)
      ? { ...b, tags: b.tags.map((t) => (t === oldName ? newName : t)), updated_at: now }
      : b
  )
  markTagsDirty()
  persist()
  return { ok: true }
}

/** 批量把新标签应用到某本书（表单里「新建并选中」用） */
export function ensureTag(rawName: string): string | null {
  const name = rawName.trim()
  if (!name) return null
  const existing = state.tags.find((t) => t.name.toLowerCase() === name.toLowerCase())
  if (existing) return existing.name
  const res = addTag(name)
  if (!res.ok) return null
  return name
}

/* ------------------------------------------------------------------ *
 * 设置与同步
 * ------------------------------------------------------------------ */

export function saveConfig(input: {
  pat: string
  owner: string
  repo: string
  branch: string
  path: string
}): void {
  state.pat = input.pat.trim()
  state.settings = {
    ...state.settings,
    sync: {
      ...state.settings.sync,
      repo_owner: input.owner.trim(),
      repo_name: input.repo.trim(),
      branch: input.branch.trim() || 'main',
      file_path: input.path.trim() || 'books.json'
    }
  }
  savePat(state.pat)
  saveRepoCoords(coords.value)
  persist()
}

export function clearToken(): void {
  state.pat = ''
  clearPat()
  showToast('已清除本地令牌', 'info')
}

export function setSort(sort: SortKey): void {
  state.settings = { ...state.settings, ui: { sort } }
  persist()
}

/** 手动同步：拉取 → 合并 → 推回 */
export async function syncNow(): Promise<void> {
  if (state.syncState === 'syncing') return

  if (!configured.value) {
    state.syncState = 'error'
    state.syncError = {
      kind: 'auth',
      message: '还没配置访问令牌或仓库信息，请先在「设置」里填写'
    }
    state.lastSyncMessage = '未配置'
    return
  }

  state.syncState = 'syncing'
  state.syncError = null

  const result = await runSync({
    coords: coords.value,
    pat: state.pat,
    // 传 getter 而不是快照：同步在飞行途中用户仍可编辑，
    // 合并与写回后的最终结果都必须基于当前内存状态（P0）。
    getLocalBooks: () => state.books,
    getLocalTags: () => state.tags,
    getTagsDirty: () => state.tagsDirty,
    getSettings: () => state.settings
  })

  if (result.ok && result.library) {
    applyLibrary(result.library)
    state.tagsDirty = false
    writeTagsDirty(false)

    if (result.skipped) {
      state.syncState = 'idle'
      state.lastSyncMessage = result.remoteUpdates > 0
        ? `已合并 ${result.remoteUpdates} 条远端更新，无本地变更需推送`
        : '无变更，远端已是最新'
      showToast(state.lastSyncMessage, 'ok')
    } else {
      const parts: string[] = []
      if (result.initialized) parts.push('已在远端初始化数据文件')
      if (result.pushed > 0) parts.push(`推送 ${result.pushed} 项变更`)
      if (result.remoteUpdates > 0) parts.push(`合并 ${result.remoteUpdates} 条远端更新`)
      const msg = parts.join('，') || '同步完成'
      state.syncState = result.remoteUpdates > 0 ? 'merged' : 'success'
      state.lastSyncMessage = msg
      showToast(msg, 'ok')
    }
    persist()
    window.setTimeout(() => {
      if (state.syncState === 'success' || state.syncState === 'merged') {
        state.syncState = isDirty.value ? 'dirty' : 'idle'
      }
    }, 1600)
  } else {
    state.syncState = 'error'
    state.syncError = {
      kind: result.errorKind ?? 'unknown',
      message: result.errorMessage ?? '同步失败'
    }
    state.lastSyncMessage = result.errorMessage ?? '同步失败'
    showToast(result.errorMessage ?? '同步失败', 'err')
  }
}

/* ------------------------------------------------------------------ *
 * 导出（0 成本兜底）
 * ------------------------------------------------------------------ */

export async function exportJson(): Promise<{ ok: boolean; message: string }> {
  const lib: LibraryFile = {
    schema_version: SCHEMA_VERSION,
    updated_at: nowISO(),
    // 导出只导可见书籍：墓碑是同步用的中间状态，不该留在备份里
    books: visibleBooks.value.map((b) => ({ ...b })),
    tags: state.tags.map((t) => ({ ...t })),
    settings: state.settings
  }
  const text = JSON.stringify(lib, null, 2)
  const name = exportFileName()

  try {
    const blob = new Blob([text], { type: 'application/json' })
    const file = new File([blob], name, { type: 'application/json' })

    const nav = navigator as Navigator & {
      canShare?: (data?: ShareData) => boolean
      share?: (data?: ShareData) => Promise<void>
    }

    if (nav.canShare && nav.share && nav.canShare({ files: [file] })) {
      await nav.share({ files: [file], title: '书海沉浮数据备份' })
      return { ok: true, message: '已打开分享面板，选择「存储到文件」即可保存备份' }
    }

    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    window.setTimeout(() => URL.revokeObjectURL(url), 4000)
    return { ok: true, message: '已导出 JSON 文件' }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { ok: false, message: '已取消导出' }
    }
    return { ok: false, message: '导出失败，请重试' }
  }
}

/** 用导入的 JSON 覆盖本地（用于恢复备份）；调用前应二次确认 */
export function importJson(raw: any): { ok: boolean; message: string } {
  const lib = normalizeLibrary(raw)
  if (!lib) return { ok: false, message: '文件格式不正确' }
  applyLibrary(lib)
  persist()
  return { ok: true, message: '已导入数据' }
}

/* ------------------------------------------------------------------ *
 * 对外导出
 * ------------------------------------------------------------------ */

export const store = {
  state,
  visibleBooks,
  pendingChanges,
  isDirty,
  configured,
  coords,
  hydrate,
  addBook,
  updateBook,
  deleteBook,
  setStatus,
  setRating,
  tagUsage,
  addTag,
  removeTag,
  renameTag,
  ensureTag,
  saveConfig,
  clearToken,
  setSort,
  syncNow,
  exportJson,
  importJson,
  showToast,
  dismissToast,
  getTags: () => state.tags
}

export type Store = typeof store
