<script setup lang="ts">
import type { RouteName } from '../lib/types'

defineProps<{ current: RouteName }>()

const emit = defineEmits<{ (e: 'navigate', route: RouteName): void }>()

const TABS: { key: RouteName; label: string }[] = [
  { key: 'shelf', label: '书架' },
  { key: 'pick', label: '挑书' },
  { key: 'stats', label: '统计' },
  { key: 'settings', label: '设置' }
]
</script>

<template>
  <nav class="tabbar" aria-label="主导航">
    <button
      v-for="tab in TABS"
      :key="tab.key"
      type="button"
      class="tab"
      :class="{ active: current === tab.key }"
      :data-testid="`tab-${tab.key}`"
      :aria-current="current === tab.key ? 'page' : undefined"
      @click="emit('navigate', tab.key)"
    >
      <span class="tab-ico" aria-hidden="true">
        <svg v-if="tab.key === 'shelf'" viewBox="0 0 24 24">
          <path d="M4 5.5c2.6-1 5.2-1 7.8.3V19c-2.6-1.3-5.2-1.3-7.8-.3Z" />
          <path d="M20 5.5c-2.6-1-5.2-1-7.8.3V19c2.6-1.3 5.2-1.3 7.8-.3Z" />
        </svg>
        <svg v-else-if="tab.key === 'pick'" viewBox="0 0 24 24">
          <circle cx="10.5" cy="10.5" r="6" />
          <path d="M15 15l4.5 4.5" />
        </svg>
        <svg v-else-if="tab.key === 'stats'" viewBox="0 0 24 24">
          <path d="M4.5 19.5h15" />
          <path d="M7.5 19v-5.5M12 19v-9M16.5 19v-6" />
        </svg>
        <svg v-else viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1v.2a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1.1-1.5 1.6 1.6 0 0 0-1.8.4l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0-1.1-2.7h-.2a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1.1 1.6 1.6 0 0 0-.4-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3h.1a1.6 1.6 0 0 0 1-1.5v-.2a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8v.1a1.6 1.6 0 0 0 1.5 1h.2a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1Z" />
        </svg>
      </span>
      <span class="tab-label">{{ tab.label }}</span>
    </button>
  </nav>
</template>

<style scoped>
.tabbar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 40;
  display: flex;
  align-items: stretch;
  height: calc(var(--tabbar-h) + var(--safe-bottom));
  padding-bottom: var(--safe-bottom);
  background: rgba(255, 255, 255, 0.9);
  border-top: 1px solid var(--line);
  backdrop-filter: blur(16px) saturate(150%);
  -webkit-backdrop-filter: blur(16px) saturate(150%);
}

.tab {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  color: var(--text-faint);
  transition: color 0.16s var(--ease);
}

.tab .tab-ico {
  width: 21px;
  height: 21px;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.18s var(--ease);
}

.tab-ico svg {
  width: 100%;
  height: 100%;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.tab .tab-label {
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.tab.active {
  color: var(--pink-700);
}

.tab.active .tab-ico {
  transform: translateY(-1px) scale(1.06);
}

.tab.active .tab-label {
  font-weight: 800;
}
</style>
