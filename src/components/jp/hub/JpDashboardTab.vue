<script setup lang="ts">
/**
 * 工作台页签：学习看板（热力图 / 连续打卡 / JLPT 进度 / 4 枚日语集章）
 * + JSON/Anki/Markdown 导出 + GitHub Gist 云同步 + VOICEVOX / AI 精讲 / 自定义快捷键设置。
 */
import { computed, ref } from 'vue'
import {
  Award,
  CloudDownload,
  CloudUpload,
  Download,
  FileText,
  KeyRound,
  Upload,
} from '@lucide/vue'
import { jpSettings, useJpDb } from '@/composables/jp/useJpDb'
import { openStampBook, STAMPS, unlockedStamps } from '@/composables/useStampBook'

const jpDb = useJpDb()

const statusMsg = ref('')
const statusErr = ref('')
const syncing = ref(false)
const importInputEl = ref<HTMLInputElement | null>(null)

const JP_STAMPS = STAMPS.filter((s) => s.category === '日语')

/** 最近 12 周（84 天）每日学习热力图格子 */
const heatmapDays = computed(() => {
  const byDay = new Map(jpDb.logsList.value.map((l) => [l.day, l]))
  const out: Array<{ day: string; score: number; level: number; tip: string }> = []
  const today = new Date()
  for (let i = 83; i >= 0; i--) {
    const d = new Date(today)
    d.setDate(today.getDate() - i)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const log = byDay.get(key)
    const score = log ? log.reviews * 2 + log.addedWords * 2 + Math.floor(log.linesRead / 3) : 0
    const level = score === 0 ? 0 : score < 5 ? 1 : score < 15 ? 2 : score < 35 ? 3 : 4
    const tip = log
      ? `${key}：复习 ${log.reviews} 次 · 收词 ${log.addedWords} · 阅读 ${log.linesRead} 句`
      : `${key}：休息日`
    out.push({ day: key, score, level, tip })
  }
  return out
})

function setNotice(ok: string, err = ''): void {
  statusMsg.value = ok
  statusErr.value = err
  window.setTimeout(() => {
    statusMsg.value = ''
    statusErr.value = ''
  }, 4000)
}

