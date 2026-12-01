<script setup lang="ts">
import { computed } from 'vue'
import { store } from '../lib/store'
import { formatRelative } from '../lib/format'

const emit = defineEmits<{
  (e: 'retry'): void
  (e: 'gotoConfig'): void
}>()

const syncing = computed(() => store.state.syncState === 'syncing')
const error = computed(() => store.state.syncError)
const configured = computed(() => store.configured.value)
const lastSynced = computed(() => store.state.settings.sync.last_synced_at)
const message = computed(() => store.state.lastSyncMessage)

/** 按错误分类给出不同文案与建议动作（C7/C8 要求鉴权与路径错误文案可区分） */
const errorCopy = computed(() => {
  const e = error.value
  if (!e) return null
  switch (e.kind) {
    case 'offline':
      return { title: '当前离线', body: '功能全部可用，联网后再点同步即可。', action: '重试' as const }
    case 'auth':
      return {
        title: '鉴权失败',
        body: '令牌无效、已过期，或没有该私有仓的 Contents 读写权限。请重新生成 PAT 并更新配置。',
        action: 'gotoConfig' as const
      }
    case 'notfound':
      return {
        title: '仓库或路径不存在',
        body: '请检查仓库名、分支名、文件路径是否填写正确，以及令牌是否能访问这个私有仓。',
        action: 'gotoConfig' as const
      }
    case 'ratelimit':
      return { title: '调用额度用尽', body: 'GitHub API 每小时额度用完，稍后自动恢复。', action: 'retry' as const }
    case 'conflict':
      return { title: '远端持续冲突', body: '远端文件反复被修改，请稍后重试。', action: 'retry' as const }
    case 'invalid':
      return {
        title: '数据格式异常',
        body: e.message || '远端数据文件格式不正确，请检查或先用备份恢复。',
        action: 'retry' as const
      }
    case 'network':
      return { title: '网络异常', body: '请求 GitHub 失败，检查网络后重试。', action: 'retry' as const }
    default:
      return { title: '同步失败', body: e.message, action: 'retry' as const }
  }
})
</script>

<template>
  <div class="panel" data-testid="sync-status-panel">
    <div class="status-line">
      <span class="dot" :class="store.state.syncState" />
      <span class="status-text" data-testid="sync-status-text">
        <template v-if="syncing">正在同步…</template>
        <template v-else-if="error">上次同步失败</template>
        <template v-else-if="!configured">尚未配置同步</template>
        <template v-else>上次同步：{{ formatRelative(lastSynced) }}</template>
      </span>
    </div>

    <p v-if="configured && !error && message" class="msg" data-testid="sync-message">{{ message }}</p>
    <p v-else-if="configured && !error && lastSynced" class="msg">数据已在远端保存。</p>

    <div v-if="errorCopy" class="error-card" :class="error?.kind" data-testid="sync-error-card">
      <p class="err-title">{{ errorCopy.title }}</p>
      <p class="err-body">{{ errorCopy.body }}</p>
      <div class="err-actions">
        <button
          v-if="errorCopy.action === 'retry'"
          class="btn btn-ghost"
          type="button"
          data-testid="sync-retry"
          @click="emit('retry')"
        >
          重试
        </button>
        <button
          v-else
          class="btn btn-ghost"
          type="button"
          data-testid="sync-goto-config"
          @click="emit('gotoConfig')"
        >
          去重新配置
        </button>
      </div>
    </div>

    <p v-if="!configured" class="hint">
      在下方填入访问令牌与仓库信息后，即可把数据同步到你自己的 GitHub 私有仓。
    </p>
  </div>
</template>

<style scoped>
.panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.status-line {
  display: flex;
  align-items: center;
  gap: 8px;
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--pink-300);
  flex: 0 0 auto;
}

.dot.syncing {
  background: var(--pink-500);
  animation: pulse-soft 1.1s ease-in-out infinite;
}

.dot.success,
.dot.merged {
  background: var(--ok);
}

.dot.error {
  background: var(--err);
}

.dot.dirty {
  background: var(--warn);
}

.status-text {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
}

.msg {
  margin: 0;
  font-size: 12.5px;
  color: var(--text-dim);
  line-height: 1.55;
}

.hint {
  margin: 0;
  font-size: 12px;
  color: var(--text-faint);
  line-height: 1.6;
}

.error-card {
  margin-top: 2px;
  padding: 12px 13px;
  border-radius: var(--radius-sm);
  background: #fdf3f4;
  border: 1px solid #f3d7dd;
}

.err-title {
  margin: 0 0 4px;
  font-size: 13px;
  font-weight: 700;
  color: var(--err);
}

.err-body {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--text-dim);
}

.err-actions {
  margin-top: 10px;
  display: flex;
  gap: 8px;
}

.err-actions .btn {
  min-height: 34px;
  font-size: 13px;
}
</style>
