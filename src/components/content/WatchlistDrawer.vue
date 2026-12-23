<script setup lang="ts">
/**
 * 追番清单 & Bangumi 双向同步抽屉（B4）。
 *
 * 复刻 Predidit/Kazumi 的个人 Access Token 直连方案：
 *   - 令牌只存在浏览器 localStorage，不进仓库、不经第三方后端；
 *   - 支持一键从 Bangumi 拉取全部动画收藏（在看/想看/看过/搁置/抛弃）；
 *   - 在站内点「+1 话」或切状态时自动回推 Bangumi（POST + PATCH）。
 */
import { computed, onUnmounted, ref, watch } from 'vue'
import {
  Bookmark,
  CheckCircle2,
  CloudDownload,
  CloudUpload,
  Download,
  ExternalLink,
  KeyRound,
  LogOut,
  Minus,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from '@lucide/vue'
import {
  WATCH_TYPES,
  useBangumiSync,
  type WatchEntry,
  type WatchType,
} from '@/composables/useBangumiSync'
import { withBase } from '@/composables/useContent'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()

const {
  entries,
  config,
  isConnected,
  syncBusy,
  syncMessage,
  syncError,
  verifyAndBind,
  disconnect,
  setAutoSync,
  pullFromBangumi,
  pushEntry,
  upsertEntry,
  stepEpisode,
  removeEntry,
  exportJson,
} = useBangumiSync()

const activeType = ref<WatchType>(3)
const tokenDraft = ref('')
const apiBaseDraft = ref(config.value.apiBase)
const showAdvanced = ref(false)

const filtered = computed(() => entries.value.filter((x) => x.type === activeType.value))

function countOf(type: WatchType): number {
  return entries.value.filter((x) => x.type === type).length
}

function resolveCover(cover?: string): string {
  if (!cover) return ''
  return /^https?:\/\//i.test(cover) ? cover : withBase(cover)
}

async function handleBind(): Promise<void> {
  const ok = await verifyAndBind(tokenDraft.value, apiBaseDraft.value)
  if (ok) {
    tokenDraft.value = ''
    await pullFromBangumi()
  }
}

function changeType(entry: WatchEntry, nextType: WatchType): void {
  upsertEntry({ ...entry, type: nextType })
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape' && props.open) emit('close')
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      apiBaseDraft.value = config.value.apiBase
      window.addEventListener('keydown', onKeydown)
    } else {
      window.removeEventListener('keydown', onKeydown)
    }
  },
  { immediate: true },
)

onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to="body">
    <Transition name="drawer-fade">
      <div v-if="open" class="wl-mask" role="presentation" @click.self="emit('close')">
        <aside
          class="wl-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="我的追番清单与 Bangumi 同步"
        >
          <header class="wl-head">
            <div class="wl-head-title">
              <Bookmark :size="17" :stroke-width="2" aria-hidden="true" />
              <h2>我的追番 · Bangumi</h2>
            </div>
            <button type="button" class="wl-close" aria-label="关闭追番清单" @click="emit('close')">
              <X :size="18" :stroke-width="2" />
            </button>
          </header>

          <!-- ── Bangumi 账号同步卡片 ── -->
          <section class="bgm-card">
            <template v-if="isConnected && config.user">
              <div class="bgm-user-row">
                <img
                  v-if="config.user.avatar"
                  :src="config.user.avatar"
                  :alt="config.user.nickname"
                  class="bgm-avatar"
                  width="36"
                  height="36"
                />
                <div class="bgm-user-meta">
                  <strong class="bgm-nick">
                    <CheckCircle2 :size="13" :stroke-width="2.2" aria-hidden="true" />
                    {{ config.user.nickname }}
                  </strong>
                  <span class="bgm-handle">@{{ config.user.username }} · {{ config.apiBase }}</span>
                </div>
                <button type="button" class="wl-btn" title="解绑 Bangumi" @click="disconnect">
                  <LogOut :size="13" :stroke-width="2" aria-hidden="true" />
                  解绑
                </button>
              </div>

              <div class="bgm-actions">
                <button
                  type="button"
                  class="wl-btn is-primary"
                  :disabled="syncBusy"
                  @click="pullFromBangumi"
                >
                  <RefreshCw v-if="syncBusy" :size="13" class="spin" aria-hidden="true" />
                  <CloudDownload v-else :size="13" :stroke-width="2" aria-hidden="true" />
                  {{ syncBusy ? '正在同步…' : '从 Bangumi 拉取追番' }}
                </button>

                <label class="bgm-toggle">
                  <input
                    type="checkbox"
                    :checked="config.autoSync"
                    @change="setAutoSync(($event.target as HTMLInputElement).checked)"
                  />
                  <span>进度变更自动回推</span>
                </label>
              </div>
            </template>

            <template v-else>
              <div class="bgm-setup-head">
                <span class="bgm-setup-title">
                  <KeyRound :size="14" :stroke-width="2" aria-hidden="true" />
                  连接 Bangumi 双向同步（Kazumi 同款方案）
                </span>
                <a
                  href="https://next.bgm.tv/demo/access-token"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="bgm-token-link"
                >
                  去获取 Access Token
                  <ExternalLink :size="11" :stroke-width="2" aria-hidden="true" />
                </a>
              </div>
              <p class="bgm-note">
                令牌仅存在本机浏览器
                <code>localStorage</code>
                ，直连 Bangumi 官方 API，绝不上传服务器。
              </p>

              <div class="bgm-form">
                <input
                  v-model="tokenDraft"
                  type="password"
                  class="bgm-input"
                  placeholder="粘贴 Bangumi Personal Access Token…"
                  autocomplete="off"
                  @keydown.enter="handleBind"
                />
                <button
                  type="button"
                  class="wl-btn is-primary"
                  :disabled="syncBusy || !tokenDraft.trim()"
                  @click="handleBind"
                >
                  {{ syncBusy ? '验证中…' : '验证并同步' }}
                </button>
              </div>

              <div class="bgm-adv-wrap">
                <button type="button" class="bgm-adv-toggle" @click="showAdvanced = !showAdvanced">
                  {{ showAdvanced ? '收起高级选项' : '自定义 API 镜像地址（可选）' }}
                </button>
                <input
                  v-if="showAdvanced"
                  v-model="apiBaseDraft"
                  type="url"
                  class="bgm-input is-sm"
                  placeholder="默认 https://api.bgm.tv"
                />
              </div>
            </template>

            <p v-if="syncMessage" class="bgm-msg is-ok">{{ syncMessage }}</p>
            <p v-if="syncError" class="bgm-msg is-err">{{ syncError }}</p>
          </section>

          <!-- ── 五态切换栏 ── -->
          <div class="wl-tabs" role="tablist" aria-label="追番状态筛选">
            <button
              v-for="t in WATCH_TYPES"
              :key="t.type"
              type="button"
              role="tab"
              class="wl-tab"
              :class="{ active: activeType === t.type }"
              :aria-selected="activeType === t.type"
              @click="activeType = t.type"
            >
              {{ t.label }}
              <span class="wl-tab-count">{{ countOf(t.type) }}</span>
            </button>
          </div>

          <!-- ── 追番列表 ── -->
          <div class="wl-list">
            <div v-if="!filtered.length" class="wl-empty">
              <p>这一栏还没有作品。</p>
              <p class="wl-empty-sub">
                在动漫年表点开任意作品页即可加入追番，或在上方绑定 Bangumi 一键拉取你的收藏。
              </p>
            </div>

            <article v-for="entry in filtered" :key="entry.key" class="wl-item">
              <div class="wl-cover">
                <img
                  v-if="entry.cover"
                  :src="resolveCover(entry.cover)"
                  :alt="entry.title"
                  width="54"
                  height="76"
                  loading="lazy"
                />
                <span v-else class="wl-cover-fb">{{ entry.title.slice(0, 2) }}</span>
              </div>

              <div class="wl-item-body">
                <div class="wl-item-top">
                  <RouterLink
                    v-if="entry.id"
                    :to="`/anime/${entry.id}`"
                    class="wl-item-title"
                    @click="emit('close')"
                  >
                    {{ entry.title }}
                  </RouterLink>
                  <a
                    v-else-if="entry.bgmId"
                    :href="`https://bgm.tv/subject/${entry.bgmId}`"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="wl-item-title"
                  >
                    {{ entry.title }}
                    <ExternalLink :size="11" aria-hidden="true" />
                  </a>
                  <span v-else class="wl-item-title">{{ entry.title }}</span>

                  <button
                    type="button"
                    class="wl-icon-btn"
                    title="移出本地清单"
                    @click="removeEntry(entry.key)"
                  >
                    <Trash2 :size="13" aria-hidden="true" />
                  </button>
                </div>

                <div class="wl-item-ctrl">
                  <select
                    class="wl-select"
                    :value="entry.type"
                    aria-label="切换追番状态"
                    @change="
                      changeType(
                        entry,
                        Number(($event.target as HTMLSelectElement).value) as WatchType,
                      )
                    "
                  >
                    <option v-for="t in WATCH_TYPES" :key="t.type" :value="t.type">
                      {{ t.label }}
                    </option>
                  </select>

                  <div class="ep-stepper">
                    <button
                      type="button"
                      class="ep-btn"
                      aria-label="已看话数减一"
                      :disabled="entry.epStatus <= 0"
                      @click="stepEpisode(entry.key, -1)"
                    >
                      <Minus :size="11" />
                    </button>
                    <span class="ep-num">
                      第 {{ entry.epStatus }}{{ entry.totalEps ? ` / ${entry.totalEps}` : '' }} 话
                    </span>
                    <button
                      type="button"
                      class="ep-btn is-plus"
                      aria-label="已看话数加一"
                      @click="stepEpisode(entry.key, 1)"
                    >
                      <Plus :size="11" />
                    </button>
                  </div>

                  <button
                    v-if="isConnected"
                    type="button"
                    class="wl-icon-btn"
                    title="手动推送此条目到 Bangumi"
                    @click="pushEntry(entry)"
                  >
                    <CloudUpload :size="13" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </article>
          </div>

          <footer class="wl-foot">
            <span class="wl-foot-note">本地共 {{ entries.length }} 部记录</span>
            <button
              type="button"
              class="wl-btn"
              :disabled="entries.length === 0"
              @click="exportJson"
            >
              <Download :size="12" :stroke-width="2" aria-hidden="true" />
              导出本地备份 JSON
            </button>
          </footer>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.wl-mask {
  position: fixed;
  inset: 0;
  z-index: 130;
  background: color-mix(in srgb, var(--bg) 52%, transparent);
  backdrop-filter: blur(8px);
  display: flex;
  justify-content: flex-end;
}

