import type { LibraryFile, RepoCoords, SyncErrorKind } from './types'
import { SCHEMA_VERSION, emptyLibrary, normalizeLibrary, validateLibrary } from './schema'

const API_BASE = 'https://api.github.com'
const TIMEOUT_MS = 25000

/** 同步错误：带分类，UI 按分类给出不同文案与动作 */
export class SyncError extends Error {
  kind: SyncErrorKind
  status: number | null

  constructor(kind: SyncErrorKind, message: string, status: number | null = null) {
    super(message)
    this.name = 'SyncError'
    this.kind = kind
    this.status = status
  }
}

/** 一次拉取的结果 */
export interface RemoteSnapshot {
  /** 远端是否已存在数据文件（false = 首次初始化） */
  exists: boolean
  /** 远端 blob sha，写回时作为乐观锁；文件不存在时为 null */
  sha: string | null
  library: LibraryFile
}

/* ------------------------------------------------------------------ *
 * base64 <-> UTF-8（中文书名必须走 UTF-8，不能直接 btoa）
 * ------------------------------------------------------------------ */

function utf8ToBase64(input: string): string {
  const bytes = new TextEncoder().encode(input)
  let binary = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, i + CHUNK)
    binary += String.fromCharCode.apply(null, Array.from(slice) as unknown as number[])
  }
  return btoa(binary)
}

function base64ToUtf8(input: string): string {
  const cleaned = input.replace(/[\r\n]/g, '')
  const binary = atob(cleaned)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new TextDecoder().decode(bytes)
}

/* ------------------------------------------------------------------ *
 * 请求
 * ------------------------------------------------------------------ */

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

