import type { TagColor } from './types'

/** 本地日期 → YYYY-MM-DD（不用 toISOString，避免时区偏移） */
export function todayISO(): string {
  const d = new Date()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

/** 当前时间 ISO 8601（UTC） */
export function nowISO(): string {
  return new Date().toISOString()
}

/** 字符串 → 可比较时间戳；非法返回 0 */
export function toTime(iso: string | null | undefined): number {
  if (!iso) return 0
  const t = Date.parse(iso)
  return Number.isNaN(t) ? 0 : t
}

/** 2026-12-01 17:20 */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd} ${hh}:${mi}`
}

/** 2026-12-01 */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

/** 相对时间：刚刚 / 12 分钟前 / 3 小时前 / 2 天前 / 具体日期 */
export function formatRelative(iso: string | null | undefined): string {
  if (!iso) return '从未'
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return '从未'
  const diff = Date.now() - t
  if (diff < 0) return formatDateTime(iso)
  const min = Math.floor(diff / 60000)
  if (min < 1) return '刚刚'
  if (min < 60) return `${min} 分钟前`
  const hour = Math.floor(min / 60)
  if (hour < 24) return `${hour} 小时前`
  const day = Math.floor(hour / 24)
  if (day < 30) return `${day} 天前`
  return formatDate(iso)
}

/** 字符串哈希（用于封面占位渐变的稳定取色） */
export function hashCode(input: string): number {
  let h = 0
  for (let i = 0; i < input.length; i++) {
    h = (h << 5) - h + input.charCodeAt(i)
    h |= 0
  }
  return Math.abs(h)
}

/** 封面占位色板：低饱和粉系 */
const COVER_GRADIENTS: string[] = [
  'linear-gradient(150deg, #F6D9E1 0%, #E8B4C0 100%)',
  'linear-gradient(150deg, #EFDDE8 0%, #D9B3C6 100%)',
  'linear-gradient(150deg, #FBE7DC 0%, #E5C3A8 100%)',
  'linear-gradient(150deg, #E7E0F2 0%, #C9B8DE 100%)',
  'linear-gradient(150deg, #F3E3E9 0%, #D7A9B8 100%)',
  'linear-gradient(150deg, #FCE9E3 0%, #E8B5A8 100%)'
]

/** 按书籍 id 稳定取一个封面渐变 */
export function coverGradient(id: string): string {
  if (!id) return COVER_GRADIENTS[0]
  return COVER_GRADIENTS[hashCode(id) % COVER_GRADIENTS.length]
}

/** 封面占位上的文字颜色（与背景对比度） */
export function coverTextColor(id: string): string {
  return hashCode(id) % 2 === 0 ? '#8C4E60' : '#7A5361'
}

/** 标签色板 → 实际色值 */
export const TAG_COLOR_MAP: Record<TagColor, { bg: string; fg: string; dot: string }> = {
  rose: { bg: '#FBE4EA', fg: '#9E4A5E', dot: '#E29AAF' },
  blush: { bg: '#FCEDE4', fg: '#A2684A', dot: '#E8B394' },
  mauve: { bg: '#F0E6F0', fg: '#7E5377', dot: '#C9A5C6' },
  lilac: { bg: '#EBE7F7', fg: '#5B5588', dot: '#B2ABE0' },
  sand: { bg: '#F6EFE2', fg: '#8A7148', dot: '#DCC59A' }
}

/** 取标签配色；未登记的标签回落到 rose */
export function tagColor(color: string | undefined) {
  return TAG_COLOR_MAP[(color as TagColor) ?? 'rose'] ?? TAG_COLOR_MAP.rose
}

/** 书名首字（封面占位用），空白时用「书」 */
export function coverChar(title: string): string {
  const t = (title || '').trim()
  if (!t) return '书'
  return Array.from(t)[0]
}

/** 文件名安全的导出名 */
export function exportFileName(): string {
  const d = new Date()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `shuhai-chenfu-books-${d.getFullYear()}${mm}${dd}.json`
}