function downloadFile(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function onExportJson(): void {
  downloadFile(
    jpDb.exportBackupJson(),
    `echo-jp-backup-${new Date().toISOString().slice(0, 10)}.json`,
    'application/json;charset=utf-8',
  )
  setNotice('已导出 JSON 备份文件（已自动剔除私密 Token/Key）')
}

function onExportAnki(): void {
  downloadFile(
    jpDb.exportAnkiTsv(),
    `echo-jp-anki-${new Date().toISOString().slice(0, 10)}.tsv`,
    'text/tab-separated-values;charset=utf-8',
  )
  setNotice('已导出 Anki 兼容卡包（.tsv），可直接在 Anki 中导入')
}

function onExportMd(): void {
  downloadFile(
    jpDb.exportMarkdownNotes(),
    `echo-jp-notes-${new Date().toISOString().slice(0, 10)}.md`,
    'text/markdown;charset=utf-8',
  )
  setNotice('已导出 Markdown 学习笔记清单（生词 + 双作语料本）')
}

async function onImportFile(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement | null
  const file = input?.files?.[0]
  if (!file) return
  try {
    const res = await jpDb.importBackupJson(await file.text())
    setNotice(`导入成功：合并 ${res.vocab} 条生词、${res.corpus} 条双作语料`)
  } catch {
    setNotice('', '导入失败：请选择有效的 JSON 备份文件')
  } finally {
    if (input) input.value = ''
  }
}

async function onPushGist(): Promise<void> {
  syncing.value = true
  try {
    const gid = await jpDb.pushToGist()
    setNotice(`已同步上传至私有 GitHub Gist（ID: ${gid.slice(0, 10)}…）`)
  } catch (err) {
    setNotice('', err instanceof Error ? err.message : 'Gist 上传失败')
  } finally {
    syncing.value = false
  }
}

async function onPullGist(): Promise<void> {
  syncing.value = true
  try {
    const res = await jpDb.pullFromGist()
    setNotice(`已从 Gist 拉取并合并：${res.vocab} 条生词、${res.corpus} 条语料`)
  } catch (err) {
    setNotice('', err instanceof Error ? err.message : 'Gist 拉取失败')
  } finally {
    syncing.value = false
  }
}
</script>

<template>
  <div class="dash-tab">
    <p v-if="statusMsg" class="ok-banner">{{ statusMsg }}</p>
    <p v-if="statusErr" class="err-banner">{{ statusErr }}</p>

    <!-- 1. 核心数据概览 -->
    <div class="kpi-grid">
      <div class="kpi-card">
        <span>连续 / 累计学习</span>
        <strong>{{ jpDb.streakDays.value }} 天 / {{ jpDb.activeStudyDays.value }} 天</strong>
      </div>
      <div class="kpi-card">
        <span>生词卡 / 语料本</span>
        <strong>{{ jpDb.vocabList.value.length }} / {{ jpDb.corpusList.value.length }}</strong>
      </div>
      <div class="kpi-card">
        <span>累计阅读双语句</span>
        <strong>{{ jpDb.totalLinesRead.value }} 句</strong>
      </div>
      <div class="kpi-card">
        <span>累计阅读日文字</span>
        <strong>{{ jpDb.totalCharsRead.value.toLocaleString() }} 字</strong>
      </div>
    </div>

    <!-- 2. 12 周学习热力图 + JLPT 进度 -->
    <section class="panel">
      <header class="p-head">
        <strong>近 12 周佛系学习热力图</strong>
        <small>不设强制打卡红点，每一天顺手看几句都会点亮</small>
      </header>
      <div class="heatmap">
        <span
          v-for="d in heatmapDays"
          :key="d.day"
          class="hm-cell"
          :class="`lv-${d.level}`"
          :title="d.tip"
        />
      </div>

      <div class="jlpt-bars">
        <div v-for="lvl in ['N5', 'N4', 'N3', 'N2', 'N1'] as const" :key="lvl" class="jlpt-row">
          <span class="jr-lbl">{{ lvl }}</span>
          <div class="jr-track">
            <div
              class="jr-fill"
              :style="{ width: `${Math.min(100, (jpDb.jlptCounts.value[lvl] / 80) * 100)}%` }"
            />
          </div>
          <small>{{ jpDb.jlptCounts.value[lvl] }} 词</small>
        </div>
      </div>
    </section>

    <!-- 3. 4 枚日语学习集章进度 -->
    <section class="panel">
      <header class="p-head">
        <strong>日语学习印章（接入全站集章护照）</strong>
        <button type="button" class="mini-btn" @click="openStampBook">
          <Award :size="12" />
          打开全站集章护照
        </button>
      </header>
      <div class="stamp-grid">
        <div
          v-for="st in JP_STAMPS"
          :key="st.id"
          class="st-card"
          :class="{ unlocked: Boolean(unlockedStamps[st.id]) }"
        >
          <span class="st-seal">{{ st.seal }}</span>
          <div>
            <strong>{{ st.name }}</strong>
            <small>{{ unlockedStamps[st.id] ? st.desc : st.hint }}</small>
          </div>
        </div>
      </div>
    </section>

    <!-- 4. 备份、Anki/MD 导出与 Gist 云同步 -->
    <section class="panel">
      <header class="p-head">
        <strong>导出、备份与 GitHub Gist 多设备同步</strong>
      </header>
      <div class="btn-row">
        <button type="button" class="mini-btn" @click="onExportJson">
          <Download :size="12" />
          导出 JSON 备份
        </button>
        <button type="button" class="mini-btn" @click="importInputEl?.click()">
          <Upload :size="12" />
          导入 JSON
        </button>
        <button type="button" class="mini-btn" @click="onExportAnki">
          <FileText :size="12" />
          导出 Anki (.tsv)
        </button>
        <button type="button" class="mini-btn" @click="onExportMd">
          <FileText :size="12" />
          导出 Markdown 笔记
        </button>
        <input
          ref="importInputEl"
          type="file"
          accept="application/json,.json"
          hidden
          @change="onImportFile"
        />
      </div>

      <div class="form-grid">
        <label>
          <span>GitHub Gist Token（仅存本机）</span>
          <input
            v-model="jpSettings.gistToken"
            type="password"
            placeholder="ghp_...（需勾选 gist 权限）"
          />
        </label>
        <label>
          <span>Gist ID（留空首次上传自动创建）</span>
          <input v-model="jpSettings.gistId" type="text" placeholder="自动填充或填已有 Gist ID" />
        </label>
      </div>
      <div class="btn-row">
        <button type="button" class="mini-btn is-accent" :disabled="syncing" @click="onPushGist">
          <CloudUpload :size="12" />
          上传同步至 Gist
        </button>
        <button type="button" class="mini-btn" :disabled="syncing" @click="onPullGist">
          <CloudDownload :size="12" />
          从 Gist 拉取合并
        </button>
      </div>
    </section>

    <!-- 5. VOICEVOX / 可选 AI 长难句精讲 / 快捷键自定义 -->
    <section class="panel">
      <header class="p-head">
        <strong>
          <KeyRound :size="13" />
          可选进阶扩展（VOICEVOX / 自带 AI 精讲 / 快捷键）
        </strong>
      </header>
      <div class="form-grid">
        <label>
          <span>本机 VOICEVOX 端点（可选）</span>
          <input
            v-model="jpSettings.voicevoxUrl"
            type="url"
            placeholder="如 http://127.0.0.1:50021（留空走系统日语语音）"
          />
        </label>
        <label>
          <span>AI API Base（OpenAI 兼容，可选）</span>
          <input
            v-model="jpSettings.aiApiBase"
            type="url"
            placeholder="如 https://api.openai.com/v1"
          />
        </label>
        <label>
          <span>AI 模型名</span>
          <input
            v-model="jpSettings.aiModel"
            type="text"
            placeholder="gpt-4o-mini / deepseek-chat"
          />
        </label>
        <label>
          <span>AI API Key（仅存本机浏览器）</span>
          <input v-model="jpSettings.aiApiKey" type="password" placeholder="sk-..." />
        </label>
      </div>

      <div class="hotkey-row">
        <span>单手快捷键：</span>
        <label>
          掀/遮译文
          <input v-model="jpSettings.hotkeys.toggleZh" type="text" maxlength="1" class="hk-in" />
        </label>
        <label>
          读整句
          <input v-model="jpSettings.hotkeys.speak" type="text" maxlength="1" class="hk-in" />
        </label>
        <label>
          收藏句子
          <input v-model="jpSettings.hotkeys.bookmark" type="text" maxlength="1" class="hk-in" />
        </label>
      </div>
    </section>
  </div>
</template>

<style scoped>
.dash-tab {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.ok-banner {
  padding: 7px 12px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--local-ink) 16%, transparent);
  color: var(--local-ink);
  font-size: 12px;
  font-weight: 600;
}

