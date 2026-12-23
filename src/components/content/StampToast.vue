<script setup lang="ts">
/**
 * 印章解锁轻提示条 —— 盖下新印章时从右上浮现 4.6 秒，点击直开集章护照。
 */
import { Award, X } from '@lucide/vue'
import {
  activeStampToast,
  dismissStampToast,
  openStampBook,
  totalStamps,
  unlockedCount,
} from '@/composables/useStampBook'
</script>

<template>
  <Teleport to="body">
    <Transition name="stamp-pop">
      <aside v-if="activeStampToast" class="stamp-toast" role="status" aria-live="polite">
        <button type="button" class="toast-main" @click="openStampBook">
          <span
            class="toast-seal"
            :style="{ transform: `rotate(${activeStampToast.tilt}deg)` }"
            aria-hidden="true"
          >
            {{ activeStampToast.seal }}
          </span>
          <span class="toast-body">
            <span class="toast-kicker">
              <Award :size="11" :stroke-width="2.2" aria-hidden="true" />
              获得同人志印章 · {{ unlockedCount }} / {{ totalStamps }}
            </span>
            <strong class="toast-title">{{ activeStampToast.name }}</strong>
            <span class="toast-desc">{{ activeStampToast.desc }}</span>
          </span>
        </button>
        <button
          type="button"
          class="toast-close"
          aria-label="关闭印章提示"
          @click="dismissStampToast"
        >
          <X :size="14" :stroke-width="2" />
        </button>
      </aside>
    </Transition>
  </Teleport>
</template>

<style scoped>
.stamp-toast {
  position: fixed;
  top: 84px;
  right: 20px;
  z-index: var(--z-drawer);
  width: min(336px, calc(100vw - 32px));
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 12px 12px 12px 14px;
  border-radius: var(--r-card);
  border: 1px solid color-mix(in srgb, var(--stamp-ink) 45%, var(--line));
  background: var(--surface);
  box-shadow: var(--shadow-lift);
}

.toast-main {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  padding: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  text-align: left;
  cursor: pointer;
  color: inherit;
}

.toast-seal {
  width: 48px;
  height: 48px;
  flex-shrink: 0;
  border-radius: 10px;
  border: 2px solid var(--stamp-ink);
  color: var(--stamp-ink);
  background: color-mix(in srgb, var(--stamp-ink) 9%, var(--surface));
  display: grid;
  place-items: center;
  font-family: var(--font-quote);
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 0.08em;
  box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--stamp-ink) 28%, transparent);
}

.toast-body {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.toast-kicker {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--stamp-ink);
}

.toast-title {
  font-family: var(--font-display);
  font-size: 15px;
  color: var(--ink);
}

.toast-desc {
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--ink-soft);
}

.toast-close {
  border: none;
  background: transparent;
  color: var(--ink-soft);
  padding: 3px;
  cursor: pointer;
  flex-shrink: 0;
}

.toast-close:hover {
  color: var(--accent);
}

.stamp-pop-enter-active,
.stamp-pop-leave-active {
  transition:
    opacity var(--t-base) var(--ease-out),
    transform var(--t-base) var(--ease-spring);
}

.stamp-pop-enter-from,
.stamp-pop-leave-to {
  opacity: 0;
  transform: translateY(-10px) scale(0.95);
}

:global([data-motion='off'] .stamp-pop-enter-active),
:global([data-motion='off'] .stamp-pop-leave-active) {
  transition: none;
}

@media (max-width: 600px) {
  .stamp-toast {
    top: 14px;
    right: 16px;
  }
}
</style>
