import type { Book, BookStatus, LibraryFile, Settings, SortKey, Tag, TagColor } from './types'
import { nowISO } from './format'
import { uuidv4 } from './uuid'

export const SCHEMA_VERSION = 1

export const STATUS_VALUES: BookStatus[] = ['reading', 'planned', 'read', 'dnf']
export const TAG_COLOR_VALUES: TagColor[] = ['rose', 'blush', 'mauve', 'lilac', 'sand']
export const SORT_VALUES: SortKey[] = ['rating_desc', 'rating_asc', 'recent', 'title']

export const TITLE_MAX = 100
export const AUTHOR_MAX = 100
export const NOTE_MAX = 200
export const TAG_NAME_MAX = 20

/** 空白库（首次初始化用） */
export function emptyLibrary(): LibraryFile {
  return {
    schema_version: SCHEMA_VERSION,
    updated_at: nowISO(),
    books: [],
    tags: [],
    settings: {
      sync: {
        repo_owner: '',
        repo_name: '',
        branch: 'main',
        file_path: 'books.json',
        last_synced_at: null,
        last_result: null
      },
      ui: { sort: 'rating_desc' }
    }
  }
}

function asString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback
}

function asNullableString(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null
}

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : []
}

/** 评分归一化：0.5–5，0.5 步进；非法值一律视为未评分 */
export function normalizeRating(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null
  if (v <= 0) return null
  const clamped = Math.min(5, Math.max(0.5, v))
  const stepped = Math.round(clamped * 2) / 2
  return stepped
}

function normalizeStatus(v: unknown): BookStatus {
  return typeof v === 'string' && (STATUS_VALUES as string[]).includes(v)
    ? (v as BookStatus)
    : 'planned'
}

function normalizeTagColor(v: unknown): TagColor {
  return typeof v === 'string' && (TAG_COLOR_VALUES as string[]).includes(v)
    ? (v as TagColor)
    : 'rose'
}

/** 单条书籍对象归一化（容忍缺字段 / 类型偏差） */
export function normalizeBook(raw: any): Book | null {
  if (!raw || typeof raw !== 'object') return null
  const id = asString(raw.id).trim() || uuidv4()
  const title = asString(raw.title).trim()
  const author = asString(raw.author).trim()
  if (!title && !author) return null

  const now = nowISO()
  const created = asNullableString(raw.created_at) ?? now
  const updated = asNullableString(raw.updated_at) ?? created

  const tags = asArray(raw.tags)
    .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    .map((t) => t.trim())

  return {
    id,
    title,
    author,
    status: normalizeStatus(raw.status),
    rating: normalizeRating(raw.rating),
    tags,
    note: asString(raw.note),
    started_at: asNullableString(raw.started_at),
    finished_at: asNullableString(raw.finished_at),
    created_at: created,
    updated_at: updated,
    deleted_at: asNullableString(raw.deleted_at)
  }
}

/** 标签对象归一化；name 为空则丢弃 */
export function normalizeTag(raw: any): Tag | null {
  if (!raw || typeof raw !== 'object') return null
  const name = asString(raw.name).trim()
  if (!name) return null
  return { name, color: normalizeTagColor(raw.color) }
}

/** settings 归一化 */
export function normalizeSettings(raw: any): Settings {
  const base = emptyLibrary().settings
  if (!raw || typeof raw !== 'object') return base
  const syncRaw = raw.sync && typeof raw.sync === 'object' ? raw.sync : {}
  const uiRaw = raw.ui && typeof raw.ui === 'object' ? raw.ui : {}
  const sort = asString(uiRaw.sort) as SortKey
  return {
    sync: {
      repo_owner: asString(syncRaw.repo_owner),
      repo_name: asString(syncRaw.repo_name),
      branch: asString(syncRaw.branch) || 'main',
      file_path: asString(syncRaw.file_path) || 'books.json',
      last_synced_at: asNullableString(syncRaw.last_synced_at),
      last_result: asNullableString(syncRaw.last_result)
    },
    ui: {
      sort: (SORT_VALUES as string[]).includes(sort) ? sort : 'rating_desc'
    }
  }
}

/**
 * 把任意来源的 JSON 归一化成 LibraryFile。
 * 远端文件结构不对时不抛错，而是尽力修复可用部分，保证「本地永远可用」。
 */
export function normalizeLibrary(raw: any): LibraryFile {
  const src = raw && typeof raw === 'object' ? raw : {}
  const books = asArray(src.books)
    .map(normalizeBook)
    .filter((b): b is Book => b !== null)
  const tags = asArray(src.tags)
    .map(normalizeTag)
    .filter((t): t is Tag => t !== null)
  const dedup = new Map<string, Tag>()
  for (const t of tags) {
    const key = t.name.toLowerCase()
    if (!dedup.has(key)) dedup.set(key, t)
  }
  return {
    schema_version: typeof src.schema_version === 'number' ? src.schema_version : SCHEMA_VERSION,
    updated_at: asNullableString(src.updated_at) ?? nowISO(),
    books,
    tags: Array.from(dedup.values()),
    settings: normalizeSettings(src.settings)
  }
}

/**
 * 校验远端文件是否可用。
 * 返回 null 表示通过，否则返回人类可读的错误原因。
 */
export function validateLibrary(raw: any): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return '远端文件不是合法的 JSON 对象'
  }
  const version = raw.schema_version
  if (typeof version !== 'number') {
    return '缺少 schema_version 字段'
  }
  if (version > SCHEMA_VERSION) {
    return `远端 schema_version=${version} 高于本应用支持的 ${SCHEMA_VERSION}，请升级应用`
  }
  if (!Array.isArray(raw.books)) {
    return 'books 字段不是数组'
  }
  if (!Array.isArray(raw.tags)) {
    return 'tags 字段不是数组'
  }
  return null
}
