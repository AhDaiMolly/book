<script setup lang="ts">
import { reactive, computed, watch } from 'vue'
import type { Book, BookStatus, SortKey } from '../lib/types'
import { SORT_LABEL, STATUS_LABEL } from '../lib/types'
import { store } from '../lib/store'
import { applyFilters, hasActiveFilters, type FilterState } from '../lib/filter'
import BookCard from '../components/BookCard.vue'
import EmptyState from '../components/EmptyState.vue'
import FilterSummaryBar from '../components/FilterSummaryBar.vue'

const emit = defineEmits<{
  (e: 'edit', book: Book): void
  (e: 'add'): void
}>()

const filter = reactive<FilterState>({
  query: '',
  status: 'all',
  tags: [],
  sort: store.state.settings.ui.sort
})

// 排序偏好持久化到 settings.ui.sort（跟远端一起走）
watch(
  () => filter.sort,
  (v: SortKey) => store.setSort(v)
)

const STATUS_OPTIONS: { key: BookStatus | 'all'; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'reading', label: STATUS_LABEL.reading },
  { key: 'planned', label: STATUS_LABEL.planned },
  { key: 'read', label: STATUS_LABEL.read }
]

const SORT_OPTIONS: SortKey[] = ['rating_desc', 'rating_asc', 'recent', 'title']

const results = computed(() => applyFilters(store.visibleBooks.value, filter))
const activeFilter = computed(() => hasActiveFilters(filter))
const hasBooks = computed(() => store.visibleBooks.value.length > 0)

function toggleTag(name: string) {
  if (filter.tags.includes(name)) {
    filter.tags = filter.tags.filter((t) => t !== name)
  } else {
    filter.tags = [...filter.tags, name]
  }
}

function clearAll() {
  filter.query = ''
  filter.status = 'all'
  filter.tags = []
}

function setStatus(s: BookStatus | 'all') {
  filter.status = s
}

function onRating(id: string, rating: number | null) {
  store.setRating(id, rating)
}

function onStatus(id: string, status: BookStatus) {
  store.setStatus(id, status)
}
</script>

<template>
  <div class="pick">
    <div class="search-wrap">
      <div class="search-box">
        <svg class="search-ico" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6" />
          <path d="M15 15l4.5 4.5" />
        </svg>
        <input
          v-model="filter.query"
          class="search-input"
          type="search"
          inputmode="search"
          placeholder="搜书名或作者"
          data-testid="search-input"
          autocomplete="off"
          autocapitalize="off"
          autocorrect="off"
          spellcheck="false"
        />
        <button
          v-if="filter.query"
          class="clear-q"
          type="button"
          aria-label="清除搜索"
          data-testid="clear-query"
          @click="filter.query = ''"
        >
          ×
        </button>
      </div>
    </div>

    <div class="filters">
      <div class="chip-row" data-testid="status-filters">
        <button
          v-for="opt in STATUS_OPTIONS"
          :key="opt.key"
          type="button"
          class="filter-chip"
          :class="{ on: filter.status === opt.key }"
          :data-testid="`filter-status-${opt.key}`"
          @click="setStatus(opt.key)"
        >
          {{ opt.label }}
        </button>
      </div>

      <div v-if="store.state.tags.length" class="chip-row tags" data-testid="tag-filters">
        <button
          v-for="t in store.state.tags"
          :key="t.name"
          type="button"
          class="filter-chip tag"
          :class="{ on: filter.tags.includes(t.name) }"
          :data-testid="`filter-tag-${t.name}`"
          @click="toggleTag(t.name)"
        >
          {{ t.name }}
        </button>
      </div>

      <div class="sort-row">
        <span class="sort-label">排序</span>
        <div class="sort-opts" data-testid="sort-options">
          <button
            v-for="s in SORT_OPTIONS"
            :key="s"
            type="button"
            class="sort-chip"
            :class="{ on: filter.sort === s }"
            :data-testid="`sort-${s}`"
            @click="filter.sort = s"
          >
            {{ SORT_LABEL[s] }}
          </button>
        </div>
      </div>
    </div>

    <FilterSummaryBar
      :state="filter"
      @clear-query="filter.query = ''"
      @set-status="setStatus"
      @remove-tag="toggleTag"
      @clear-all="clearAll"
    />

    <div class="result-head">
      <span class="result-count" data-testid="result-count">{{ results.length }} 本</span>
    </div>

    <div v-if="results.length" class="cards">
      <BookCard
        v-for="b in results"
        :key="b.id"
        :book="b"
        :tags="store.state.tags"
        @edit="emit('edit', $event)"
        @rating="onRating"
        @status="onStatus"
      />
    </div>

    <EmptyState
      v-else-if="activeFilter"
      icon="search"
      title="没有符合条件的书"
      hint="换个关键词，或者清掉一部分筛选条件再看看。"
      action-label="清除筛选"
      data-testid="empty-filter"
      @action="clearAll"
    />
    <EmptyState
      v-else-if="!hasBooks"
      icon="book"
      title="书架还是空的"
      hint="先去加一本书，之后就能在这里按状态、标签挑书了。"
      action-label="添加第一本书"
      @action="emit('add')"
    />
  </div>
