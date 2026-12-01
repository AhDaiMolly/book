<script setup lang="ts">
import { computed } from 'vue'
import { store } from '../lib/store'

defineProps<{
  title: string
  showAdd?: boolean
}>()

const emit = defineEmits<{
  (e: 'add'): void
  (e: 'openSync'): void
}>()

const syncing = computed(() => store.state.syncState === 'syncing')
const hasError = computed(() => store.state.syncState === 'error')
const dirty = computed(() => store.isDirty.value)
const pending = computed(() => store.pendingChanges.value)
const configured = computed(() => store.configured.value)

const syncLabel = computed(() => {
  if (!configured.value) return '同步未配置'
  if (syncing.value) return '正在同步…'
  if (hasError.value) return '同步失败，点此查看'
  if (dirty.value) return `${pending.value} 项变更待同步`
  return '数据已同步'
})
</script>

<template>
  <header class="topbar">
    <div class="bar-row">
      <div class="brand">
        <span class="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M3 5.5c3-1.2 6-1.2 9 .4V20c-3-1.6-6-1.6-9-.4Z" />
            <path d="M21 5.5c-3-1.2-6-1.2-9 .4V20c3-1.6 6-1.6 9-.4Z" />
          </svg>
        </span>
        <h1 class="brand-title">{{ title }}</h1>
      </div>

      <div class="actions">
        <button
          class="icon-btn sync"
          type="button"
          :class="{ busy: syncing, err: hasError, dirty: dirty && !syncing }"
          :aria-label="syncLabel"
          data-testid="sync-btn"
          @click="emit('openSync')"
        >
          <svg v-if="!syncing" class="ico" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20 11a8 8 0 0 0-13.7-5.6M4 13a8 8 0 0 0 13.7 5.6" />
            <path d="M20 4v7h-7M4 20v-7h7" />
          </svg>
          <span v-else class="spinner" aria-hidden="true" />
          <span v-if="dirty && !syncing" class="dot-badge" data-testid="dirty-badge">
            {{ pending > 9 ? '9+' : pending }}
          </span>
        </button>

        <button
          v-if="showAdd"
          class="icon-btn add"
          type="button"
          aria-label="添加书籍"
          data-testid="add-btn"
          @click="emit('add')"
        >
          <svg class="ico" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      </div>
    </div>
  </header>
</template>

<style scoped>
.topbar {
  position: sticky;
  top: 0;
  z-index: 30;
  /* iOS 26.1 env() 可能返回 0：用固定下限兜底，背景色铺满顶部避免露出白条 */
  padding-top: var(--safe-top);
  background: linear-gradient(180deg, var(--pink-50) 0%, rgba(255, 246, 248, 0.86) 70%, rgba(255, 246, 248, 0) 100%);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
}

.bar-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  height: var(--topbar-h);
  padding: 0 14px 0 16px;
}

.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.brand-mark {
  width: 22px;
  height: 22px;
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 7px;
  background: linear-gradient(135deg, var(--pink-300), var(--pink-500));
}

.brand-mark svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: #fff;
  stroke-width: 1.6;
  stroke-linecap: round;
}

.brand-title {
  margin: 0;
  font-size: 17px;
  font-weight: 800;
  letter-spacing: 0.04em;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}

.icon-btn {
  position: relative;
  width: 36px;
  height: 36px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: var(--pink-100);
  color: var(--pink-700);
  transition: transform 0.16s var(--ease), background-color 0.16s var(--ease);
}

.icon-btn:active {
  transform: scale(0.92);
}

.icon-btn.add {
  background: linear-gradient(135deg, var(--pink-400), var(--pink-500));
  color: #fff;
  box-shadow: 0 3px 10px rgba(211, 138, 156, 0.34);
}

.icon-btn.sync.err {
  background: #fbe9ec;
  color: var(--err);
}

.ico {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.icon-btn.add .ico {
  stroke-width: 2.2;
}

.spinner {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 2px solid rgba(156, 90, 108, 0.28);
  border-top-color: var(--pink-600);
  animation: spin 0.8s linear infinite;
}

.dot-badge {
  position: absolute;
  top: -2px;
  right: -2px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--pink-600);
  color: #fff;
  font-size: 10px;
  font-weight: 800;
  line-height: 16px;
  text-align: center;
  box-shadow: 0 1px 4px rgba(154, 90, 108, 0.3);
}
</style>
