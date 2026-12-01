<script setup lang="ts">
import { computed } from 'vue'
import { store } from '../lib/store'
import { tagColor } from '../lib/format'
import EmptyState from '../components/EmptyState.vue'

const books = computed(() => store.visibleBooks.value)

const total = computed(() => books.value.length)

const byStatus = computed(() => {
  const counts = { reading: 0, planned: 0, read: 0 }
  for (const b of books.value) {
    if (b.status === 'reading') counts.reading++
    else if (b.status === 'planned') counts.planned++
    else if (b.status === 'read') counts.read++
  }
  return counts
})

const rated = computed(() => books.value.filter((b) => b.rating !== null))

const averageRating = computed(() => {
  const list = rated.value
  if (!list.length) return null
  const sum = list.reduce((acc, b) => acc + (b.rating ?? 0), 0)
  return Math.round((sum / list.length) * 10) / 10
})

/**
 * 评分分布：每本书只落一个档，用 Math.round 把半星归到就近的整星
 * （4.5 → 5 星，3.5 → 4 星）。
 * 旧写法按「区间包含」判断，4.5 会同时落进 4 星和 5 星两档，
 * 各档数量之和会大于实际评分数，分布失真（P1-1）。
 */
const ratingBuckets = computed(() =>
  [1, 2, 3, 4, 5].map((star) => ({
    star,
    count: books.value.filter(
      (b) => b.rating !== null && Math.round(b.rating) === star
    ).length
  }))
)

const ratingMax = computed(() => Math.max(1, ...ratingBuckets.value.map((b) => b.count)))

