<script setup lang="ts">
import { ref, onBeforeUnmount } from 'vue'
import type { Book, BookStatus, Tag } from '../lib/types'
import { STATUS_LABEL } from '../lib/types'
import { coverGradient, coverChar, coverTextColor } from '../lib/format'
import StarRating from './StarRating.vue'
import TagChips from './TagChips.vue'

const props = defineProps<{
  book: Book
  tags: Tag[]
}>()

const emit = defineEmits<{
  (e: 'edit', book: Book): void
  (e: 'rating', id: string, rating: number | null): void
  (e: 'status', id: string, status: BookStatus): void
}>()

const sheetOpen = ref(false)
let pressTimer: number | null = null
let suppressClick = false

const STATUS_OPTIONS: BookStatus[] = ['reading', 'planned', 'read']

function clearPress() {
  if (pressTimer !== null) {
    window.clearTimeout(pressTimer)
    pressTimer = null
  }
}

/** 长按 0.5s 呼出状态切换（V1-3），松手后抑制这次点击，避免又打开编辑表单 */
function startPress() {
  clearPress()
  suppressClick = false
  pressTimer = window.setTimeout(() => {
    pressTimer = null
    suppressClick = true
    sheetOpen.value = true
  }, 500)
}

function onCardClick() {
  if (suppressClick) {
    suppressClick = false
    return
  }
  emit('edit', props.book)
}

function onRating(value: number | null) {
  emit('rating', props.book.id, value)
}

function openSheet() {
  sheetOpen.value = true
}

function chooseStatus(status: BookStatus) {
  sheetOpen.value = false
  if (status !== props.book.status) emit('status', props.book.id, status)
}

onBeforeUnmount(clearPress)
</script>

<template>
  <div
    class="book-card"
    role="button"
    tabindex="0"
    data-testid="book-card"
    :data-book-id="book.id"
    :data-book-title="book.title"
    @pointerdown.prevent="startPress"
    @pointerup="clearPress"
    @pointerleave="clearPress"
    @pointercancel="clearPress"
    @click="onCardClick"
    @keydown.enter.prevent="emit('edit', book)"
  >
    <div
      class="cover"
      :style="{ background: coverGradient(book.id), color: coverTextColor(book.id) }"
      aria-hidden="true"
    >
      <span class="cover-char">{{ coverChar(book.title) }}</span>
      <span class="cover-status">{{ STATUS_LABEL[book.status] }}</span>
    </div>

    <div class="body">
      <div class="title-row">
        <p class="book-title" data-testid="book-title">{{ book.title }}</p>
        <button
          class="status-dot"
          type="button"
          :class="`s-${book.status}`"
          :aria-label="`切换状态，当前${STATUS_LABEL[book.status]}`"
          data-testid="status-badge"
          @click.stop="openSheet"
        >
          {{ STATUS_LABEL[book.status] }}
        </button>
      </div>
      <p class="book-author" data-testid="book-author">{{ book.author || '未填作者' }}</p>

      <div class="rating-row">
        <StarRating :model-value="book.rating" @update:model-value="onRating" />
        <span class="rating-num">{{ book.rating === null ? '未评分' : `${book.rating}` }}</span>
      </div>

      <TagChips
        v-if="book.tags.length"
        class="card-tags"
        :tags="tags"
        :selected="book.tags"
        :limit="3"
      />
      <p v-else-if="book.note" class="book-note">{{ book.note }}</p>
    </div>

    <Teleport to="body">
      <Transition name="sheet">
        <div v-if="sheetOpen" class="sheet-overlay" @click.self="sheetOpen = false">
          <div class="sheet" role="dialog" aria-modal="true">
            <p class="sheet-title">把《{{ book.title }}》移到</p>
            <div class="sheet-options">
              <button
                v-for="s in STATUS_OPTIONS"
                :key="s"
                type="button"
                class="sheet-opt"
                :class="[`s-${s}`, { current: s === book.status }]"
                :data-testid="`status-opt-${s}`"
                @click="chooseStatus(s)"
              >
                {{ STATUS_LABEL[s] }}
              </button>
            </div>
            <button class="btn btn-plain sheet-cancel" type="button" @click="sheetOpen = false">
              取消
            </button>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.book-card {
  display: flex;
  gap: 11px;
  padding: 11px;
  border-radius: var(--radius-md);
  background: var(--surface);
  border: 1px solid var(--line);
  box-shadow: var(--shadow-sm);
  transition: transform 0.16s var(--ease), box-shadow 0.16s var(--ease);
  animation: fade-up 0.32s var(--ease) both;
  user-select: none;
  -webkit-user-select: none;
  touch-action: manipulation;
}

