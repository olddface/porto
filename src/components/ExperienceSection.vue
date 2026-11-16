<script setup lang="ts">
import ImageLightbox from '@/components/ImageLightbox.vue'
import { usePortfolio } from '@/composables/usePortfolio'
import type { Experience } from '@/types/portfolio'
import { Pagination } from 'swiper/modules'
import { Swiper, SwiperSlide } from 'swiper/vue'
import 'swiper/css'
import 'swiper/css/pagination'

const { content } = usePortfolio()
const swiperModules = [Pagination]

const atStart = ref(true)
const atEnd = ref(false)
const swiper = ref<{
  isBeginning: boolean
  isEnd: boolean
  slidePrev: () => void
  slideNext: () => void
} | null>(null)

function syncEdges(instance: { isBeginning: boolean; isEnd: boolean }) {
  atStart.value = instance.isBeginning
  atEnd.value = instance.isEnd
}

function onSwiper(instance: NonNullable<typeof swiper.value>) {
  swiper.value = instance
  syncEdges(instance)
}

const lightbox = ref<{ images: { url: string }[]; index: number } | null>(null)
const details = ref<Experience | null>(null)
const clipped = ref<boolean[]>([])
const bodyEls: HTMLElement[] = []

function setBody(el: Element | null, index: number) {
  if (el instanceof HTMLElement) bodyEls[index] = el
  else delete bodyEls[index]
}

function measureAll() {
  nextTick(() => {
    const next = bodyEls.map((el) => !!el && el.scrollHeight > el.clientHeight + 1)
    if (next.length === clipped.value.length && next.every((value, i) => value === clipped.value[i])) return
    clipped.value = next
  })
}

function openLightbox(images: { url: string }[], index: number) {
  lightbox.value = { images, index }
}

function closeLightbox() {
  lightbox.value = null
}

function openDetails(job: Experience) {
  details.value = job
}

function closeDetails() {
  details.value = null
}

function onDetailsKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && !lightbox.value) closeDetails()
}

watch(details, (job) => {
  if (job) {
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onDetailsKeydown)
    return
  }
  window.removeEventListener('keydown', onDetailsKeydown)
  if (!lightbox.value) document.body.style.overflow = ''
})

watch(lightbox, (open) => {
  if (open || !details.value) return
  nextTick(() => {
    if (details.value) document.body.style.overflow = 'hidden'
  })
})

onMounted(() => {
  window.addEventListener('resize', measureAll)
})

onUnmounted(() => {
  window.removeEventListener('resize', measureAll)
  window.removeEventListener('keydown', onDetailsKeydown)
  if (details.value) document.body.style.overflow = ''
})
</script>

<template>
  <section id="experience" class="section">
    <div class="container">
      <div class="experience__head">
        <h2 class="section-label">experience</h2>
        <div v-if="(content?.experience.length ?? 0) > 1" class="experience__controls">
          <button
            type="button"
            class="experience__nav-btn"
            aria-label="Previous role"
            :disabled="atStart"
            @click="swiper?.slidePrev()"
          >
            ‹
          </button>
          <button
            type="button"
            class="experience__nav-btn"
            aria-label="Next role"
            :disabled="atEnd"
            @click="swiper?.slideNext()"
          >
            ›
          </button>
        </div>
      </div>
      <ClientOnly>
        <Swiper
          v-if="content?.experience.length"
          :modules="swiperModules"
          :slides-per-view="1"
          :space-between="16"
          :pagination="content.experience.length > 1 ? { clickable: true } : false"
          :breakpoints="{ 900: { slidesPerView: 2 } }"
          class="experience__swiper"
          @swiper="onSwiper"
          @slide-change="syncEdges"
          @resize="syncEdges"
          @breakpoint="syncEdges"
          @after-init="measureAll"
        >
          <SwiperSlide v-for="(job, i) in content.experience" :key="i">
            <article class="experience__card">
              <header class="experience__header">
                <div>
                  <h3 class="experience__role">{{ job.role }}</h3>
                  <p class="experience__company">
                    <span class="prompt-symbol">@</span>{{ job.company }}
                  </p>
                </div>
                <div class="experience__meta">
                  <span class="tag">{{ job.period }}</span>
                  <span class="experience__location">{{ job.location }}</span>
                </div>
              </header>
              <div
                :ref="(el) => setBody(el as Element | null, i)"
                class="experience__body"
                :class="{ 'is-clipped': clipped[i] }"
              >
                <ul class="experience__bullets">
                  <li v-for="(bullet, j) in job.bullets" :key="j" class="experience__bullet">
                    <span class="experience__bullet-marker">&gt;</span>
                    {{ bullet }}
                  </li>
                </ul>
                <div v-if="job.images?.length" class="experience__images">
                  <button
                    v-for="(image, k) in job.images"
                    :key="k"
                    type="button"
                    class="experience__image-btn"
                    :aria-label="`View image ${k + 1}`"
                    @click="openLightbox(job.images!, k)"
                  >
                    <img :src="image.url" alt="" class="experience__image" @load="measureAll" />
                  </button>
                </div>
              </div>
              <button type="button" class="btn experience__details" @click="openDetails(job)">
                $ see details
              </button>
            </article>
          </SwiperSlide>
        </Swiper>
      </ClientOnly>
    </div>

    <Teleport to="body">
      <div
        v-if="details"
        class="experience-dialog"
        role="dialog"
        aria-modal="true"
        :aria-label="details.role"
        @click.self="closeDetails"
      >
        <div class="experience-dialog__panel">
          <button type="button" class="experience-dialog__close" aria-label="Close" @click="closeDetails">
            ×
          </button>
          <header class="experience__header">
            <div>
              <h3 class="experience__role">{{ details.role }}</h3>
              <p class="experience__company">
                <span class="prompt-symbol">@</span>{{ details.company }}
              </p>
            </div>
            <div class="experience__meta">
              <span class="tag">{{ details.period }}</span>
              <span class="experience__location">{{ details.location }}</span>
            </div>
          </header>
          <ul class="experience__bullets">
            <li v-for="(bullet, j) in details.bullets" :key="j" class="experience__bullet">
              <span class="experience__bullet-marker">&gt;</span>
              {{ bullet }}
            </li>
          </ul>
          <div v-if="details.images?.length" class="experience__images">
            <button
              v-for="(image, k) in details.images"
              :key="k"
              type="button"
              class="experience__image-btn"
              :aria-label="`View image ${k + 1}`"
              @click="openLightbox(details.images!, k)"
            >
              <img :src="image.url" alt="" class="experience__image" />
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <ImageLightbox
      v-if="lightbox"
      :images="lightbox.images"
      :index="lightbox.index"
      @close="closeLightbox"
      @update:index="lightbox.index = $event"
    />
  </section>
