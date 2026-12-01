<script setup lang="ts">
withDefaults(
  defineProps<{
    title: string
    hint?: string
    actionLabel?: string
    /** 图标形态：book / search / stats */
    icon?: 'book' | 'search' | 'stats'
    compact?: boolean
  }>(),
  { hint: '', actionLabel: '', icon: 'book', compact: false }
)

const emit = defineEmits<{ (e: 'action'): void }>()
</script>

<template>
  <div class="empty" :class="{ compact }">
    <div class="art" aria-hidden="true">
      <svg v-if="icon === 'book'" viewBox="0 0 64 64">
        <rect x="8" y="14" width="22" height="38" rx="3" />
        <rect x="34" y="14" width="22" height="38" rx="3" />
        <path d="M30 14v40" class="spine" />
      </svg>
      <svg v-else-if="icon === 'search'" viewBox="0 0 64 64">
        <circle cx="27" cy="27" r="15" />
        <path d="M38 38 50 50" class="spine" />
      </svg>
      <svg v-else viewBox="0 0 64 64">
        <rect x="9" y="34" width="9" height="20" rx="3" />
        <rect x="23" y="24" width="9" height="30" rx="3" />
        <rect x="37" y="16" width="9" height="38" rx="3" />
        <rect x="51" y="28" width="4" height="26" rx="2" />
      </svg>
    </div>
    <p class="title">{{ title }}</p>
    <p v-if="hint" class="hint">{{ hint }}</p>
    <button v-if="actionLabel" class="btn btn-ghost action" type="button" @click="emit('action')">
      {{ actionLabel }}
    </button>
  </div>
</template>

<style scoped>
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 44px 20px 40px;
  text-align: center;
  animation: fade-up 0.4s var(--ease) both;
}

.empty.compact {
  padding: 22px 16px;
}

.art {
  width: 64px;
  height: 64px;
  opacity: 0.85;
  margin-bottom: 2px;
}

.empty.compact .art {
  width: 44px;
  height: 44px;
}

.art svg {
  width: 100%;
  height: 100%;
}

.art svg rect,
.art svg circle {
  fill: var(--pink-150);
  stroke: var(--pink-300);
  stroke-width: 1.5;
}

.art svg .spine {
  fill: none;
  stroke: var(--pink-400);
  stroke-width: 1.5;
}

.title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--text);
}

.hint {
  margin: 0;
  max-width: 260px;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--text-dim);
}

.action {
  margin-top: 6px;
}
</style>
