<script setup lang="ts">
import { computed } from 'vue'
import type { BookStatus } from '../lib/types'
import { STATUS_LABEL } from '../lib/types'
import type { FilterState } from '../lib/filter'

const props = defineProps<{
  state: FilterState
}>()

const emit = defineEmits<{
  (e: 'clearQuery'): void
  (e: 'setStatus', status: BookStatus | 'all'): void
  (e: 'removeTag', name: string): void
  (e: 'clearAll'): void
  (e: 'back'): void
}>()

const visible = computed(
  () => Boolean(props.state.query.trim()) || props.state.status !== 'all' || props.state.tags.length > 0
)
</script>

<template>
  <Transition name="bar">
    <div v-if="visible" class="summary" data-testid="filter-summary">
      <span class="label">筛选中</span>

      <button v-if="state.query.trim()" class="pill" type="button" data-testid="summary-query" @click="emit('clearQuery')">
        「{{ state.query }}」
        <span class="x" aria-hidden="true">×</span>
      </button>

      <button
        v-if="state.status !== 'all'"
        class="pill"
        type="button"
        data-testid="summary-status"
        @click="emit('setStatus', 'all')"
      >
        {{ STATUS_LABEL[state.status as BookStatus] }}
        <span class="x" aria-hidden="true">×</span>
      </button>

      <button
        v-for="t in state.tags"
        :key="t"
        class="pill"
        type="button"
        :data-testid="`summary-tag-${t}`"
        @click="emit('removeTag', t)"
      >
        {{ t }}
        <span class="x" aria-hidden="true">×</span>
      </button>

      <button class="clear" type="button" data-testid="clear-all" @click="emit('clearAll')">
        全部清除
      </button>
    </div>
  </Transition>
</template>

<style scoped>
.summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 8px 14px 10px;
}

.label {
  font-size: 11px;
  font-weight: 700;
  color: var(--text-faint);
  letter-spacing: 0.06em;
}

.pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px 3px 10px;
  border-radius: 999px;
  background: var(--pink-100);
  color: var(--pink-700);
  font-size: 12px;
  font-weight: 600;
  max-width: 60vw;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pill .x {
  font-size: 13px;
  line-height: 1;
  opacity: 0.6;
}

.clear {
  margin-left: auto;
  font-size: 11.5px;
  font-weight: 700;
  color: var(--text-dim);
  padding: 2px 4px;
}

.bar-enter-active,
.bar-leave-active {
  transition: opacity 0.16s var(--ease), transform 0.16s var(--ease);
}

.bar-enter-from,
.bar-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
</style>
