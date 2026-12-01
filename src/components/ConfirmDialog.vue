<script setup lang="ts">
withDefaults(
  defineProps<{
    open: boolean
    title: string
    message?: string
    confirmLabel?: string
    cancelLabel?: string
    danger?: boolean
  }>(),
  { message: '', confirmLabel: '确认', cancelLabel: '取消', danger: false }
)

const emit = defineEmits<{
  (e: 'confirm'): void
  (e: 'cancel'): void
}>()
</script>

<template>
  <Teleport to="body">
    <Transition name="dlg">
      <div v-if="open" class="overlay" @click.self="emit('cancel')" data-testid="confirm-dialog">
        <div class="dialog" role="dialog" aria-modal="true">
          <h3 class="dlg-title">{{ title }}</h3>
          <p v-if="message" class="dlg-msg">{{ message }}</p>
          <div class="dlg-actions">
            <button class="btn btn-ghost" type="button" data-testid="confirm-cancel" @click="emit('cancel')">
              {{ cancelLabel }}
            </button>
            <button
              class="btn"
              :class="danger ? 'btn-danger' : 'btn-primary'"
              type="button"
              data-testid="confirm-ok"
              @click="emit('confirm')"
            >
              {{ confirmLabel }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  z-index: 80;
  /* 关掉移动端双击缩放与 300ms 点击延迟，保证「删除」这类按钮点得中（P1-3） */
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(74, 58, 64, 0.34);
  backdrop-filter: blur(3px);
  -webkit-backdrop-filter: blur(3px);
}

.dialog {
  width: 100%;
  max-width: 320px;
  touch-action: manipulation;
  padding: 20px;
  border-radius: var(--radius-lg);
  background: var(--surface);
  box-shadow: var(--shadow-lg);
  animation: pop-in 0.26s var(--ease) both;
}

.dlg-title {
  margin: 0 0 8px;
  font-size: 16px;
  font-weight: 700;
}

.dlg-msg {
  margin: 0 0 18px;
  font-size: 13.5px;
  line-height: 1.6;
  color: var(--text-dim);
  word-break: break-word;
}

.dlg-actions {
  display: flex;
  gap: 10px;
  justify-content: flex-end;
}

.dlg-actions .btn {
  flex: 1;
  /* 按钮本身也要能立刻响应真实触摸事件 */
  touch-action: manipulation;
}

.dlg-enter-active,
.dlg-leave-active {
  transition: opacity 0.2s var(--ease);
}

.dlg-enter-from,
.dlg-leave-to {
  opacity: 0;
}
</style>