.book-card:active {
  transform: scale(0.985);
  box-shadow: var(--shadow-md);
}

.cover {
  position: relative;
  flex: 0 0 auto;
  width: 54px;
  height: 76px;
  border-radius: 8px 8px 8px 3px;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: inset -3px 0 0 rgba(255, 255, 255, 0.45),
    inset 3px 0 0 rgba(122, 70, 83, 0.08);
  overflow: hidden;
}

.cover-char {
  font-size: 22px;
  font-weight: 700;
  letter-spacing: 0;
}

.cover-status {
  position: absolute;
  bottom: 4px;
  left: 0;
  right: 0;
  font-size: 9px;
  font-weight: 700;
  text-align: center;
  opacity: 0.55;
}

.body {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.title-row {
  display: flex;
  align-items: flex-start;
  gap: 6px;
}

.book-title {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  font-size: 14.5px;
  font-weight: 650;
  line-height: 1.4;
  color: var(--text);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  word-break: break-word;
}

.book-author {
  margin: 0;
  font-size: 12px;
  color: var(--text-dim);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.status-dot {
  flex: 0 0 auto;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 700;
  line-height: 1.7;
  background: var(--pink-100);
  color: var(--pink-700);
}

.status-dot.s-reading {
  background: #fde3ea;
  color: #b04d67;
}

.status-dot.s-read {
  background: #eef3ee;
  color: #6b8a76;
}

.rating-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 3px;
}

.rating-num {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-faint);
}

.card-tags {
  margin-top: 3px;
}

.book-note {
  margin: 3px 0 0;
  font-size: 11.5px;
  color: var(--text-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 状态切换底部弹层 */
.sheet-overlay {
  position: fixed;
  inset: 0;
  z-index: 90;
  display: flex;
  align-items: flex-end;
  background: rgba(74, 58, 64, 0.3);
  backdrop-filter: blur(2px);
  -webkit-backdrop-filter: blur(2px);
}

.sheet {
  width: 100%;
  padding: 18px 16px calc(14px + var(--safe-bottom));
  border-radius: var(--radius-xl) var(--radius-xl) 0 0;
  background: var(--surface);
  box-shadow: 0 -8px 28px rgba(154, 90, 108, 0.16);
  animation: sheet-up 0.24s var(--ease) both;
}

.sheet-title {
  margin: 0 0 14px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-dim);
  text-align: center;
  padding: 0 8px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sheet-options {
  display: flex;
  gap: 8px;
}

.sheet-opt {
  flex: 1;
  min-height: 46px;
  border-radius: var(--radius-md);
  font-size: 14px;
  font-weight: 700;
  background: var(--surface-soft);
  border: 1px solid var(--line);
  color: var(--text);
  transition: transform 0.14s var(--ease);
}

.sheet-opt:active {
  transform: scale(0.97);
}

.sheet-opt.current {
  background: var(--pink-150);
  border-color: var(--pink-300);
  color: var(--pink-700);
}

.sheet-cancel {
  width: 100%;
  margin-top: 8px;
}

@keyframes sheet-up {
  from {
    transform: translateY(100%);
  }
  to {
    transform: translateY(0);
  }
}

.sheet-enter-active,
.sheet-leave-active {
  transition: opacity 0.2s var(--ease);
}

.sheet-enter-from,
.sheet-leave-to {
  opacity: 0;
}
</style>
