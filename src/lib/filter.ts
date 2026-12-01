import type { Book, BookStatus, SortKey } from './types'

/** 筛选条件集合（挑书页使用） */
export interface FilterState {
  query: string
  status: BookStatus | 'all'
  tags: string[]
  sort: SortKey
}

/** 搜索归一化：大小写不敏感 + 空白不敏感 */
export function normalizeText(input: string): string {
  return (input || '')
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\s\u3000]+/g, '')
}

/** 书名 / 作者模糊匹配（子串匹配，输入即过滤） */
export function matchesQuery(book: Book, query: string): boolean {
  const q = normalizeText(query)
  if (!q) return true
  return normalizeText(book.title).includes(q) || normalizeText(book.author).includes(q)
}

const collator = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' })

/** 评分排序：未评分永远排最后，不当 0 分 */
function compareRating(a: Book, b: Book, desc: boolean): number {
  const ra = a.rating
  const rb = b.rating
  if (ra === null && rb === null) return collator.compare(a.title, b.title)
  if (ra === null) return 1
  if (rb === null) return -1
  if (ra !== rb) return desc ? rb - ra : ra - rb
  return collator.compare(a.title, b.title)
}

/** 排序（不修改入参） */
export function sortBooks(books: Book[], sort: SortKey): Book[] {
  const arr = books.slice()
  switch (sort) {
    case 'rating_desc':
      arr.sort((a, b) => compareRating(a, b, true))
      break
    case 'rating_asc':
      arr.sort((a, b) => compareRating(a, b, false))
      break
    case 'recent':
      arr.sort((a, b) => {
        const diff = Date.parse(b.created_at) - Date.parse(a.created_at)
        if (diff !== 0 && !Number.isNaN(diff)) return diff
        return collator.compare(a.title, b.title)
      })
      break
    case 'title':
      arr.sort((a, b) => collator.compare(a.title, b.title))
      break
  }
  return arr
}

/** 完整筛选 + 排序链路 */
export function applyFilters(books: Book[], state: FilterState): Book[] {
  const filtered = books.filter((b) => {
    if (!matchesQuery(b, state.query)) return false
    if (state.status !== 'all' && b.status !== state.status) return false
    if (state.tags.length > 0) {
      // 标签多选 OR 语义
      if (!state.tags.some((t) => b.tags.includes(t))) return false
    }
    return true
  })
  return sortBooks(filtered, state.sort)
}

/** 是否有生效中的筛选条件 */
export function hasActiveFilters(state: FilterState): boolean {
  return Boolean(state.query.trim()) || state.status !== 'all' || state.tags.length > 0
}
