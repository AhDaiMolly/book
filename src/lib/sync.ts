import type { Book, LibraryFile, RepoCoords, Settings, SyncErrorKind, Tag } from './types'
import { SCHEMA_VERSION } from './schema'
import { nowISO, toTime } from './format'
import { SyncError, fetchRemote, putRemote } from './github'

/* ------------------------------------------------------------------ *
 * 合并策略：按 id 对齐的 last-write-wins + 删除墓碑
 * ------------------------------------------------------------------ */

export interface MergeOutcome {
  books: Book[]
  /** 远端版本胜出的条数（= 合并进来的远端更新） */
  remoteWon: number
  /** updated_at 完全相同、取本地的条数 */
  conflicts: number
}

/**
 * 合并本地与远端的书籍集合。
 * - 仅本地有 → 取本地（本地新增）
 * - 仅远端有 → 取远端（远端新增）
 * - 双方都有 → 比 updated_at 取较新者；相同则取本地并计入 conflicts
 * - 删除墓碑（deleted_at 非空）按自身 updated_at 参与比较，胜出即删除生效，不会被旧数据复活
 * 合并结果必为两侧的并集（含墓碑），否则删除无法传播到另一台设备。
 */
export function mergeBooks(local: Book[], remote: Book[]): MergeOutcome {
  const map = new Map<string, Book>()
  let remoteWon = 0
  let conflicts = 0

  for (const b of remote) map.set(b.id, b)

  for (const lb of local) {
    const rb = map.get(lb.id)
    if (!rb) {
      map.set(lb.id, lb)
      continue
    }
    const lt = toTime(lb.updated_at)
    const rt = toTime(rb.updated_at)
    if (rt > lt) {
      map.set(rb.id, rb)
      remoteWon++
    } else if (rt === lt) {
      const same = JSON.stringify(lb) === JSON.stringify(rb)
      if (!same) conflicts++
      map.set(lb.id, lb)
    } else {
      map.set(lb.id, lb)
    }
  }

  return { books: Array.from(map.values()), remoteWon, conflicts }
}

/** 书籍指纹：用于判断「这条记录相对远端真的变了没有」 */
export function bookFingerprint(b: Book): string {
  return JSON.stringify([
    b.id,
    b.title,
    b.author,
    b.status,
    b.rating,
    b.tags,
    b.note,
    b.started_at,
    b.finished_at,
    b.created_at,
    b.updated_at,
    b.deleted_at
  ])
}

/** 计算相对远端有多少条书籍差异（新增 + 内容变化 + 远端缺失） */
export function diffCount(merged: Book[], remote: Book[]): number {
  const remoteMap = new Map<string, string>()
  for (const b of remote) remoteMap.set(b.id, bookFingerprint(b))

  let count = 0
  const seen = new Set<string>()
  for (const b of merged) {
    seen.add(b.id)
    const fp = remoteMap.get(b.id)
    if (fp === undefined || fp !== bookFingerprint(b)) count++
  }
  for (const id of remoteMap.keys()) {
    if (!seen.has(id)) count++
  }
  return count
}

/** 标签集合指纹（按名称排序后比较） */
export function tagsFingerprint(tags: Tag[]): string {
  return JSON.stringify(
    tags
      .map((t) => `${t.name.toLowerCase()}::${t.color}`)
      .sort()
  )
}

/**
 * 清掉书上引用了「已不存在的标签」的引用。
 * 删标签时同步执行；合并后也兜底跑一次，避免远端标签被删后本地残留悬空引用。
 */
export function cleanTagRefs(books: Book[], tags: Tag[]): { books: Book[]; changed: number } {
  const alive = new Set(tags.map((t) => t.name))
  let changed = 0
  const out = books.map((b) => {
    const kept = b.tags.filter((name) => alive.has(name))
    if (kept.length === b.tags.length) return b
    changed++
    return { ...b, tags: kept, updated_at: nowISO() }
  })
  return { books: out, changed }
}

/* ------------------------------------------------------------------ *
 * 同步编排：读 → 合并 → 写
 * ------------------------------------------------------------------ */

export interface SyncInput {
  coords: RepoCoords
  pat: string
  /**
   * 下面四项都是「读取实时值」的 getter，不是发起请求那一刻的快照。
   *
   * 同步请求在飞行途中用户仍然可以新增/编辑/删除。
   * 如果合并用的是请求发起时的旧快照，窗口内的改动会被旧快照整条覆盖回去
   * （P0：同步窗口内的编辑被静默丢弃）。
   * 所以合并必须发生在「远端响应回来之后」，且每次都读当前内存状态。
   */
  getLocalBooks: () => Book[]
  getLocalTags: () => Tag[]
  /** 用户自上次成功同步后动过标签集合 */
  getTagsDirty: () => boolean
  getSettings: () => Settings
}

