<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { store } from '../lib/store'
import { tagColor, formatDateTime } from '../lib/format'
import SyncStatusPanel from '../components/SyncStatusPanel.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'

const owner = ref('')
const repo = ref('')
const branch = ref('main')
const path = ref('books.json')
const pat = ref('')
const patVisible = ref(false)
const savedFlash = ref('')
const newTag = ref('')
const tagError = ref('')
const editingTag = ref<string | null>(null)
const editingValue = ref('')

const confirmOpen = ref(false)
const confirmTitle = ref('')
const confirmMessage = ref('')
const confirmDanger = ref(false)
let confirmAction: () => void = () => {}

const syncing = computed(() => store.state.syncState === 'syncing')
const configured = computed(() => store.configured.value)
const hasPat = computed(() => Boolean(store.state.pat))
const tags = computed(() => store.state.tags)

/** PAT 掩码：只显示后 4 位 */
const patMasked = computed(() => {
  const p = store.state.pat
  if (!p) return ''
  return `${'•'.repeat(Math.max(0, Math.min(24, p.length - 4)))}${p.slice(-4)}`
})

const issueCount = computed(() => store.visibleBooks.value.length)

const lastSyncText = computed(() => formatDateTime(store.state.settings.sync.last_synced_at))

function hydrateForm() {
  owner.value = store.state.settings.sync.repo_owner
  repo.value = store.state.settings.sync.repo_name
  branch.value = store.state.settings.sync.branch || 'main'
  path.value = store.state.settings.sync.file_path || 'books.json'
  pat.value = ''
}

hydrateForm()

watch(
  () => store.state.hydrated,
  (ready) => {
    if (ready) hydrateForm()
  }
)

function saveConfig() {
  store.saveConfig({
    pat: pat.value.trim() || store.state.pat,
    owner: owner.value,
    repo: repo.value,
    branch: branch.value,
    path: path.value
  })
  pat.value = ''
  savedFlash.value = '已保存配置'
  window.setTimeout(() => {
    savedFlash.value = ''
  }, 2000)
}

function clearToken() {
  store.clearToken()
  pat.value = ''
}

function doSync() {
  store.syncNow()
}

function addNewTag() {
  const res = store.addTag(newTag.value)
  if (!res.ok) {
    tagError.value = res.message ?? '添加失败'
    return
  }
  newTag.value = ''
  tagError.value = ''
}

function requestDeleteTag(name: string) {
  const usage = store.tagUsage(name)
  confirmTitle.value = `删除标签「${name}」？`
  confirmMessage.value =
    usage > 0
      ? `有 ${usage} 本书正在使用这个标签。确认后会把该标签从这些书上移除（不会删除书本身）。`
      : '这个标签还没有被任何书使用，删除后会从预设标签里移除。'
  confirmDanger.value = true
  confirmAction = () => {
    store.removeTag(name)
    store.showToast(`已删除标签「${name}」`, 'ok')
  }
  confirmOpen.value = true
}

function startRename(name: string) {
  editingTag.value = name
  editingValue.value = name
}

function commitRename() {
  if (!editingTag.value) return
  const res = store.renameTag(editingTag.value, editingValue.value)
  if (!res.ok) {
    store.showToast(res.message ?? '重命名失败', 'err')
    return
  }
  editingTag.value = null
  editingValue.value = ''
  store.showToast('标签已重命名', 'ok')
}

async function exportData() {
  const res = await store.exportJson()
  store.showToast(res.message, res.ok ? 'ok' : 'err')
}

/* ---------- 导入备份 ---------- */

const fileInput = ref<HTMLInputElement | null>(null)

function pickFile(): void {
  fileInput.value?.click()
}

/**
 * 选中备份文件 → 解析 → 二次确认 → 覆盖当前书单。
 * 覆盖是破坏性操作，所以必须先确认，避免误选文件把现有书单冲掉。
 */
async function onFilePicked(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  let parsed: unknown
  try {
    parsed = JSON.parse(await file.text())
  } catch {
    store.showToast('文件解析失败，请选择本应用导出的 JSON 备份', 'err')
    return
  }
  confirmTitle.value = '导入这份备份？'
  confirmMessage.value = '导入会用备份文件里的书单覆盖当前书单，当前未同步的改动将丢失。建议先导出一次当前数据。'
  confirmDanger.value = true
  confirmAction = () => {
    const res = store.importJson(parsed)
    store.showToast(res.message, res.ok ? 'ok' : 'err')
  }
  confirmOpen.value = true
}

