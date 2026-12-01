<script setup lang="ts">
import { computed } from 'vue'
import type { Tag } from '../lib/types'
import { tagColor } from '../lib/format'

const props = withDefaults(
  defineProps<{
    /** 可选的标签源 */
    tags: Tag[]
    /** 已选中的标签名 */
    selected?: string[]
    /** 最多显示几个（书架卡片用 3） */
    limit?: number
    /** 是否可点选 */
    interactive?: boolean
    /** 空数组时的占位 */
    showNone?: boolean
    size?: 'sm' | 'md'
  }>(),
  { selected: () => [], limit: 0, interactive: false, showNone: false, size: 'sm' }
)

const emit = defineEmits<{
  (e: 'toggle', name: string): void
}>()

const shown = computed(() => {
  const all = props.selected ?? []
  return props.limit > 0 ? all.slice(0, props.limit) : all
})

const overflow = computed(() => {
  const total = (props.selected ?? []).length
  return props.limit > 0 && total > props.limit ? total - props.limit : 0
})

const palette = computed(() => {
  const map = new Map<string, string>()
  for (const t of props.tags) map.set(t.name, t.color)
  return map
})

function colorOf(name: string) {
  return tagColor(palette.value.get(name))
}

function onClick(name: string) {
  if (!props.interactive) return
  emit('toggle', name)
}
</script>

<template>
  <div v-if="shown.length || showNone" class="chips" :class="size">
    <button
      v-for="name in shown"
      :key="name"
      type="button"
      class="chip"
      :class="{ selectable: interactive }"
      :style="{ background: colorOf(name).bg, color: colorOf(name).fg }"
      :disabled="!interactive"
      @click.stop="onClick(name)"
    >
      <span class="dot" :style="{ background: colorOf(name).dot }" />
      {{ name }}
    </button>
    <span v-if="overflow > 0" class="chip more">+{{ overflow }}</span>
  </div>
</template>

<style scoped>
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  align-items: center;
  min-height: 18px;
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.6;
  white-space: nowrap;
  transition: transform 0.14s var(--ease), filter 0.14s var(--ease);
}

.chips.md .chip {
  font-size: 13px;
  padding: 4px 11px;
}

.chip .dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  flex: 0 0 auto;
}

.chip.selectable:active {
  transform: scale(0.94);
}

.chip.more {
  background: var(--pink-100);
  color: var(--text-dim);
}

.chip:disabled {
  cursor: default;
}
</style>
