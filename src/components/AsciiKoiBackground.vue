<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { AsciiKoiEngine } from '@/lib/asciiKoiEngine'

const canvasRef = ref<HTMLCanvasElement | null>(null)

let rafId = 0
let resizeRafId = 0
let engine: AsciiKoiEngine | null = null
let ctx: CanvasRenderingContext2D | null = null
let cssWidth = 0
let cssHeight = 0
let lastTime = 0
let lastPointerTime = 0
let isPaused = false
let reducedMotion = false

function computeLayout() {
  const canvas = canvasRef.value
  if (!canvas) return

  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  cssWidth = window.innerWidth
  cssHeight = window.innerHeight

  canvas.width = Math.max(1, Math.floor(cssWidth * dpr))
  canvas.height = Math.max(1, Math.floor(cssHeight * dpr))

  ctx = canvas.getContext('2d')
  if (!ctx) return

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

  const fontSize = cssWidth < 640 ? 11 : 10
  ctx.font = `${fontSize}px 'IBM Plex Mono', 'Courier New', monospace`
  const measuredW = ctx.measureText('M').width
  const cellWidth = Math.max(5, measuredW || fontSize * 0.6)
  const cellHeight = Math.round(fontSize * 1.24)

  if (!engine) {
    engine = new AsciiKoiEngine(cssWidth, cssHeight, fontSize, cellWidth, cellHeight)
  } else {
    engine.resize(cssWidth, cssHeight, fontSize, cellWidth, cellHeight)
  }
}

function tick(now: number) {
  if (isPaused || reducedMotion || !engine || !ctx) return

  if (lastTime === 0) {
    lastTime = now
  }
  const dt = Math.min((now - lastTime) / 1000, 0.05)
  lastTime = now

  engine.step(dt)
  engine.render(ctx, cssWidth, cssHeight)

  rafId = window.requestAnimationFrame(tick)
}

function handleResize() {
  if (resizeRafId) {
    window.cancelAnimationFrame(resizeRafId)
  }
  resizeRafId = window.requestAnimationFrame(() => {
    resizeRafId = 0
    computeLayout()
    if (engine && ctx) {
      engine.render(ctx, cssWidth, cssHeight)
    }
  })
}

function handlePointerMove(e: PointerEvent) {
  if (reducedMotion || !engine || cssWidth <= 0 || cssHeight <= 0) return
  const now = performance.now()
  if (now - lastPointerTime < 180) return
  lastPointerTime = now
  engine.addPointerRipple(e.clientX / cssWidth, e.clientY / cssHeight)
}

function handleVisibilityChange() {
  if (document.hidden) {
    isPaused = true
    if (rafId) {
      window.cancelAnimationFrame(rafId)
      rafId = 0
    }
  } else {
    isPaused = false
    lastTime = 0
    if (!reducedMotion && !rafId) {
      rafId = window.requestAnimationFrame(tick)
    }
  }
}

onMounted(() => {
  reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  computeLayout()

  if (engine && ctx) {
    engine.step(0.016)
    engine.render(ctx, cssWidth, cssHeight)
  }

  window.addEventListener('resize', handleResize, { passive: true })
  window.addEventListener('pointermove', handlePointerMove, { passive: true })
  document.addEventListener('visibilitychange', handleVisibilityChange)

  if (!reducedMotion && !document.hidden) {
    rafId = window.requestAnimationFrame(tick)
  }
})

onUnmounted(() => {
  if (rafId) window.cancelAnimationFrame(rafId)
  if (resizeRafId) window.cancelAnimationFrame(resizeRafId)
  window.removeEventListener('resize', handleResize)
  window.removeEventListener('pointermove', handlePointerMove)
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  engine = null
  ctx = null
})
</script>

<template>
  <canvas ref="canvasRef" class="ascii-koi-bg" aria-hidden="true" />
</template>

<style scoped>
.ascii-koi-bg {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: 0;
  pointer-events: none;
}
</style>
