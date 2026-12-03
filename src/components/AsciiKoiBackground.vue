<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { AsciiKoiEngine } from '@/lib/asciiKoiEngine'

const canvasRef = ref<HTMLCanvasElement | null>(null)
const cursorRef = ref<HTMLDivElement | null>(null)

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
let useFakeCursor = false
let cursorActive = false

function setFakeCursorActive(active: boolean) {
  if (!useFakeCursor) active = false
  if (active === cursorActive) return
  cursorActive = active
  document.documentElement.classList.toggle('koi-fake-cursor', active)
  document.body.style.cursor = active ? 'none' : ''
  const el = cursorRef.value
  if (el) {
    el.style.opacity = active ? '1' : '0'
  }
}

function positionStolenCursor(x: number, y: number) {
  const el = cursorRef.value
  if (!el || !cursorActive) return
  el.style.transform = `translate3d(${x}px, ${y}px, 0) rotate(-14deg) scale(1.08)`
}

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

  const fontSize = Math.max(5.5, Math.min(8, Math.round(((cssWidth / 640) * 8) * 2) / 2))
  ctx.font = `${fontSize}px 'IBM Plex Mono', 'Courier New', monospace`
  const measuredW = ctx.measureText('M').width
  const cellWidth = Math.max(3, measuredW || fontSize * 0.6)
  const cellHeight = Math.max(5, Math.round(fontSize * 1.22))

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

  const stolen = engine.getStolenCursorPos()
  if (stolen) {
    setFakeCursorActive(true)
    positionStolenCursor(stolen.x, stolen.y)
  } else {
    setFakeCursorActive(false)
  }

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

  const nx = e.clientX / cssWidth
  const ny = e.clientY / cssHeight
  engine.setPointer(nx, ny)

  if (!engine.isCarryingCursor()) {
    setFakeCursorActive(false)
  }

  const now = performance.now()
  if (now - lastPointerTime < 180) return
  lastPointerTime = now
  engine.addPointerRipple(nx, ny)
}

function handlePointerDown() {
  if (!engine) return
  if (engine.isCarryingCursor()) {
    engine.releaseCursor()
    setFakeCursorActive(false)
  }
}

function handlePointerLeave() {
  setFakeCursorActive(false)
  if (engine) {
    engine.clearPointer()
  }
}

function handleVisibilityChange() {
  if (document.hidden) {
    isPaused = true
    setFakeCursorActive(false)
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
  useFakeCursor = !reducedMotion && window.matchMedia('(pointer: fine)').matches
  computeLayout()

  if (engine && ctx) {
    engine.step(0.016)
    engine.render(ctx, cssWidth, cssHeight)
  }

  window.addEventListener('resize', handleResize, { passive: true })
  window.addEventListener('pointermove', handlePointerMove, { passive: true })
  window.addEventListener('pointerdown', handlePointerDown, { passive: true })
  document.addEventListener('mouseleave', handlePointerLeave)
  window.addEventListener('blur', handlePointerLeave)
  document.addEventListener('visibilitychange', handleVisibilityChange)

  if (!reducedMotion && !document.hidden) {
    rafId = window.requestAnimationFrame(tick)
  }
})

onUnmounted(() => {
  if (rafId) window.cancelAnimationFrame(rafId)
  if (resizeRafId) window.cancelAnimationFrame(resizeRafId)
  setFakeCursorActive(false)
  window.removeEventListener('resize', handleResize)
  window.removeEventListener('pointermove', handlePointerMove)
  window.removeEventListener('pointerdown', handlePointerDown)
  document.removeEventListener('mouseleave', handlePointerLeave)
  window.removeEventListener('blur', handlePointerLeave)
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  engine = null
  ctx = null
})
</script>

<template>
  <canvas ref="canvasRef" class="ascii-koi-bg" aria-hidden="true" />
  <div ref="cursorRef" class="fake-cursor" aria-hidden="true">
    <svg width="18" height="22" viewBox="0 0 18 22" fill="none">
      <path
        d="M2 2L15.5 11.2L9.2 12.6L12.6 19.2L10.1 20.4L6.7 13.8L2 17.4V2Z"
        fill="#7cffb2"
        stroke="#0b0d0c"
        stroke-width="1.6"
        stroke-linejoin="round"
      />
    </svg>
  </div>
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

.fake-cursor {
  position: fixed;
  top: 0;
  left: 0;
  z-index: 9998;
  pointer-events: none;
  opacity: 0;
  will-change: transform;
  filter: drop-shadow(0 0 4px rgba(124, 255, 178, 0.35));
}

.fake-cursor--stolen svg path {
  fill: #7cffb2;
}
</style>