function runConfirm() {
  confirmOpen.value = false
  confirmAction()
}
</script>

<template>
  <div class="settings">
    <!-- 同步 -->
    <section class="card block" data-testid="settings-sync">
      <h2 class="section-title">同步</h2>
      <SyncStatusPanel @retry="doSync" @goto-config="hydrateForm" />
      <button
        class="btn btn-primary sync-btn"
        type="button"
        :disabled="syncing"
        data-testid="settings-sync-btn"
        @click="doSync"
      >
        <span v-if="syncing" class="spinner-sm" aria-hidden="true" />
        {{ syncing ? '正在同步…' : '立即同步' }}
      </button>
      <p class="foot">
        同步 = 拉取远端最新 → 与本地合并 → 把本地变更写回。数据以远端为准，本地只是缓存。
      </p>
    </section>

    <!-- GitHub 配置 -->
    <section class="card block" data-testid="settings-config">
      <h2 class="section-title">GitHub 私有仓配置</h2>

      <label class="form-row">
        <span class="label">访问令牌（PAT）</span>
        <input
          v-model="pat"
          class="field"
          :type="patVisible ? 'text' : 'password'"
          placeholder="github_pat_…"
          data-testid="input-pat"
          autocomplete="off"
          autocapitalize="off"
          autocorrect="off"
          spellcheck="false"
        />
        <div class="row-actions">
          <button class="btn btn-plain" type="button" @click="patVisible = !patVisible">
            {{ patVisible ? '隐藏' : '显示' }}
          </button>
          <button v-if="hasPat" class="btn btn-plain" type="button" data-testid="clear-token" @click="clearToken">
            清除令牌
          </button>
        </div>
        <p v-if="hasPat" class="masked" data-testid="pat-masked">已保存：{{ patMasked }}</p>
        <p class="foot">
          令牌只存在这台设备的浏览器里，不会写进数据文件。留空表示不修改已保存的令牌。
        </p>
      </label>

      <div class="two-col">
        <label class="col">
          <span class="label">仓库所有者</span>
          <input
            v-model="owner"
            class="field"
            type="text"
            placeholder="GitHub 用户名"
            data-testid="input-owner"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
          />
        </label>
        <label class="col">
          <span class="label">数据仓库名</span>
          <input
            v-model="repo"
            class="field"
            type="text"
            placeholder="例如 book-data"
            data-testid="input-repo"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
          />
        </label>
      </div>

      <div class="two-col">
        <label class="col">
          <span class="label">分支</span>
          <input v-model="branch" class="field" type="text" placeholder="main" data-testid="input-branch" />
        </label>
        <label class="col">
          <span class="label">数据文件路径</span>
          <input v-model="path" class="field" type="text" placeholder="books.json" data-testid="input-path" />
        </label>
      </div>

      <button class="btn btn-primary" type="button" data-testid="save-config" @click="saveConfig">
        保存配置
      </button>
      <p v-if="savedFlash" class="saved" data-testid="config-saved">{{ savedFlash }}</p>
      <p class="foot">
        上次同步：{{ lastSyncText }}<template v-if="!configured">（尚未配置）</template>
      </p>
    </section>

    <!-- 标签管理 -->
    <section class="card block" data-testid="settings-tags">
      <h2 class="section-title">
        预设标签
        <span class="count-badge">{{ tags.length }}</span>
      </h2>

      <div v-if="tags.length" class="tag-list">
        <div v-for="t in tags" :key="t.name" class="tag-row" :data-testid="`tag-row-${t.name}`">
          <template v-if="editingTag === t.name">
            <input
              v-model="editingValue"
              class="field tag-edit"
              type="text"
              maxlength="20"
              @keydown.enter.prevent="commitRename"
            />
            <button class="btn btn-plain" type="button" @click="commitRename">保存</button>
            <button class="btn btn-plain" type="button" @click="editingTag = null">取消</button>
          </template>
          <template v-else>
            <span class="tag-pill" :style="{ background: tagColor(t.color).bg, color: tagColor(t.color).fg }">
              <span class="tag-dot" :style="{ background: tagColor(t.color).dot }" />
              {{ t.name }}
            </span>
            <span class="usage">{{ store.tagUsage(t.name) }} 本在用</span>
            <button class="btn btn-plain" type="button" @click="startRename(t.name)">改名</button>
            <button
              class="btn btn-plain del"
              type="button"
              :data-testid="`delete-tag-${t.name}`"
              @click="requestDeleteTag(t.name)"
            >
              删除
            </button>
          </template>
        </div>
      </div>
      <p v-else class="foot">还没有预设标签。添加后，录书时就能直接勾选。</p>

      <div class="new-tag">
        <input
          v-model="newTag"
          class="field"
          type="text"
          maxlength="20"
          placeholder="新标签名（≤20 字）"
          data-testid="input-new-tag"
          autocomplete="off"
          @keydown.enter.prevent="addNewTag"
        />
        <button class="btn btn-ghost" type="button" data-testid="add-tag" @click="addNewTag">
          添加
        </button>
      </div>
      <p v-if="tagError" class="error-text">{{ tagError }}</p>
    </section>

    <!-- 数据导出 -->
    <section class="card block" data-testid="settings-export">
      <h2 class="section-title">备份</h2>
      <p class="foot">
        导出一份 JSON 备份到「文件」App。即使 GitHub 配置失效或令牌丢失，也能靠这份备份恢复。
      </p>
      <button class="btn btn-ghost" type="button" data-testid="export-json" @click="exportData">
        导出 JSON 备份（{{ issueCount }} 本）
      </button>
      <button class="btn btn-ghost" type="button" data-testid="import-json" @click="pickFile">
        导入 JSON 备份
      </button>
      <input
        ref="fileInput"
        class="hidden-file"
        type="file"
        accept="application/json,.json"
        data-testid="import-file"
        @change="onFilePicked"
      />
    </section>

    <!-- 关于 -->
    <section class="card block about" data-testid="settings-about">
      <h2 class="section-title">关于</h2>
      <p class="foot">
        「书海沉浮」是纯前端应用：没有后端、没有数据库、没有第三方脚本，全部数据都在你自己的
        GitHub 私有仓里。费用为 0。
      </p>
      <p class="foot dim">
        版本 v1.0.0 · 数据存在浏览器缓存与远端 books.json，以远端为准。
      </p>
    </section>

    <ConfirmDialog
      :open="confirmOpen"
      :title="confirmTitle"
      :message="confirmMessage"
      :danger="confirmDanger"
      confirm-label="确认删除"
      @confirm="runConfirm"
      @cancel="confirmOpen = false"
    />
  </div>
