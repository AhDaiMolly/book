import type { LibraryFile, RepoCoords } from './types'
import { emptyLibrary, normalizeLibrary } from './schema'

/**
 * 本地缓存的 storage key。
 * shcf.data —— 整库缓存（books + tags + settings），远端为准、本地只是缓存
 * shcf.pat  —— 访问令牌（绝不进入远端 JSON，也绝不进日志/URL）
 * shcf.repo —— 仓库坐标镜像，仅用于清缓存后快速回填设置页
 */
export const KEY_DATA = 'shcf.data'
export const KEY_PAT = 'shcf.pat'
export const KEY_REPO = 'shcf.repo'

function safeGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function safeSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    /* iOS 隐私模式或配额用尽：忽略，功能仍可用，只是缓存不落盘 */
  }
}

function safeRemove(key: string): void {
  try {
    window.localStorage.removeItem(key)
  } catch {
    /* ignore */
  }
}

/** 读取本地缓存的整库；没有或损坏时返回 null */
export function loadLibrary(): LibraryFile | null {
  const raw = safeGet(KEY_DATA)
  if (!raw) return null
  try {
    return normalizeLibrary(JSON.parse(raw))
  } catch {
    return null
  }
}

/** 写入本地缓存 */
export function saveLibrary(lib: LibraryFile): void {
  safeSet(KEY_DATA, JSON.stringify(lib))
}

/** 读取 PAT */
export function loadPat(): string {
  return safeGet(KEY_PAT) ?? ''
}

/** 写入 PAT */
export function savePat(pat: string): void {
  safeSet(KEY_PAT, pat)
}

/** 清除 PAT */
export function clearPat(): void {
  safeRemove(KEY_PAT)
}

/** 读取仓库坐标镜像 */
export function loadRepoCoords(): RepoCoords | null {
  const raw = safeGet(KEY_REPO)
  if (!raw) return null
  try {
    const obj = JSON.parse(raw)
    if (!obj || typeof obj !== 'object') return null
    return {
      owner: typeof obj.owner === 'string' ? obj.owner : '',
      repo: typeof obj.repo === 'string' ? obj.repo : '',
      branch: typeof obj.branch === 'string' && obj.branch ? obj.branch : 'main',
      path: typeof obj.path === 'string' && obj.path ? obj.path : 'books.json'
    }
  } catch {
    return null
  }
}

/** 写入仓库坐标镜像 */
export function saveRepoCoords(coords: RepoCoords): void {
  safeSet(KEY_REPO, JSON.stringify(coords))
}

/** 新建一个空库（用于首次进入、尚无缓存时） */
export function newEmptyLibrary(): LibraryFile {
  return emptyLibrary()
}