</template>

<style scoped>
.experience__head {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin-bottom: 1.25rem;
}

.experience__head .section-label {
  flex: 1;
  margin-bottom: 0;
}

.experience__controls {
  display: flex;
  gap: 0.4rem;
  flex-shrink: 0;
}

.experience__nav-btn {
  width: 1.75rem;
  height: 1.75rem;
  border: 1px solid var(--border-bright);
  border-radius: var(--radius);
  background: var(--bg-raised);
  color: var(--text);
  font-size: 1.15rem;
  line-height: 1;
  cursor: pointer;
  transition: color 0.15s, border-color 0.15s;
}

.experience__nav-btn:hover:not(:disabled) {
  color: var(--green);
  border-color: var(--green-dim);
}

.experience__nav-btn:disabled {
  opacity: 0.35;
  cursor: default;
}

.experience__swiper {
  padding-bottom: 2rem;
  --swiper-pagination-color: var(--green);
  --swiper-pagination-bullet-inactive-color: var(--text-dim);
  --swiper-pagination-bullet-inactive-opacity: 0.55;
  --swiper-pagination-bullet-size: 6px;
  --swiper-pagination-bottom: 0;
}

.experience__swiper :deep(.swiper-wrapper) {
  align-items: stretch;
}

.experience__swiper :deep(.swiper-slide) {
  height: auto;
  display: flex;
}

.experience__card {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-height: 22rem;
  overflow: hidden;
  padding: 1.25rem;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--bg-raised);
}

.experience__body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
}

.experience__body.is-clipped {
  -webkit-mask-image: linear-gradient(to bottom, #000 calc(100% - 1.75rem), transparent);
  mask-image: linear-gradient(to bottom, #000 calc(100% - 1.75rem), transparent);
}

.experience__details {
  margin-top: 0.85rem;
  align-self: flex-start;
  flex-shrink: 0;
}

.experience__header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 1rem;
  margin-bottom: 0.75rem;
  flex-wrap: wrap;
}

.experience__role {
  font-size: 1rem;
  font-weight: 600;
  color: var(--text);
  margin-bottom: 0.15rem;
}

.experience__company {
  font-size: 0.8rem;
  color: var(--amber);
}

.experience__meta {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 0.35rem;
}

.experience__location {
  font-size: 0.7rem;
  color: var(--text-dim);
}

.experience__bullets {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.experience__bullet {
  display: flex;
  gap: 0.5rem;
  color: var(--text);
  font-size: 0.8125rem;
  line-height: 1.6;
}

.experience__bullet-marker {
  color: var(--green-dim);
  flex-shrink: 0;
  user-select: none;
}

.experience__images {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  padding-top: 0.75rem;
}

.experience__image-btn {
  padding: 0;
  border: none;
  background: none;
  cursor: zoom-in;
  border-radius: var(--radius);
}

.experience__image-btn:focus-visible {
  outline: 2px solid var(--green);
  outline-offset: 2px;
}

.experience__image {
  display: block;
  width: 4.5rem;
  height: 4.5rem;
  object-fit: cover;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  transition: border-color 0.15s;
}

.experience__image-btn:hover .experience__image {
  border-color: var(--green-dim);
}

.experience-dialog {
  position: fixed;
  inset: 0;
  z-index: 10000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.25rem;
  background: rgba(11, 13, 12, 0.92);
  backdrop-filter: blur(4px);
}

.experience-dialog__panel {
  position: relative;
  width: min(40rem, 100%);
  max-height: min(85vh, 48rem);
  overflow: auto;
  padding: 1.5rem;
  border: 1px solid var(--border-bright);
  border-radius: var(--radius);
  background: var(--bg-raised);
  box-shadow: 0 0 40px rgba(0, 0, 0, 0.5);
}

.experience-dialog__close {
  position: absolute;
  top: 0.75rem;
  right: 0.75rem;
  width: 2rem;
  height: 2rem;
  border: 1px solid var(--border-bright);
  border-radius: var(--radius);
  background: var(--bg);
  color: var(--text);
  font-size: 1.25rem;
  line-height: 1;
  cursor: pointer;
  transition: color 0.15s, border-color 0.15s;
}

.experience-dialog__close:hover {
  color: var(--green);
  border-color: var(--green-dim);
}

.experience-dialog__panel .experience__header {
  padding-right: 2.5rem;
}

@media (max-width: 640px) {
  .experience__meta {
    align-items: flex-start;
    flex-direction: row;
    gap: 0.5rem;
  }
}
</style>