</template>

<style scoped>
.settings {
  padding: 6px 14px calc(var(--tabbar-h) + var(--safe-bottom) + 20px);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.block {
  padding: 15px 16px 16px;
  animation: fade-up 0.34s var(--ease) both;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.form-row {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.label {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--text-dim);
}

.row-actions {
  display: flex;
  gap: 4px;
}

.masked {
  margin: 0;
  font-size: 12px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  color: var(--text-dim);
  letter-spacing: 0.05em;
}

.saved {
  margin: 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ok);
}

.foot {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-dim);
}

.foot.dim {
  color: var(--text-faint);
}

.two-col {
  display: flex;
  gap: 10px;
}

.two-col .col {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
}

.sync-btn {
  margin-top: 2px;
  width: 100%;
}

.spinner-sm {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.4);
  border-top-color: #fff;
  animation: spin 0.8s linear infinite;
}

.tag-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.tag-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
}

.tag-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 12.5px;
  font-weight: 600;
  max-width: 46vw;
  overflow: hidden;
}

.tag-pill .tag-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  flex: 0 0 auto;
}

.usage {
  font-size: 11.5px;
  color: var(--text-faint);
  margin-right: auto;
  white-space: nowrap;
}

.tag-row .del {
  color: var(--err);
}

.tag-edit {
  flex: 1;
  min-height: 34px;
  padding: 6px 10px;
  font-size: 14px;
}

.new-tag {
  display: flex;
  gap: 8px;
}

.new-tag .field {
  flex: 1;
}

.error-text {
  margin: 0;
  font-size: 12.5px;
  color: var(--err);
  font-weight: 600;
}

.about .foot {
  margin-bottom: 2px;
}

.hidden-file {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
  opacity: 0;
}
</style>
