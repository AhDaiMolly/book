<script setup lang="ts">
import { computed, ref, watch, nextTick } from 'vue'
import type { Book, BookStatus } from '../lib/types'
import { STATUS_LABEL } from '../lib/types'
import type { BookInput } from '../lib/store'
import { store } from '../lib/store'
import { NOTE_MAX, TITLE_MAX } from '../lib/schema'
import StarRating from './StarRating.vue'

const props = defineProps<{
  open: boolean
  /** 传 null = 新增；传书籍 = 编辑 */
  book: Book | null
  /** 新增时的初始状态（从书架某分区的「＋」进入时用该分区状态，默认 planned） */
  initialStatus?: BookStatus
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'save', input: BookInput, editingId: string | null): void
  (e: 'delete', id: string): void
}>()

const STATUS_OPTIONS: BookStatus[] = ['reading', 'planned', 'read']

const title = ref('')
const author = ref('')
const status = ref<BookStatus>('planned')
const rating = ref<number | null>(null)
const selectedTags = ref<string[]>([])
const note = ref('')
const startedAt = ref('')
const finishedAt = ref('')
const draftTag = ref('')
const error = ref('')
const titleInput = ref<HTMLInputElement | null>(null)

const isEditing = computed(() => props.book !== null)
const allTags = computed(() => store.state.tags)
const titleTooLong = computed(() => title.value.trim().length > TITLE_MAX)

watch(
  () => [props.open, props.book, props.initialStatus] as const,
  ([open, book, initial]) => {
    if (!open) {
      error.value = ''
      return
    }
    error.value = ''
    draftTag.value = ''
    if (book) {
      title.value = book.title
      author.value = book.author
      status.value = book.status === 'dnf' ? 'planned' : book.status
      rating.value = book.rating
      selectedTags.value = book.tags.slice()
      note.value = book.note
      startedAt.value = book.started_at ?? ''
      finishedAt.value = book.finished_at ?? ''
    } else {
      title.value = ''
      author.value = ''
      status.value = initial && initial !== 'dnf' ? initial : 'planned'
      rating.value = null
      selectedTags.value = []
      note.value = ''
      startedAt.value = ''
      finishedAt.value = ''
    }
    nextTick(() => {
      titleInput.value?.focus()
    })
  },
  { immediate: true }
)

function toggleTag(name: string) {
  if (selectedTags.value.includes(name)) {
    selectedTags.value = selectedTags.value.filter((t) => t !== name)
  } else {
    selectedTags.value = [...selectedTags.value, name]
  }
}

function addDraftTag() {
  const name = draftTag.value.trim()
  if (!name) return
  const resolved = store.ensureTag(name)
  if (!resolved) {
    error.value = '标签名不合法或已存在'
    return
  }
  if (!selectedTags.value.includes(resolved)) {
    selectedTags.value = [...selectedTags.value, resolved]
  }
  draftTag.value = ''
  error.value = ''
}

function submit() {
  const t = title.value.trim()
  const a = author.value.trim()
  if (!t) {
    error.value = '请填写书名'
    return
  }
  if (!a) {
    error.value = '请填写作者'
    return
  }
  error.value = ''
  emit(
    'save',
    {
      title: t,
      author: a,
      status: status.value,
      rating: rating.value,
      tags: selectedTags.value.slice(),
      note: note.value.trim(),
      started_at: startedAt.value || null,
      finished_at: finishedAt.value || null
    },
    props.book ? props.book.id : null
  )
}

/**
 * 删除请求直接抛给上层（App.vue）统一弹确认框。
 * 这里不再自己弹一次确认 —— 两层确认会让「删除」看起来点了没反应
 * （弹出一个和刚才几乎一样的框），已在上层合并为单次确认。
 */