</template>

<style scoped>
.pick {
  padding: 4px 14px calc(var(--tabbar-h) + var(--safe-bottom) + 20px);
}

.search-wrap {
  padding: 2px 0 10px;
}

.search-box {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 12px;
  border-radius: 999px;
  background: var(--surface);
  border: 1px solid var(--line-strong);
  transition: border-color 0.16s var(--ease), box-shadow 0.16s var(--ease);
}

.search-box:focus-within {
  border-color: var(--pink-400);
  box-shadow: 0 0 0 3px rgba(227, 169, 184, 0.2);
}

.search-ico {
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
  fill: none;
  stroke: var(--text-faint);
  stroke-width: 1.8;
  stroke-linecap: round;
}

.search-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  font-size: 16px; /* iOS 上 ≥16px 才不触发自动缩放 */
  color: var(--text);
  outline: none;
  padding: 0;
  -webkit-appearance: none;
  appearance: none;
}

.search-input::-webkit-search-cancel-button {
  display: none;
}

.search-input::placeholder {
  color: var(--text-faint);
  font-size: 15px;
}

.clear-q {
  width: 20px;
  height: 20px;
  flex: 0 0 auto;
  border-radius: 50%;
  background: var(--pink-150);
  color: var(--pink-700);
  font-size: 13px;
  line-height: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}

.filters {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding-bottom: 4px;
}

.chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.filter-chip {
  padding: 6px 13px;
  border-radius: 999px;
  background: var(--surface);
  border: 1px solid var(--line-strong);
  font-size: 13px;
  font-weight: 600;
  color: var(--text-dim);
  transition: all 0.16s var(--ease);
  white-space: nowrap;
}

.filter-chip.on {
  background: var(--pink-150);
  border-color: var(--pink-400);
  color: var(--pink-700);
}

.filter-chip.tag.on {
  background: var(--pink-200);
}

.sort-row {
  display: flex;
  align-items: center;
  gap: 10px;
  overflow: hidden;
}

.sort-label {
  flex: 0 0 auto;
  font-size: 11.5px;
  font-weight: 700;
  color: var(--text-faint);
  letter-spacing: 0.04em;
}

.sort-opts {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;
  padding-bottom: 2px;
}

.sort-opts::-webkit-scrollbar {
  display: none;
}

.sort-chip {
  flex: 0 0 auto;
  padding: 5px 10px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-dim);
  background: var(--surface-soft);
  border: 1px solid transparent;
  transition: all 0.16s var(--ease);
}

.sort-chip.on {
  background: #fff;
  border-color: var(--pink-300);
  color: var(--pink-700);
  box-shadow: var(--shadow-sm);
}

.result-head {
  padding: 2px 2px 8px;
}

.result-count {
  font-size: 12px;
  font-weight: 700;
  color: var(--text-faint);
  letter-spacing: 0.04em;
}

.cards {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
</style>