.wl-drawer {
  width: min(460px, 100vw);
  height: 100%;
  background: var(--surface);
  border-left: 1px solid var(--line);
  box-shadow: var(--shadow-lift);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.wl-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 18px;
  border-bottom: 1px solid var(--line);
}

.wl-head-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--ink);
}

.wl-head-title h2 {
  margin: 0;
  font-family: var(--font-display);
  font-size: 19px;
}

.wl-close {
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink-soft);
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  cursor: pointer;
}

.wl-close:hover {
  border-color: var(--accent);
  color: var(--accent);
}

/* ── Bangumi 同步区 ── */
.bgm-card {
  margin: 14px 16px 10px;
  padding: 13px 14px;
  border-radius: var(--r-card);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.bgm-user-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.bgm-avatar {
  border-radius: 50%;
  border: 1px solid var(--line);
  object-fit: cover;
  flex-shrink: 0;
}

.bgm-user-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.bgm-nick {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 13.5px;
  color: var(--ink);
}

.bgm-nick svg {
  color: var(--local-ink);
}

.bgm-handle {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.bgm-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.bgm-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--ink-soft);
  cursor: pointer;
}

.bgm-toggle input {
  accent-color: var(--accent);
}

.bgm-setup-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.bgm-setup-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 700;
  color: var(--ink);
}

.bgm-token-link {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 12px;
  color: var(--accent);
  text-decoration: none;
}

.bgm-token-link:hover {
  text-decoration: underline;
}

.bgm-note {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--ink-soft);
}

.bgm-form {
  display: flex;
  gap: 8px;
}

.bgm-input {
  flex: 1;
  min-width: 0;
  padding: 7px 11px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  font-size: 12.5px;
}