const tagBuckets = computed(() => {
  const map = new Map<string, number>()
  for (const b of books.value) {
    for (const t of b.tags) map.set(t, (map.get(t) ?? 0) + 1)
  }
  const colorMap = new Map(store.state.tags.map((t) => [t.name, t.color]))
  return Array.from(map.entries())
    .map(([name, count]) => ({ name, count, color: colorMap.get(name) ?? 'rose' }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
})

const tagMax = computed(() => Math.max(1, ...tagBuckets.value.map((t) => t.count)))

/** 今年读过：口径 = finished_at 落在当前自然年（未填的不计入） */
const thisYear = computed(() => new Date().getFullYear())

const finishedThisYear = computed(() =>
  books.value.filter((b) => {
    if (!b.finished_at) return false
    const d = new Date(b.finished_at)
    return !Number.isNaN(d.getTime()) && d.getFullYear() === thisYear.value
  }).length
)

const untagged = computed(() => books.value.filter((b) => b.tags.length === 0).length)
</script>

<template>
  <div class="stats">
    <template v-if="total > 0">
      <section class="hero card">
        <div class="hero-main">
          <p class="hero-num" data-testid="stat-total">{{ total }}</p>
          <p class="hero-label">本藏书</p>
        </div>
        <div class="hero-split">
          <div class="mini">
            <span class="mini-num" data-testid="stat-reading">{{ byStatus.reading }}</span>
            <span class="mini-label">在读</span>
          </div>
          <div class="mini">
            <span class="mini-num" data-testid="stat-planned">{{ byStatus.planned }}</span>
            <span class="mini-label">计划读</span>
          </div>
          <div class="mini">
            <span class="mini-num" data-testid="stat-read">{{ byStatus.read }}</span>
            <span class="mini-label">读过</span>
          </div>
        </div>
      </section>

      <section class="block card">
        <h2 class="section-title">今年读过</h2>
        <div class="year-row">
          <p class="year-num" data-testid="stat-this-year">{{ finishedThisYear }}</p>
          <p class="year-label">本于 {{ thisYear }} 年读完</p>
        </div>
        <p class="caliber">
          口径：按「读完日期」落在 {{ thisYear }} 年统计，未填读完日期的不计入。
        </p>
      </section>

      <section class="block card">
        <h2 class="section-title">
          评分分布
          <span v-if="averageRating !== null" class="avg" data-testid="stat-average">
            平均 {{ averageRating }}
          </span>
        </h2>
        <p v-if="rated.length === 0" class="empty-line">还没有评过分的书。</p>
        <div v-else class="bars">
          <div v-for="b in ratingBuckets" :key="b.star" class="bar-row" :data-testid="`bar-rating-${b.star}`">
            <span class="bar-label">{{ b.star }} 星</span>
            <div class="bar-track">
              <div
                class="bar-fill"
                :style="{ width: `${(b.count / ratingMax) * 100}%` }"
                :class="{ zero: b.count === 0 }"
              />
            </div>
            <span class="bar-count">{{ b.count }}</span>
          </div>
        </div>
      </section>

      <section class="block card">
        <h2 class="section-title">标签分布</h2>
        <p v-if="tagBuckets.length === 0" class="empty-line">
          还没有给书打标签{{ untagged > 0 ? `，${untagged} 本未打标签` : '' }}。
        </p>
        <div v-else class="bars">
          <div v-for="t in tagBuckets" :key="t.name" class="bar-row" :data-testid="`bar-tag-${t.name}`">
            <span class="bar-label tag-name">{{ t.name }}</span>
            <div class="bar-track">
              <div
                class="bar-fill tag"
                :style="{ width: `${(t.count / tagMax) * 100}%`, background: tagColor(t.color).dot }"
              />
            </div>
            <span class="bar-count">{{ t.count }}</span>
          </div>
        </div>
      </section>
    </template>

    <EmptyState
      v-else
      icon="stats"
      title="还没有数据"
      hint="添加几本书之后，这里会显示藏书总数、评分分布和标签分布。"
      data-testid="empty-stats"
    />
  </div>
</template>

<style scoped>
.stats {
  padding: 6px 14px calc(var(--tabbar-h) + var(--safe-bottom) + 20px);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.hero {
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 18px 18px 16px;
  background: linear-gradient(140deg, #fff 0%, var(--pink-100) 100%);
  animation: fade-up 0.34s var(--ease) both;
}

.hero-main {
  flex: 0 0 auto;
  text-align: center;
  padding-right: 16px;
  border-right: 1px solid var(--line-strong);
}

.hero-num {
  margin: 0;
  font-size: 38px;
  font-weight: 800;
  line-height: 1.05;
  color: var(--pink-700);
  font-variant-numeric: tabular-nums;
}

.hero-label {
  margin: 2px 0 0;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-dim);
}

.hero-split {
  flex: 1;
  display: flex;
  justify-content: space-around;
  gap: 6px;
}

.mini {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
}

.mini-num {
  font-size: 19px;
  font-weight: 700;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.mini-label {
  font-size: 11px;
  color: var(--text-dim);
}

.block {
  padding: 15px 16px 16px;
  animation: fade-up 0.34s var(--ease) both;
}

.year-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.year-num {
  margin: 0;
  font-size: 30px;
  font-weight: 800;
  line-height: 1.1;
  color: var(--pink-700);
  font-variant-numeric: tabular-nums;
}

.year-label {
  margin: 0;
  font-size: 13px;
  color: var(--text-dim);
}

.caliber {
  margin: 8px 0 0;
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--text-faint);
}

.avg {
  margin-left: auto;
  font-size: 11.5px;
  font-weight: 700;
  color: var(--pink-700);
  background: var(--pink-150);
  padding: 2px 8px;
  border-radius: 999px;
  letter-spacing: 0;
}

.bars {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.bar-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.bar-label {
  flex: 0 0 54px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-dim);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tag-name {
  flex-basis: 68px;
}

.bar-track {
  flex: 1;
  height: 9px;
  border-radius: 999px;
  background: var(--pink-100);
  overflow: hidden;
}

.bar-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--pink-300), var(--pink-500));
  transition: width 0.4s var(--ease);
  min-width: 0;
}

.bar-fill.zero {
  min-width: 0;
}

.bar-count {
  flex: 0 0 22px;
  text-align: right;
  font-size: 12px;
  font-weight: 700;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.empty-line {
  margin: 0;
  font-size: 12.5px;
  color: var(--text-faint);
}
</style>
