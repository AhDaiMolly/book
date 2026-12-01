<script setup lang="ts">
import { store } from '../lib/store'

function close() {
  store.dismissToast()
}
</script>

<template>
  <Transition name="toast">
    <div
      v-if="store.state.toast"
      class="toast"
      :class="store.state.toast.tone"
      role="status"
      data-testid="toast"
      @click="close"
    >
      {{ store.state.toast.text }}
    </div>
  </Transition>
</template>

<style scoped>
.toast {
  position: fixed;
  left: 50%;
  transform: translateX(-50%);
  bottom: calc(var(--tabbar-h) + var(--safe-bottom) + 16px);
  z-index: 60;
  max-width: min(86vw, 420px);
  padding: 11px 18px;
  border-radius: 999px;
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.45;
  text-align: center;
  color: #fff;
  background: rgba(122, 70, 83, 0.94);
  box-shadow: var(--shadow-md);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}

.toast.ok {
  background: rgba(108, 150, 121, 0.95);
}

.toast.err {
  background: rgba(181, 82, 100, 0.95);
}

.toast-enter-active,
.toast-leave-active {
  transition: opacity 0.22s var(--ease), transform 0.22s var(--ease);
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateX(-50%) translateY(10px);
}
</style>