/** PAT 只进 Authorization 头：绝不进 URL、绝不进 console、绝不进任何日志 */
function buildHeaders(pat: string): Record<string, string> {
  return {
    Authorization: `Bearer ${pat}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28'
  }
}

function contentsUrl(coords: RepoCoords): string {
  const owner = encodeURIComponent(coords.owner.trim())
  const repo = encodeURIComponent(coords.repo.trim())
  const path = coords.path
    .split('/')
    .filter((s) => s.length > 0)
    .map((s) => encodeURIComponent(s))
    .join('/')
  const branch = encodeURIComponent(coords.branch.trim() || 'main')
  return `${API_BASE}/repos/${owner}/${repo}/contents/${path}?ref=${branch}`
}

async function doFetch(url: string, init: RequestInit): Promise<Response> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), TIMEOUT_MS) : null
  try {
    return await fetch(url, { ...init, signal: controller?.signal })
  } catch (err) {
    throw new SyncError(
      isOffline() ? 'offline' : 'network',
      isOffline() ? '当前离线，无法访问 GitHub' : '网络请求失败，请稍后重试'
    )
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** 把 HTTP 错误响应翻译成带分类的 SyncError */
/**
 * 脱敏：GitHub 返回的错误详情可能被原样透传到界面，
 * 这里先去掉疑似令牌/凭据的片段再截断，避免敏感串进 UI 或日志。
 */
function sanitizeDetail(raw: string): string {
  return raw
    .replace(/gh[pousr]_[A-Za-z0-9]{20,}/g, '[redacted]')
    .replace(/github_pat_[A-Za-z0-9_]{20,}/g, '[redacted]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .slice(0, 200)
}

async function classify(res: Response): Promise<SyncError> {
  let detail = ''
  try {
    const body = await res.json()
    if (body && typeof body.message === 'string') detail = sanitizeDetail(body.message)
  } catch {
    /* 响应体不是 JSON，忽略 */
  }

  switch (res.status) {
    case 401:
      return new SyncError('auth', '令牌无效或已过期，请重新生成 PAT 并在设置页更新', 401)
    case 403: {
      const remaining = res.headers.get('x-ratelimit-remaining')
      if (remaining === '0') {
        return new SyncError('ratelimit', 'GitHub API 调用额度已用尽，请稍后再试（额度每小时重置）', 403)
      }
      return new SyncError('auth', '令牌没有该仓库的 Contents 读写权限，请检查 PAT 权限设置', 403)
    }
    case 404:
      return new SyncError(
        'notfound',
        '仓库 / 分支 / 文件路径不存在，或令牌无权访问这个私有仓',
        404
      )
    case 409:
      return new SyncError('conflict', '远端文件已被修改，正在重新合并', 409)
    case 422:
      if (/sha/i.test(detail)) {
        return new SyncError('conflict', '远端文件已变化（缺少有效 sha），正在重新合并', 422)
      }
      return new SyncError('invalid', 'GitHub 拒绝了这次提交（422），请检查数据文件格式', 422)
    default:
      return new SyncError(
        'unknown',
        `GitHub 返回异常状态 ${res.status}${detail ? `：${detail}` : ''}`,
        res.status
      )
  }
}

/* ------------------------------------------------------------------ *
 * 拉取
 * ------------------------------------------------------------------ */

/**
 * 拉取远端数据文件。
 * 404 不视为错误：说明文件还没建，按「首次初始化」处理（sha=null）。
 *
 * 注意 cache: 'no-store' —— GitHub contents API 带 Cache-Control: private, max-age=60，
 * 不显式禁用缓存时，写入成功后的下一次 GET 可能读到旧 sha，必然导致 409 冲突。
 */
export async function fetchRemote(coords: RepoCoords, pat: string): Promise<RemoteSnapshot> {
  const res = await doFetch(contentsUrl(coords), {
    method: 'GET',
    headers: buildHeaders(pat),
    cache: 'no-store'
  })

  if (res.status === 404) {
    return { exists: false, sha: null, library: emptyLibrary() }
  }
  if (!res.ok) throw await classify(res)

  let data: any
  try {
    data = await res.json()
  } catch {
    throw new SyncError('invalid', '远端返回的内容无法解析')
  }

  if (data && data.type === 'dir') {
    throw new SyncError('notfound', '数据文件路径指向了一个目录，请把路径改成具体文件名（如 books.json）')
  }
  if (!data || typeof data.content !== 'string') {
    throw new SyncError('invalid', '远端返回的内容不是文件')
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(base64ToUtf8(data.content))
  } catch {
    throw new SyncError('invalid', '远端 books.json 不是合法 JSON，请检查该文件内容')
  }

  const invalidReason = validateLibrary(parsed)
  if (invalidReason) throw new SyncError('invalid', `远端数据不可用：${invalidReason}`)

  return {
    exists: true,
    sha: typeof data.sha === 'string' ? data.sha : null,
    library: normalizeLibrary(parsed)
  }
}

/* ------------------------------------------------------------------ *
 * 写回
 * ------------------------------------------------------------------ */

/**
 * 写回远端。必须带 sha（乐观锁）：
 * 不带 sha 的 PUT 是「无条件覆盖」，会抹掉别的设备刚写进去的数据。
 */
export async function putRemote(
  coords: RepoCoords,
  pat: string,
  library: LibraryFile,
  sha: string | null,
  message: string
): Promise<{ sha: string | null }> {
  const body: Record<string, unknown> = {
    message,
    content: utf8ToBase64(JSON.stringify(library, null, 2)),
    branch: coords.branch.trim() || 'main'
  }
  if (sha) body.sha = sha

  const res = await doFetch(contentsUrl(coords), {
    method: 'PUT',
    headers: { ...buildHeaders(pat), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store'
  })

  if (!res.ok) throw await classify(res)

  let data: any
  try {
    data = await res.json()
  } catch {
    return { sha: null }
  }
  const newSha = data && data.content && typeof data.content.sha === 'string' ? data.content.sha : null
  return { sha: newSha }
}

/** 判断 PAT / 仓库坐标是否已配置齐全 */
export function isConfigured(coords: RepoCoords, pat: string): boolean {
  return Boolean(pat && pat.trim() && coords.owner.trim() && coords.repo.trim() && coords.path.trim())
}

export { SCHEMA_VERSION }
