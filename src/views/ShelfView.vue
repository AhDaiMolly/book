<script setup lang="ts">
import { computed } from 'vue'
import type { Book, BookStatus } from '../lib/types'
import { STATUS_LABEL } from '../lib/types'
import { store } from '../lib/store'
import { sortBooks } from '../lib/filter'
import BookCard from '../components/BookCard.vue'
import EmptyState from '../components/EmptyState.vue'

const emit = defineEmits<{
  (e: 'edit', book: Book): void
  (e: 'add', status?: BookStatus): void
}>()

/** 分区顺序：在读置顶，其下计划读、读过（V1-1） */
const SECTIONS: BookStatus[] = ['reading', 'planned', 'read']

const books = computed(() => store.visibleBooks.value)

const groups = computed(() => {
  return SECTIONS.map((status) => ({
    status,
    label: STATUS_LABEL[status],
    books: sortBooks(
      books.value.filter((b) => b.status === status),
      status === 'reading' ? 'recent' : 'rating_desc'
    )
  }))
})

const total = computed(() => books.value.length)

function onRating(id: string, rating: number | null) {
  store.setRating(id, rating)
}

function onStatus(id: string, status: BookStatus) {
  store.setStatus(id, status)
}
</script>

<template>
  <div class="shelf">
    <div v-if="total === 0" class="empty-wrap">
      <EmptyState
        icon="book"
        title="书架还是空的"
        hint="点右上角「＋」添加第一本书。书名和作者是必填项，其余都可以之后再说。"
        action-label="添加第一本书"
        data-testid="empty-shelf"
        @action="emit('add')"
      />
    </div>

    <section
      v-for="g in groups"
      v-show="g.books.length > 0 || total > 0"
      :key="g.status"
      class="group"
      :data-testid="`section-${g.status}`"
    >
      <div class="group-head">
        <h2 class="section-title">
          <span class="status-pip" :class="`s-${g.status}`" aria-hidden="true" />
          {{ g.label }}
          <span class="count-badge" :data-testid="`count-${g.status}`">{{ g.books.length }}</span>
        </h2>
        <button
          class="add-mini"
          type="button"
          :aria-label="`添加一本${g.label}的书`"
          @click="emit('add', g.status)"
        >
          ＋
        </button>
      </div>

      <div v-if="g.books.length" class="cards">
        <BookCard
          v-for="b in g.books"
          :key="b.id"
          :book="b"
          :tags="store.state.tags"
          @edit="emit('edit', $event)"
          @rating="onRating"
          @status="onStatus"
        />
      </div>

      <EmptyState
        v-else
        compact
        icon="book"
        :title="`还没有${g.label}的书`"
        hint="点右侧「＋」添加一本。"
      />
    </section>
  </div>
</template>

<style scoped>
.shelf {
  padding: 6px 14px calc(var(--tabbar-h) + var(--safe-bottom) + 20px);
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.empty-wrap {
  padding-top: 8px;
}

.group {
  animation: fade-up 0.34s var(--ease) both;
}

.group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.section-title {
  margin-bottom: 8px;
}

.status-pip {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--pink-400);
}

.status-pip.s-reading {
  background: #d9738d;
}

.status-pip.s-read {
  background: #8fb09a;
}

.add-mini {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--pink-100);
  color: var(--pink-700);
  font-size: 15px;
  font-weight: 700;
  line-height: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 8px;
}

.add-mini:active {
  transform: scale(0.92);
}

.cards {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
</style>