.err-banner {
  padding: 7px 12px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--stamp-ink) 16%, transparent);
  color: var(--stamp-ink);
  font-size: 12px;
}

.kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.kpi-card {
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--bg-soft);
}

.kpi-card span {
  display: block;
  font-size: 11px;
  color: var(--ink-soft);
}

.kpi-card strong {
  display: block;
  margin-top: 3px;
  font-size: 15px;
  color: var(--jp-accent, var(--accent));
}

.panel {
  padding: 12px 14px;
  border-radius: 14px;
  border: 1px solid var(--line);
  background: var(--bg-soft);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.p-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 13px;
}

.p-head small {
  font-size: 11px;
  color: var(--ink-soft);
}

.heatmap {
  display: grid;
  grid-template-columns: repeat(21, minmax(0, 1fr));
  gap: 4px;
}

.hm-cell {
  aspect-ratio: 1;
  border-radius: 4px;
  background: var(--surface);
  border: 1px solid var(--line);
}

.hm-cell.lv-1 {
  background: color-mix(in srgb, var(--jp-accent, var(--accent)) 25%, var(--surface));
}

.hm-cell.lv-2 {
  background: color-mix(in srgb, var(--jp-accent, var(--accent)) 50%, var(--surface));
}

.hm-cell.lv-3 {
  background: color-mix(in srgb, var(--jp-accent, var(--accent)) 75%, var(--surface));
}

.hm-cell.lv-4 {
  background: var(--jp-accent, var(--accent));
}

.jlpt-bars {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
}

.jlpt-row {
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 11px;
}

.jr-lbl {
  font-family: var(--font-mono);
  font-weight: 700;
}

.jr-track {
  height: 6px;
  border-radius: 99px;
  background: var(--surface);
  overflow: hidden;
}

.jr-fill {
  height: 100%;
  background: var(--jp-accent, var(--accent));
}

.stamp-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.st-card {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 10px;
  border-radius: 11px;
  border: 1px dashed var(--line);
  background: var(--surface);
  opacity: 0.65;
}

.st-card.unlocked {
  border-style: solid;
  border-color: color-mix(in srgb, var(--stamp-ink) 55%, var(--line));
  opacity: 1;
}

.st-seal {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 8px;
  border: 1.5px solid var(--stamp-ink);
  color: var(--stamp-ink);
  font-family: var(--font-display);
  font-size: 12px;
  flex-shrink: 0;
}

.st-card strong {
  display: block;
  font-size: 12.5px;
}

.st-card small {
  font-size: 11px;
  color: var(--ink-soft);
}

.btn-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.mini-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 11px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  font-size: 11.5px;
}

.mini-btn:hover {
  border-color: var(--jp-accent, var(--accent));
  color: var(--jp-accent, var(--accent));
}

.mini-btn.is-accent {
  background: var(--jp-accent, var(--accent));
  border-color: var(--jp-accent, var(--accent));
  color: var(--accent-ink);
  font-weight: 600;
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.form-grid label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 11px;
  color: var(--ink-soft);
}

.form-grid input {
  padding: 6px 10px;
  border-radius: 9px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  font-size: 12px;
}

.hotkey-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  color: var(--ink-soft);
}

.hk-in {
  width: 34px;
  text-align: center;
  margin-left: 4px;
  padding: 3px;
  border-radius: 7px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  font-family: var(--font-mono);
  text-transform: uppercase;
}

@media (max-width: 680px) {
  .kpi-grid,
  .stamp-grid,
  .form-grid {
    grid-template-columns: 1fr;
  }

  .jlpt-bars {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .heatmap {
    grid-template-columns: repeat(14, minmax(0, 1fr));
  }
}
</style>