.bgm-input.is-sm {
  margin-top: 6px;
  width: 100%;
  font-family: var(--font-mono);
  font-size: 11.5px;
}

.bgm-adv-toggle {
  border: none;
  background: transparent;
  padding: 0;
  font-size: 11.5px;
  color: var(--ink-soft);
  cursor: pointer;
  text-decoration: underline;
}

.bgm-msg {
  margin: 0;
  font-size: 12px;
  line-height: 1.45;
}

.bgm-msg.is-ok {
  color: var(--local-ink);
}

.bgm-msg.is-err {
  color: var(--accent);
}

.wl-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 12px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
}

.wl-btn:hover:not(:disabled) {
  border-color: var(--accent);
  color: var(--accent);
}

.wl-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.wl-btn.is-primary {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--bg);
  font-weight: 600;
}

.wl-btn.is-primary:hover:not(:disabled) {
  filter: brightness(1.06);
  color: var(--bg);
}

/* ── 标签页 ── */
.wl-tabs {
  display: flex;
  gap: 6px;
  padding: 6px 16px 10px;
  border-bottom: 1px solid var(--line);
  overflow-x: auto;
}

.wl-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 11px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--ink-soft);
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
}

.wl-tab.active {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--bg);
  font-weight: 600;
}

.wl-tab-count {
  font-family: var(--font-mono);
  font-size: 11px;
  opacity: 0.85;
}

/* ── 列表 ── */
.wl-list {
  flex: 1;
  overflow-y: auto;
  padding: 12px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.wl-empty {
  padding: 36px 16px;
  text-align: center;
  color: var(--ink-soft);
  font-size: 13.5px;
}

.wl-empty-sub {
  margin-top: 6px;
  font-size: 12px;
  line-height: 1.6;
}

.wl-item {
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr);
  gap: 11px;
  padding: 9px;
  border-radius: calc(var(--r-card) - 2px);
  border: 1px solid var(--line);
  background: var(--bg-soft);
}

.wl-cover {
  width: 52px;
  aspect-ratio: 7 / 10;
  border-radius: 6px;
  overflow: hidden;
  border: 1px solid var(--line);
  background: var(--surface);
  display: grid;
  place-items: center;
}

.wl-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.wl-cover-fb {
  font-size: 13px;
  color: var(--ink-soft);
}

.wl-item-body {
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 8px;
}

.wl-item-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.wl-item-title {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 13.5px;
  font-weight: 700;
  color: var(--ink);
  text-decoration: none;
  line-height: 1.35;
}

.wl-item-title:hover {
  color: var(--accent);
}

.wl-item-ctrl {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.wl-select {
  padding: 3px 8px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  font-size: 11.5px;
}

.ep-stepper {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 4px;
  border-radius: var(--r-pill);
  border: 1px solid var(--line);
  background: var(--surface);
}

.ep-btn {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: none;
  background: var(--bg-soft);
  color: var(--ink);
  display: grid;
  place-items: center;
  cursor: pointer;
}

.ep-btn.is-plus {
  background: color-mix(in srgb, var(--accent) 18%, var(--bg-soft));
  color: var(--accent);
}

.ep-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.ep-num {
  padding: 0 5px;
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--ink);
}

.wl-icon-btn {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-soft);
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;
}

.wl-icon-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.wl-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 11px 16px;
  border-top: 1px solid var(--line);
  background: var(--bg-soft);
}

.wl-foot-note {
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--ink-soft);
}

.spin {
  animation: wl-spin 0.9s linear infinite;
}

@keyframes wl-spin {
  to {
    transform: rotate(360deg);
  }
}

.drawer-fade-enter-active,
.drawer-fade-leave-active {
  transition: opacity 0.2s var(--ease-out);
}

.drawer-fade-enter-active .wl-drawer,
.drawer-fade-leave-active .wl-drawer {
  transition: transform 0.24s var(--ease-out);
}

.drawer-fade-enter-from,
.drawer-fade-leave-to {
  opacity: 0;
}

.drawer-fade-enter-from .wl-drawer,
.drawer-fade-leave-to .wl-drawer {
  transform: translateX(36px);
}
</style>
