/**
 * 「书海沉浮」数据类型定义
 * 字段集合严格对齐上游《需求清单 v1.0》3.2 与《技术方案 v1.0》2.2。
 */

/** 书籍状态。dnf 为预留枚举，UI 不展示。 */
export type BookStatus = 'reading' | 'planned' | 'read' | 'dnf'

/** 排序项 */
export type SortKey = 'rating_desc' | 'rating_asc' | 'recent' | 'title'

/** 视图路由名（hash 路由） */
export type RouteName = 'shelf' | 'pick' | 'stats' | 'settings'

/** 视图标题 */
export const ROUTE_TITLE: Record<RouteName, string> = {
  shelf: '书海沉浮',
  pick: '挑书',
  stats: '统计',
  settings: '设置'
}

/** 标签色板 key（低饱和粉系，用户不可自选） */
export type TagColor = 'rose' | 'blush' | 'mauve' | 'lilac' | 'sand'

/** 一本书 */
export interface Book {
  /** 本地生成的 uuid v4，同步与合并的主键 */
  id: string
  /** 书名，去首尾空格；≤100 字符软上限 */
  title: string
  /** 作者，多个作者用「、」分隔 */
  author: string
  /** 状态 */
  status: BookStatus
  /** 0.5–5，0.5 步进；null = 未评分（排序时排最后，不当 0 分） */
  rating: number | null
  /** 标签名数组，元素须存在于 tags[] */
  tags: string[]
  /** 短备注 ≤200 字符（非书评） */
  note: string
  /** 开始读日期 YYYY-MM-DD，首次切到 reading 自动填当天，不覆盖已有值 */
  started_at: string | null
  /** 读完日期 YYYY-MM-DD，首次切到 read 自动填当天，不覆盖已有值 */
  finished_at: string | null
  /** 记录创建时间 ISO 8601 */
  created_at: string
  /** 最后修改时间 ISO 8601，LWW 合并判定依据 */
  updated_at: string
  /** 删除墓碑时间戳；非空表示该书已删除，用于让删除在同步中正确传播 */
  deleted_at: string | null
}

/** 预设标签 */
export interface Tag {
  /** 唯一（大小写不敏感），≤20 字符 */
  name: string
  /** 粉色系色板 key */
  color: TagColor
}

/** 同步配置与状态（写入远端 JSON，换设备时只需重填 PAT） */
export interface SyncSettings {
  repo_owner: string
  repo_name: string
  branch: string
  file_path: string
  last_synced_at: string | null
  last_result: string | null
}

/** 界面偏好 */
export interface UiSettings {
  sort: SortKey
}

/** settings 对象 */
export interface Settings {
  sync: SyncSettings
  ui: UiSettings
}

/** 远端 books.json 的整体结构 */
export interface LibraryFile {
  schema_version: number
  updated_at: string
  books: Book[]
  tags: Tag[]
  settings: Settings
}

/** 同步状态机 */
export type SyncState =
  | 'idle'
  | 'dirty'
  | 'syncing'
  | 'success'
  | 'merged'
  | 'error'
  | 'offline'

/** 同步失败原因分类（UI 必须区分文案） */
export type SyncErrorKind =
  | 'offline'
  | 'auth'
  | 'notfound'
  | 'conflict'
  | 'invalid'
  | 'ratelimit'
  | 'network'
  | 'unknown'

/** 仓库坐标 */
export interface RepoCoords {
  owner: string
  repo: string
  branch: string
  path: string
}

/** 状态中文名 */
export const STATUS_LABEL: Record<BookStatus, string> = {
  reading: '在读',
  planned: '计划读',
  read: '读过',
  dnf: '弃读'
}

/** 排序项中文名 */
export const SORT_LABEL: Record<SortKey, string> = {
  rating_desc: '评分从高到低',
  rating_asc: '评分从低到高',
  recent: '最近添加',
  title: '按书名'
}