function requestDelete() {
  if (props.book) emit('delete', props.book.id)
}
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div v-if="open" class="modal-overlay" @click.self="emit('close')">
        <div class="modal" role="dialog" aria-modal="true" data-testid="book-form">
          <header class="modal-head">
            <button class="btn btn-plain" type="button" data-testid="form-cancel" @click="emit('close')">
              取消
            </button>
            <h2 class="modal-title">{{ isEditing ? '编辑书籍' : '添加书籍' }}</h2>
            <button class="btn btn-plain save" type="button" data-testid="form-save" @click="submit">
              保存
            </button>
          </header>

          <div class="modal-body scroll-y">
            <label class="form-row">
              <span class="label">书名 <i class="req">*</i></span>
              <input
                ref="titleInput"
                v-model="title"
                class="field"
                type="text"
                placeholder="例如：三体"
                data-testid="input-title"
                autocomplete="off"
                autocapitalize="off"
                spellcheck="false"
              />
              <span v-if="titleTooLong" class="soft-warn">
                书名超过 {{ TITLE_MAX }} 字，仍可保存（卡片上会自动截断）
              </span>
            </label>

            <label class="form-row">
              <span class="label">作者 <i class="req">*</i></span>
              <input
                v-model="author"
                class="field"
                type="text"
                placeholder="多位作者用「、」分隔"
                data-testid="input-author"
                autocomplete="off"
                autocapitalize="off"
                spellcheck="false"
              />
            </label>

            <div class="form-row">
              <span class="label">状态</span>
              <div class="status-group" data-testid="status-group">
                <button
                  v-for="s in STATUS_OPTIONS"
                  :key="s"
                  type="button"
                  class="status-chip"
                  :class="[`s-${s}`, { active: status === s }]"
                  :data-testid="`form-status-${s}`"
                  @click="status = s"
                >
                  {{ STATUS_LABEL[s] }}
                </button>
              </div>
            </div>

            <div class="form-row">
              <span class="label">评分</span>
              <div class="rating-line">
                <StarRating v-model="rating" size="lg" data-testid="form-stars" />
                <button
                  v-if="rating !== null"
                  type="button"
                  class="btn btn-plain"
                  data-testid="clear-rating"
                  @click="rating = null"
                >
                  清除
                </button>
                <span v-else class="rating-hint">点星星评分（0.5 星步进）</span>
              </div>
            </div>

            <div class="form-row">
              <span class="label">标签</span>
              <div v-if="allTags.length" class="tag-picker">
                <button
                  v-for="t in allTags"
                  :key="t.name"
                  type="button"
                  class="tag-opt"
                  :class="{ active: selectedTags.includes(t.name) }"
                  :data-testid="`tag-opt-${t.name}`"
                  @click="toggleTag(t.name)"
                >
                  {{ t.name }}
                </button>
              </div>
              <p v-else class="hint-text">还没有预设标签，可在下方新建，或去「设置」里管理。</p>
              <div class="draft-tag">
                <input
                  v-model="draftTag"
                  class="field"
                  type="text"
                  maxlength="20"
                  placeholder="新建标签"
                  data-testid="input-draft-tag"
                  autocomplete="off"
                  @keydown.enter.prevent="addDraftTag"
                />
                <button class="btn btn-ghost" type="button" data-testid="add-draft-tag" @click="addDraftTag">
                  添加
                </button>
              </div>
            </div>

            <label class="form-row">
              <span class="label">备注 <span class="optional">可选</span></span>
              <textarea
                v-model="note"
                class="field textarea"
                :maxlength="NOTE_MAX"
                rows="2"
                placeholder="一句话备注，例如：朋友推荐"
                data-testid="input-note"
              />
              <span class="counter">{{ note.length }}/{{ NOTE_MAX }}</span>
            </label>

            <div class="form-row two-col">
              <label class="col">
                <span class="label">开始读</span>
                <input v-model="startedAt" class="field" type="date" data-testid="input-started" />
              </label>
              <label class="col">
                <span class="label">读完</span>
                <input v-model="finishedAt" class="field" type="date" data-testid="input-finished" />
              </label>
            </div>

            <p v-if="error" class="error-text" data-testid="form-error">{{ error }}</p>

            <button
              v-if="isEditing"
              class="btn btn-danger delete-btn"
              type="button"
              data-testid="form-delete"
              @click="requestDelete"
            >
              删除这本书
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 70;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(74, 58, 64, 0.32);
  backdrop-filter: blur(2px);
  -webkit-backdrop-filter: blur(2px);
}

.modal {
  width: 100%;
  max-width: 560px;
  max-height: 92vh;
  display: flex;
  flex-direction: column;
  border-radius: var(--radius-xl) var(--radius-xl) 0 0;
  background: var(--surface);
  box-shadow: 0 -10px 40px rgba(154, 90, 108, 0.2);
  animation: modal-up 0.28s var(--ease) both;
}

.modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px 6px;
  border-bottom: 1px solid var(--line);
  padding-top: max(8px, env(safe-area-inset-top));
}

.modal-title {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
}

.modal-head .save {
  color: var(--pink-700);
  font-weight: 700;
}

.modal-body {
  flex: 1 1 auto;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  padding: 14px 16px calc(20px + var(--safe-bottom));
  display: flex;
  flex-direction: column;
  gap: 15px;
}

.form-row {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.label {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--text-dim);
  letter-spacing: 0.02em;
}

.req {
  color: var(--pink-500);
  font-style: normal;
}

.optional {
  font-weight: 500;
  color: var(--text-faint);
}

.field.textarea {
  min-height: 62px;
  resize: none;
  line-height: 1.55;
}

.counter {
  align-self: flex-end;
  font-size: 11px;
  color: var(--text-faint);
}

.soft-warn {
  font-size: 11.5px;
  color: var(--warn);
  line-height: 1.5;
}

.status-group {
  display: flex;
  gap: 7px;
}

.status-chip {
  flex: 1;
  min-height: 40px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--line-strong);
  background: var(--surface);
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-dim);
  transition: all 0.16s var(--ease);
}

.status-chip.active {
  background: var(--pink-150);
  border-color: var(--pink-400);
  color: var(--pink-700);
}

.status-chip.s-reading.active {
  background: #fde3ea;
  border-color: #e7a9ba;
  color: #b04d67;
}

.status-chip.s-read.active {
  background: #eaf1ec;
  border-color: #b6cdbd;
  color: #5f7d6b;
}

.rating-line {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 40px;
}

.rating-hint {
  font-size: 12px;
  color: var(--text-faint);
}

.tag-picker {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.tag-opt {
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid var(--line-strong);
  background: var(--surface);
  font-size: 13px;
  font-weight: 600;
  color: var(--text-dim);
  transition: all 0.16s var(--ease);
}

.tag-opt.active {
  background: var(--pink-150);
  border-color: var(--pink-400);
  color: var(--pink-700);
}

.hint-text {
  margin: 0;
  font-size: 12px;
  color: var(--text-faint);
}

.draft-tag {
  display: flex;
  gap: 8px;
  margin-top: 2px;
}

.draft-tag .field {
  flex: 1;
}

.two-col {
  flex-direction: row;
  gap: 10px;
}

.two-col .col {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
}

.error-text {
  margin: 0;
  font-size: 12.5px;
  color: var(--err);
  font-weight: 600;
}

.delete-btn {
  margin-top: 2px;
  width: 100%;
}

@keyframes modal-up {
  from {
    transform: translateY(100%);
  }
  to {
    transform: translateY(0);
  }
}

.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.22s var(--ease);
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}
</style>
