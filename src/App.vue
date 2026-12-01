<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import type { Book, BookStatus, RouteName } from './lib/types'
import { ROUTE_TITLE } from './lib/types'
import type { BookInput } from './lib/store'
import { store } from './lib/store'
import TopBar from './components/TopBar.vue'
import TabBar from './components/TabBar.vue'
import BookFormModal from './components/BookFormModal.vue'
import ConfirmDialog from './components/ConfirmDialog.vue'
import ToastHost from './components/ToastHost.vue'
import ShelfView from './views/ShelfView.vue'
import PickView from './views/PickView.vue'
import StatsView from './views/StatsView.vue'
import SettingsView from './views/SettingsView.vue'

const ROUTES: RouteName[] = ['shelf', 'pick', 'stats', 'settings']

const VIEWS = {
  shelf: ShelfView,
  pick: PickView,
  stats: StatsView,
  settings: SettingsView
} as const

/** 从 hash 解析当前视图；未知 hash 回落到书架（默认落地页） */
function parseRoute(hash: string): RouteName {
  const clean = hash.replace(/^#\/?/, '').split('?')[0]
  return (ROUTES as string[]).includes(clean) ? (clean as RouteName) : 'shelf'
}

const route = ref<RouteName>(parseRoute(window.location.hash))
const currentView = shallowRef(VIEWS[route.value])

/**
 * Tab 切换用 replaceState：不堆历史记录。
 * 主屏（standalone）应用里没有地址栏，「返回」不该在四个视图之间来回跳。
 */
function navigate(next: RouteName): void {
  if (next === route.value) return
  window.history.replaceState(null, '', `#/${next}`)
  route.value = next
  currentView.value = VIEWS[next]
}

function onHashChange(): void {
  const next = parseRoute(window.location.hash)
  if (next === route.value) return
  route.value = next
  currentView.value = VIEWS[next]
}

onMounted(() => {
    if (!window.location.hash) {
    window.history.replaceState(null, '', '#/shelf')
  }
  window.addEventListener('hashchange', onHashChange)
})

onUnmounted(() => {
  window.removeEventListener('hashchange', onHashChange)
})

/* ------------------------------------------------------------------ *
 * 加书 / 编辑表单
 * ------------------------------------------------------------------ */

const formOpen = ref(false)
const editing = ref<Book | null>(null)
/** 从书架某分区「＋」进入时预设的状态 */
const presetStatus = ref<BookStatus | undefined>(undefined)

function openCreate(status?: BookStatus): void {
  editing.value = null
  presetStatus.value = status
  formOpen.value = true
}

function openEdit(book: Book): void {
  editing.value = book
  presetStatus.value = undefined
  formOpen.value = true
}

function closeForm(): void {
  formOpen.value = false
  editing.value = null
  presetStatus.value = undefined
}

/** editing 为 null 即新增；BookFormModal 依据 book 是否为 null 区分新增/编辑 */
function onSave(input: BookInput, editingId: string | null): void {
  if (editingId === null || editing.value === null) {
    const book = store.addBook(input)
    store.showToast(`已添加《${book.title}》`, 'ok')
  } else {
    store.updateBook(editing.value.id, input)
    store.showToast('已保存修改', 'ok')
  }
  closeForm()
}

/* ------------------------------------------------------------------ *
 * 删除确认（B-11：二次确认，书名带入文案）
 * ------------------------------------------------------------------ */

const confirmOpen = ref(false)
const pendingDelete = ref<Book | null>(null)

function onDeleteRequest(id: string): void {
  const book = store.visibleBooks.value.find((b) => b.id === id) ?? null
  if (!book) return
  pendingDelete.value = book
  confirmOpen.value = true
}

function doDelete(): void {
  const book = pendingDelete.value
  confirmOpen.value = false
  pendingDelete.value = null
  if (!book) return
  store.deleteBook(book.id)
  closeForm()
  store.showToast(`已删除《${book.title}》`, 'ok')
}

function cancelDelete(): void {
  confirmOpen.value = false
  pendingDelete.value = null
}

/* ------------------------------------------------------------------ *
 * 顶部栏「同步」按钮 → 去设置页（同步入口集中在设置页，避免误触）
 * ------------------------------------------------------------------ */

function openSync(): void {
  navigate('settings')
}

const title = computed(() => ROUTE_TITLE[route.value])
const showAdd = computed(() => route.value === 'shelf' || route.value === 'pick')
const deleteMessage = computed(() => {
  const b = pendingDelete.value
  return b
    ? `《${b.title}》将从书架上移除。下次同步后，这个删除也会同步到其它设备。`
    : ''
})
</script>

<template>
  <div class="app-shell">
    <TopBar :title="title" :show-add="showAdd" @add="openCreate()" @open-sync="openSync" />

    <main class="app-main scroll-y">
      <!--
        keep-alive：上游要求「视图间切换不丢筛选状态」（V2 的搜索词/状态/标签/排序）。
        自带缓存 + 动态组件即可在切换时保留各视图内部的 reactive 状态。
      -->
      <keep-alive>
        <component
          :is="currentView"
          @edit="openEdit"
          @add="openCreate"
        />
      </keep-alive>
    </main>

    <TabBar :current="route" @navigate="navigate" />

    <BookFormModal
      :open="formOpen"
      :book="editing"
      :initial-status="presetStatus"
      @close="closeForm"
      @save="onSave"
      @delete="onDeleteRequest"
    />

    <ConfirmDialog
      :open="confirmOpen"
      title="确定删除这本书？"
      :message="deleteMessage"
      confirm-label="删除"
      danger
      @confirm="doDelete"
      @cancel="cancelDelete"
    />

    <ToastHost />
  </div>
</template>

<style scoped>
.app-shell {
  min-height: 100%;
  height: -webkit-fill-available;
  display: flex;
  flex-direction: column;
}

.app-main {
  flex: 1 1 auto;
  /* 顶部栏 sticky 在流内，这里不需要额外留白；底部由各视图自留 tabbar 高度 */
  min-height: 0;
  padding-top: 4px;
}
</style>