export interface SyncResult {
  ok: boolean
  /** 成功时：合并后的整库（调用方据此刷新 UI 与本地缓存） */
  library?: LibraryFile
  /** 本次推送到远端的变更条数 */
  pushed: number
  /** 从远端合并进来的更新条数 */
  remoteUpdates: number
  /** updated_at 相同导致的取本地条数 */
  conflicts: number
  /** 远端与本地无差异、未产生提交 */
  skipped: boolean
  /** 远端文件此前不存在，本次新建 */
  initialized: boolean
  errorKind?: SyncErrorKind
  errorMessage?: string
}

function pickTags(input: SyncInput, remoteExists: boolean, remoteTags: Tag[]): Tag[] {
  // 标签没有逐条时间戳，按集合级 LWW：
  // 用户动过标签 → 以本地为准（把这次增删推上去）；没动过 → 以远端为准（采纳别的设备的改动）。
  if (input.getTagsDirty()) return input.getLocalTags()
  if (!remoteExists) return input.getLocalTags()
  return remoteTags
}

function buildPayload(
  input: SyncInput,
  books: Book[],
  tags: Tag[],
  extraSync: Partial<Settings['sync']>
): LibraryFile {
  const settings = input.getSettings()
  return {
    schema_version: SCHEMA_VERSION,
    updated_at: nowISO(),
    books,
    tags,
    settings: {
      sync: {
        repo_owner: input.coords.owner,
        repo_name: input.coords.repo,
        branch: input.coords.branch || 'main',
        file_path: input.coords.path || 'books.json',
        last_synced_at: extraSync.last_synced_at ?? settings.sync.last_synced_at,
        last_result: extraSync.last_result ?? settings.sync.last_result
      },
      ui: { sort: settings.ui.sort }
    }
  }
}

/** 一轮「拉取 + 合并」，返回合并结果与是否需要推送 */
function mergeRound(input: SyncInput, remoteExists: boolean, remoteBooks: Book[], remoteTags: Tag[]) {
  const merged = mergeBooks(input.getLocalBooks(), remoteBooks)
  const tags = pickTags(input, remoteExists, remoteTags)
  const cleaned = cleanTagRefs(merged.books, tags)
  return {
    books: cleaned.books,
    tags,
    remoteWon: merged.remoteWon,
    conflicts: merged.conflicts,
    refsCleaned: cleaned.changed
  }
}

/**
 * 写回完成后的最终合并（修 P0 的关键一步）。
 *
 * PUT 往返期间用户可能又新增/编辑了书，这部分并不在本次推送的内容里；
 * 如果直接用 payload 覆盖内存，窗口内的改动就会被旧内容整条抹掉。
 * 这里以「实时本地状态」再合并一次；
 * 若确有窗口内改动，last_synced_at 回退到本次同步的开始时间，
 * 让这些改动继续显示为「待同步」，下次同步会再推一次——
 * 不能让用户以为已经同步完成，实际上改动还只在本地。
 */
function finalizeLibrary(
  input: SyncInput,
  pushedPayload: LibraryFile,
  startedAt: string
): { library: LibraryFile; remoteWon: number; conflicts: number; inWindowChanges: boolean } {
  const finalRound = mergeRound(input, true, pushedPayload.books, pushedPayload.tags)
  const inWindowChanges = diffCount(finalRound.books, pushedPayload.books) > 0
  const library = buildPayload(input, finalRound.books, finalRound.tags, {
    last_synced_at: inWindowChanges ? startedAt : nowISO(),
    last_result: pushedPayload.settings.sync.last_result
  })
  return {
    library,
    remoteWon: finalRound.remoteWon,
    conflicts: finalRound.conflicts,
    inWindowChanges
  }
}

export interface PullResult {
  ok: boolean
  library?: LibraryFile
  remoteUpdates: number
  conflictCount: number
  errorKind?: SyncErrorKind
  errorMessage?: string
}

/**
 * 只拉取 + 合并，不写回。
 * 应用启动时后台用它把远端最新数据取到本地——不产生任何提交，
 * 「写回远端」永远只在用户点「同步」时发生。
 */
export async function pullAndMerge(input: SyncInput): Promise<PullResult> {
  try {
    const snapshot = await fetchRemote(input.coords, input.pat)
    const round = mergeRound(input, snapshot.exists, snapshot.library.books, snapshot.library.tags)
    const library = buildPayload(input, round.books, round.tags, {})
    return {
      ok: true,
      library,
      remoteUpdates: round.remoteWon,
      conflictCount: round.conflicts
    }
  } catch (err) {
    if (err instanceof SyncError) {
      return {
        ok: false,
        remoteUpdates: 0,
        conflictCount: 0,
        errorKind: err.kind,
        errorMessage: err.message
      }
    }
    return {
      ok: false,
      remoteUpdates: 0,
      conflictCount: 0,
      errorKind: 'unknown',
      errorMessage: err instanceof Error ? err.message : '未知错误'
    }
  }
}

