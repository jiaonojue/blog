<script setup lang="ts">
/**
 * 文章内嵌卡片水合器（A3）。
 * 扫描正文里的 [data-embed-anime] / [data-embed-bms] 占位节点，
 * 用 Vue <Teleport> 把交互式番剧卡片与 4K 谱面卡片挂载进去。
 */
import { nextTick, onMounted, ref, watch } from 'vue'
import PostEmbedAnime from './PostEmbedAnime.vue'
import PostEmbedBms from './PostEmbedBms.vue'

interface EmbedSlot {
  key: string
  kind: 'anime' | 'bms'
  value: string
  el: HTMLElement
}

const props = defineProps<{
  target: string
  html: string
}>()

const slots = ref<EmbedSlot[]>([])

async function scan(): Promise<void> {
  slots.value = []
  await nextTick()
  const host = document.querySelector(props.target)
  if (!host) return

  const nodes = host.querySelectorAll<HTMLElement>('[data-embed-anime], [data-embed-bms]')
  const found: EmbedSlot[] = []
  nodes.forEach((el, idx) => {
    const animeId = el.dataset.embedAnime
    const bmsFile = el.dataset.embedBms
    if (animeId) {
      el.innerHTML = ''
      found.push({ key: `anime-${idx}-${animeId}`, kind: 'anime', value: animeId, el })
    } else if (bmsFile) {
      el.innerHTML = ''
      found.push({ key: `bms-${idx}-${bmsFile}`, kind: 'bms', value: bmsFile, el })
    }
  })
  slots.value = found
}

onMounted(() => void scan())
watch(
  () => props.html,
  () => void scan(),
)
</script>

<template>
  <Teleport v-for="slot in slots" :key="slot.key" :to="slot.el">
    <PostEmbedAnime v-if="slot.kind === 'anime'" :id="slot.value" />
    <PostEmbedBms v-else :file="slot.value" />
  </Teleport>
</template>
