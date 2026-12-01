<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    modelValue: number | null
    readonly?: boolean
    size?: 'sm' | 'md' | 'lg'
  }>(),
  { readonly: false, size: 'sm' }
)

const emit = defineEmits<{
  (e: 'update:modelValue', value: number | null): void
}>()

const value = computed<number>(() => (props.modelValue === null ? 0 : props.modelValue))

/** 第 i 颗星（1..5）被填充的比例 */
function fillPercent(i: number): number {
  const frac = Math.min(1, Math.max(0, value.value - (i - 1)))
  return frac * 100
}

/**
 * 点星星改分：左半边 = i-0.5，右半边 = i。
 * 再点一次当前分数 = 清空为未评分（对应「可清空为未评分」）。
 */
function pick(i: number, half: number, event: Event): void {
  event.stopPropagation()
  if (props.readonly) return
  const next = half === 0.5 ? i - 0.5 : i
  if (props.modelValue === next) {
    emit('update:modelValue', null)
  } else {
    emit('update:modelValue', next)
  }
}

const label = computed(() => {
  if (props.modelValue === null) return '未评分'
  return `${props.modelValue} 分`
})
</script>

<template>
  <div
    class="stars"
    :class="[size, { interactive: !readonly }]"
    :aria-label="`评分：${label}`"
    role="img"
  >
    <div v-for="i in 5" :key="i" class="star-slot">
      <svg class="star-base" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 2.6 14.9 8.4 21.3 9.3 16.7 13.8 17.8 20.1 12 17.1 6.2 20.1 7.3 13.8 2.7 9.3 9.1 8.4Z" />
      </svg>
      <div class="star-fill" :style="{ width: fillPercent(i) + '%' }">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 2.6 14.9 8.4 21.3 9.3 16.7 13.8 17.8 20.1 12 17.1 6.2 20.1 7.3 13.8 2.7 9.3 9.1 8.4Z" />
        </svg>
      </div>
      <template v-if="!readonly">
        <button
          class="hit hit-left"
          type="button"
          :aria-label="`给 ${i - 0.5} 分`"
          @click="pick(i, 0.5, $event)"
        />
        <button
          class="hit hit-right"
          type="button"
          :aria-label="`给 ${i} 分`"
          @click="pick(i, 1, $event)"
        />
      </template>
    </div>
  </div>
</template>

<style scoped>
.stars {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  --star: 15px;
}

.stars.sm {
  --star: 13px;
}

.stars.md {
  --star: 16px;
}

.stars.lg {
  --star: 26px;
  gap: 4px;
}

.star-slot {
  position: relative;
  width: var(--star);
  height: var(--star);
  flex: 0 0 auto;
}

.star-base,
.star-fill svg {
  display: block;
  width: var(--star);
  height: var(--star);
}

.star-base path {
  fill: var(--pink-200);
}

.star-fill {
  position: absolute;
  inset: 0 auto 0 0;
  overflow: hidden;
  transition: width 0.18s var(--ease);
}

.star-fill svg {
  position: absolute;
  top: 0;
  left: 0;
}

.star-fill path {
  fill: var(--pink-500);
}

.interactive .hit {
  position: absolute;
  top: -4px;
  bottom: -4px;
  width: 55%;
  background: transparent;
  border: 0;
  padding: 0;
  z-index: 1;
}

.interactive .hit-left {
  left: -2px;
}

.interactive .hit-right {
  right: -2px;
}
</style>