/**
 * 执行一次手动同步。
 * 关键规则：
 * - 永远带 sha 写回（乐观锁），防止覆盖别的设备刚写的数据
 * - 409 冲突 → 重新拉取重合并，最多重试 1 次
 * - 无差异且远端已存在 → 不产生提交（幂等）
 */
export async function runSync(input: SyncInput): Promise<SyncResult> {
  // 同步起始时刻：写回完成后若发现有窗口内的改动，last_synced_at 要回退到这里
  const startedAt = nowISO()
  try {
    const snapshot = await fetchRemote(input.coords, input.pat)

    const round1 = mergeRound(input, snapshot.exists, snapshot.library.books, snapshot.library.tags)
    const diff1 = diffCount(round1.books, snapshot.library.books)
    const tagsChanged = tagsFingerprint(round1.tags) !== tagsFingerprint(snapshot.library.tags)

    // 远端文件已存在、且书籍与标签都没有差异 → 幂等，不提交
    if (snapshot.exists && diff1 === 0 && !tagsChanged) {
      const payload0 = buildPayload(input, round1.books, round1.tags, {
        last_synced_at: nowISO(),
        last_result: 'nochange'
      })
      const final = finalizeLibrary(input, payload0, startedAt)
      return {
        ok: true,
        library: final.library,
        pushed: 0,
        remoteUpdates: final.remoteWon,
        conflicts: final.conflicts,
        skipped: true,
        initialized: false
      }
    }

    const payload = buildPayload(input, round1.books, round1.tags, {
      last_synced_at: nowISO(),
      last_result: 'success'
    })
    const pushed = diff1 + (tagsChanged ? 1 : 0)

    try {
      await putRemote(input.coords, input.pat, payload, snapshot.sha, commitMessage(pushed))
      const final = finalizeLibrary(input, payload, startedAt)
      return {
        ok: true,
        library: final.library,
        pushed,
        remoteUpdates: final.remoteWon,
        conflicts: final.conflicts,
        skipped: false,
        initialized: !snapshot.exists
      }
    } catch (err) {
      // 冲突（409 / 缺 sha 的 422）→ 重新拉取 + 重合并，最多重试 1 次
      if (err instanceof SyncError && err.kind === 'conflict') {
        const retry = await fetchRemote(input.coords, input.pat)
        const round2 = mergeRound(input, retry.exists, retry.library.books, retry.library.tags)
        const diff2 = diffCount(round2.books, retry.library.books)
        const tagsChanged2 =
          tagsFingerprint(round2.tags) !== tagsFingerprint(retry.library.tags)

        if (retry.exists && diff2 === 0 && !tagsChanged2) {
          const payload0 = buildPayload(input, round2.books, round2.tags, {
            last_synced_at: nowISO(),
            last_result: 'merged'
          })
          const final = finalizeLibrary(input, payload0, startedAt)
          return {
            ok: true,
            library: final.library,
            pushed: 0,
            remoteUpdates: final.remoteWon,
            conflicts: final.conflicts,
            skipped: true,
            initialized: false
          }
        }

        const payload2 = buildPayload(input, round2.books, round2.tags, {
          last_synced_at: nowISO(),
          last_result: 'merged'
        })
        await putRemote(
          input.coords,
          input.pat,
          payload2,
          retry.sha,
          commitMessage(diff2 + (tagsChanged2 ? 1 : 0))
        )
        const final = finalizeLibrary(input, payload2, startedAt)
        return {
          ok: true,
          library: final.library,
          pushed: diff2 + (tagsChanged2 ? 1 : 0),
          remoteUpdates: final.remoteWon,
          conflicts: final.conflicts,
          skipped: false,
          initialized: false
        }
      }
      throw err
    }
  } catch (err) {
    if (err instanceof SyncError) {
      return {
        ok: false,
        pushed: 0,
        remoteUpdates: 0,
        conflicts: 0,
        skipped: false,
        initialized: false,
        errorKind: err.kind,
        errorMessage: err.message
      }
    }
    return {
      ok: false,
      pushed: 0,
      remoteUpdates: 0,
      conflicts: 0,
      skipped: false,
      initialized: false,
      errorKind: 'unknown',
      errorMessage: err instanceof Error ? err.message : '未知错误'
    }
  }
}

function commitMessage(count: number): string {
  const stamp = new Date().toISOString().replace('T', ' ').slice(0, 19)
  return `书海沉浮：同步 ${count} 项变更 (${stamp} UTC)`
}
