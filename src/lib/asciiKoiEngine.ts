export type KoiVariety = 'kohaku' | 'sanke' | 'tancho' | 'yamabuki'

interface KoiSpot {
  sCenter: number
  latCenter: number
  sRad: number
  latRad: number
  colorType: 'orange' | 'black'
}

interface KoiEntity {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  roll: number
  angularVel: number
  speed: number
  baseSpeed: number
  phase: number
  swimFreq: number
  length: number
  widthScale: number
  targetX: number
  targetY: number
  targetZ: number
  turnTimer: number
  rippleCooldown: number
  variety: KoiVariety
  spots: KoiSpot[]
}

interface WaterRipple {
  x: number
  y: number
  age: number
  maxAge: number
  speed: number
  strength: number
}

interface WaterMote {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  phase: number
  isBubble: boolean
}

const Z_BOTTOM = 300
const CAM_Z = 340
const MAX_RIPPLES = 210

const DENSITY_RAMP =  ' .·∙:-/=+*x#%▒▇█'
const FIN_CHARS = ',-~:\\\///'

const LIGHT_LEN = Math.hypot(0.35, 0.45, 0.85)
const LIGHT_X = 0.35 / LIGHT_LEN
const LIGHT_Y = 0.45 / LIGHT_LEN
const LIGHT_Z = 0.85 / LIGHT_LEN


function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v
}

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2
  while (a < -Math.PI) a += Math.PI * 2
  return a
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min)
}

/**
 * Analytical half-width profile of a top-down koi along spine s in [0, 1].
 * Rounded snout, widest shoulders around s=0.28, tapered peduncle at s=0.80,
 * flaring into a caudal tail fin across s in [0.80, 1.0].
 */
function bodyWidth(s: number): number {
  if (s < 0.25) {
    const t = s / 0.25
    return 0.135 * Math.pow(Math.sin(t * Math.PI * 0.5), 0.72)
  }
  if (s < 0.80) {
    const t = (s - 0.25) / 0.55
    return 0.135 * (0.20 + 0.80 * Math.pow(Math.cos(t * Math.PI * 0.5), 1.18))
  }
  const t = (s - 0.80) / 0.20
  return 0.135 * (0.20 + 0.62 * Math.sin(t * Math.PI * 0.62))
}

/**
 * Analytical dorsal dome height along spine s in [0, 1].
 * Flattens to 0 across the caudal tail fin.
 */
function bodyHeight(s: number): number {
  if (s >= 0.80) return 0.004
  if (s < 0.26) {
    const t = s / 0.26
    return 0.105 * Math.pow(Math.sin(t * Math.PI * 0.5), 0.78)
  }
  const t = (s - 0.26) / 0.54
  return 0.105 * Math.pow(Math.cos(t * Math.PI * 0.5), 1.15)
}

function createSpots(variety: KoiVariety): KoiSpot[] {
  const spots: KoiSpot[] = []
  if (variety === 'tancho') {
    spots.push({
      sCenter: 0.11,
      latCenter: 0,
      sRad: 0.065,
      latRad: 0.55,
      colorType: 'orange',
    })
    spots.push({
      sCenter: 0.44,
      latCenter: randRange(-0.35, 0.35),
      sRad: 0.05,
      latRad: 0.3,
      colorType: 'black',
    })
    return spots
  }

  if (variety === 'yamabuki') {
    return spots
  }

  const orangeCount = variety === 'kohaku' ? 4 : 3
  for (let i = 0; i < orangeCount; i++) {
    spots.push({
      sCenter: randRange(0.08 + i * 0.16, 0.22 + i * 0.16),
      latCenter: randRange(-0.55, 0.55),
      sRad: randRange(0.075, 0.135),
      latRad: randRange(0.45, 0.85),
      colorType: 'orange',
    })
  }

  if (variety === 'sanke') {
    for (let i = 0; i < 3; i++) {
      spots.push({
        sCenter: randRange(0.18 + i * 0.18, 0.32 + i * 0.18),
        latCenter: randRange(-0.65, 0.65),
        sRad: randRange(0.035, 0.065),
        latRad: randRange(0.28, 0.5),
        colorType: 'black',
      })
    }
  }

  return spots
}

export class AsciiKoiEngine {
  cols = 1
  rows = 1
  cellWidth = 21
  cellHeight = 17
  charAspect = 2
  worldW = 800
  worldH = 600
  fontSize = 12

  private zBuf = new Float32Array(1)
  private charBuf = new Uint16Array(1)
  private rBuf = new Uint8Array(1)
  private gBuf = new Uint8Array(1)
  private bBuf = new Uint8Array(1)
  private aBuf = new Uint8Array(1)
  private kindBuf = new Uint8Array(1) // 0=empty, 1=caustic, 2=shadow, 3=fish, 4=ripple

  private koi: KoiEntity[] = []
  private ripples: WaterRipple[] = []
  private motes: WaterMote[] = []
  private time = 0
  private initialized = false

  private pointerX = 0
  private pointerY = 0
  private hasPointer = false
  private cursorEvent: {
    mode: 'idle' | 'stalking' | 'carrying'
    timer: number
    fishIndex: number
    grabX: number
    grabY: number
  } = {
    mode: 'idle',
    timer: randRange(1, 5),
    fishIndex: -1,
    grabX: 0,
    grabY: 0,
  }

  constructor(cssWidth: number, cssHeight: number, fontSize: number, cellWidth: number, cellHeight: number) {
    this.resize(cssWidth, cssHeight, fontSize, cellWidth, cellHeight)
  }

  resize(cssWidth: number, cssHeight: number, fontSize: number, cellWidth: number, cellHeight: number): void {
    this.fontSize = fontSize
    this.cellWidth = Math.max(2.5, cellWidth)
    this.cellHeight = Math.max(4, cellHeight)
    this.charAspect = this.cellHeight / this.cellWidth

    this.cols = Math.max(16, Math.floor(cssWidth / this.cellWidth))
    this.rows = Math.max(12, Math.floor(cssHeight / this.cellHeight))
    this.worldW = this.cols * this.cellWidth
    this.worldH = this.rows * this.cellHeight

    const total = this.cols * this.rows
    if (this.zBuf.length !== total) {
      this.zBuf = new Float32Array(total)
      this.charBuf = new Uint16Array(total)
      this.rBuf = new Uint8Array(total)
      this.gBuf = new Uint8Array(total)
      this.bBuf = new Uint8Array(total)
      this.aBuf = new Uint8Array(total)
      this.kindBuf = new Uint8Array(total)
    }

    const desiredCount = cssWidth < 640 ? 4 : 6
    if (!this.initialized) {
      this.spawnSchool(desiredCount)
      this.spawnMotes(cssWidth < 640 ? 28 : 48)
      this.initialized = true
    } else if (this.koi.length !== desiredCount) {
      if (this.koi.length > desiredCount) {
        this.koi.length = desiredCount
      } else {
        const varieties: KoiVariety[] = ['kohaku', 'sanke', 'tancho', 'yamabuki']
        while (this.koi.length < desiredCount) {
          const variety = varieties[this.koi.length % varieties.length] ?? 'kohaku'
          this.koi.push(this.createKoi(this.koi.length, variety))
        }
      }
    }
  }

  private createKoi(index: number, variety: KoiVariety): KoiEntity {
    const isSurface = index % 2 === 0
    const z = isSurface ? randRange(8, 28) : randRange(65, 132)
    const scaleFactor = clamp(Math.min(this.worldW, this.worldH) / 680, 0.55, 1.25)
    const length = randRange(130, 182) * scaleFactor
    const yaw = randRange(-Math.PI, Math.PI)
    const baseSpeed = randRange(24, 42)
    return {
      x: randRange(this.worldW * 0.12, this.worldW * 0.88),
      y: randRange(this.worldH * 0.12, this.worldH * 0.88),
      z,
      yaw,
      pitch: 0,
      roll: 0,
      angularVel: 0,
      speed: baseSpeed,
      baseSpeed,
      phase: randRange(0, Math.PI * 2),
      swimFreq: randRange(0.11, 0.15),
      length,
      widthScale: randRange(0.92, 1.12),
      targetX: randRange(this.worldW * 0.1, this.worldW * 0.9),
      targetY: randRange(this.worldH * 0.1, this.worldH * 0.9),
      targetZ: z,
      turnTimer: randRange(2.5, 6.5),
      rippleCooldown: randRange(0.15, 0.6),
      variety,
      spots: createSpots(variety),
    }
  }

  private spawnSchool(count: number): void {
    const varieties: KoiVariety[] = ['kohaku', 'sanke', 'tancho', 'kohaku', 'yamabuki', 'sanke']
    this.koi = []
    for (let i = 0; i < count; i++) {
      const variety = varieties[i % varieties.length] ?? 'kohaku'
      this.koi.push(this.createKoi(i, variety))
    }
  }

  private spawnMotes(count: number): void {
    this.motes = []
    for (let i = 0; i < count; i++) {
      this.motes.push({
        x: randRange(0, this.worldW),
        y: randRange(0, this.worldH),
        z: randRange(12, Z_BOTTOM * 0.72),
        vx: randRange(-4, 4),
        vy: randRange(-3, 3),
        phase: randRange(0, Math.PI * 2),
        isBubble: Math.random() < 0.28,
      })
    }
  }

  addPointerRipple(normX: number, normY: number): void {
    const x = clamp(normX, 0, 1) * this.worldW
    const y = clamp(normY, 0, 1) * this.worldH
    this.emitRipple(x, y, 52, 0.78, 2.2)
  }

  setPointer(normX: number, normY: number): void {
    const x = clamp(normX, 0, 1) * this.worldW
    const y = clamp(normY, 0, 1) * this.worldH
    this.pointerX = x
    this.pointerY = y
    this.hasPointer = true

    // If user shakes/moves cursor far away while a fish is carrying it, release it
    if (this.cursorEvent.mode === 'carrying') {
      const dist = Math.hypot(x - this.cursorEvent.grabX, y - this.cursorEvent.grabY)
      if (dist > 140) {
        this.releaseCursor()
      }
    }
  }

  clearPointer(): void {
    this.hasPointer = false
    if (this.cursorEvent.mode === 'stalking') {
      this.cursorEvent.mode = 'idle'
      this.cursorEvent.fishIndex = -1
      this.cursorEvent.timer = randRange(7, 30)
    } else if (this.cursorEvent.mode === 'carrying') {
      this.releaseCursor()
    }
  }

  releaseCursor(): void {
    if (this.cursorEvent.mode === 'carrying') {
      const f = this.koi[this.cursorEvent.fishIndex]
      if (f) {
        const mouthX = f.x + Math.cos(f.yaw) * (f.length * 0.35)
        const mouthY = f.y + Math.sin(f.yaw) * (f.length * 0.35)
        this.emitRipple(mouthX, mouthY, 58, 0.9, 2.0)
      }
    }
    this.cursorEvent.mode = 'idle'
    this.cursorEvent.fishIndex = -1
    this.cursorEvent.timer = randRange(7, 30)
  }

  isCarryingCursor(): boolean {
    return this.cursorEvent.mode === 'carrying'
  }

  getStolenCursorPos(): { x: number; y: number } | null {
    if (this.cursorEvent.mode !== 'carrying') return null
    const thief = this.koi[this.cursorEvent.fishIndex]
    if (!thief) return null
    const headSway = -thief.length * 0.022 * Math.sin(thief.phase)
    const cosY = Math.cos(thief.yaw)
    const sinY = Math.sin(thief.yaw)
    const localX = thief.length * 0.37
    const localY = headSway
    const mouthX = thief.x + localX * cosY - localY * sinY
    const mouthY = thief.y + localX * sinY + localY * cosY
    const wz = Math.max(1, thief.z - 4)
    const denom = CAM_Z + wz
    if (denom <= 1) return null
    const scale = CAM_Z / denom
    return {
      x: this.worldW * 0.5 + (mouthX - this.worldW * 0.5) * scale,
      y: this.worldH * 0.5 + (mouthY - this.worldH * 0.5) * scale,
    }
  }

  private emitRipple(x: number, y: number, speed: number, strength: number, maxAge: number): void {
    if (this.ripples.length >= MAX_RIPPLES) {
      this.ripples.shift()
    }
    this.ripples.push({ x, y, age: 0, maxAge, speed, strength })
  }

  step(dt: number): void {
    const safeDt = clamp(dt, 0.001, 0.05)
    this.time += safeDt

    // Update random cursor-stealing event (every 7-30s when pointer is present)
    if (this.cursorEvent.mode === 'idle') {
      if (this.hasPointer && this.koi.length > 0) {
        this.cursorEvent.timer -= safeDt
        if (this.cursorEvent.timer <= 0) {
          let bestIdx = 0
          let bestDist = Infinity
          for (let i = 0; i < this.koi.length; i++) {
            const fish = this.koi[i]
            if (!fish) continue
            const d = Math.hypot(fish.x - this.pointerX, fish.y - this.pointerY)
            if (d < bestDist) {
              bestDist = d
              bestIdx = i
            }
          }
          this.cursorEvent.mode = 'stalking'
          this.cursorEvent.fishIndex = bestIdx
          this.cursorEvent.timer = 6.5
        }
      }
    } else if (this.cursorEvent.mode === 'stalking') {
      this.cursorEvent.timer -= safeDt
      const hunter = this.koi[this.cursorEvent.fishIndex]
      if (!hunter || !this.hasPointer || this.cursorEvent.timer <= 0) {
        this.cursorEvent.mode = 'idle'
        this.cursorEvent.fishIndex = -1
        this.cursorEvent.timer = randRange(7, 30)
      } else {
        hunter.targetX = this.pointerX
        hunter.targetY = this.pointerY
        hunter.targetZ = 10
        hunter.turnTimer = 0.5
        const mouthX = hunter.x + Math.cos(hunter.yaw) * (hunter.length * 0.35)
        const mouthY = hunter.y + Math.sin(hunter.yaw) * (hunter.length * 0.35)
        if (Math.hypot(mouthX - this.pointerX, mouthY - this.pointerY) < 26 && hunter.z < 34) {
          this.cursorEvent.mode = 'carrying'
          this.cursorEvent.timer = randRange(3.5, 5.5)
          this.cursorEvent.grabX = this.pointerX
          this.cursorEvent.grabY = this.pointerY
          this.emitRipple(mouthX, mouthY, 64, 1.0, 2.2)
          this.emitRipple(mouthX, mouthY, 40, 0.75, 1.8)
          // Pick a new swim-away target for the thief koi
          hunter.targetX = randRange(this.worldW * 0.1, this.worldW * 0.9)
          hunter.targetY = randRange(this.worldH * 0.1, this.worldH * 0.9)
          hunter.targetZ = 14
          hunter.turnTimer = randRange(2.5, 4.5)
        }
      }
    } else if (this.cursorEvent.mode === 'carrying') {
      this.cursorEvent.timer -= safeDt
      const thief = this.koi[this.cursorEvent.fishIndex]
      if (!thief || this.cursorEvent.timer <= 0) {
        this.releaseCursor()
      }
    }

    const marginX = this.worldW * 0.14
    const marginY = this.worldH * 0.14

    for (let i = 0; i < this.koi.length; i++) {
      const f = this.koi[i]
      if (!f) continue
      f.turnTimer -= safeDt

      const isHunter = this.cursorEvent.mode === 'stalking' && this.cursorEvent.fishIndex === i
      const isThief = this.cursorEvent.mode === 'carrying' && this.cursorEvent.fishIndex === i

      const dxT = f.targetX - f.x
      const dyT = f.targetY - f.y
      const distT = Math.hypot(dxT, dyT)

      if (!isHunter && (f.turnTimer <= 0 || distT < 45)) {
        f.targetX = randRange(-marginX * 0.35, this.worldW + marginX * 0.35)
        f.targetY = randRange(-marginY * 0.35, this.worldH + marginY * 0.35)
        const goSurface = isThief || Math.random() < 0.56
        f.targetZ = goSurface ? randRange(6, 26) : randRange(58, 134)
        f.turnTimer = randRange(3.2, 7.5)
      }

      // Gentle school separation so fish glide past each other
      let sepX = 0
      let sepY = 0
      for (let j = 0; j < this.koi.length; j++) {
        if (i === j) continue
        const other = this.koi[j]
        if (!other) continue
        const sx = f.x - other.x
        const sy = f.y - other.y
        const sz = (f.z - other.z) * 0.8
        const dSq = sx * sx + sy * sy + sz * sz
        const minSep = 88
        if (dSq > 0.01 && dSq < minSep * minSep) {
          const d = Math.sqrt(dSq)
          const push = ((minSep - d) / minSep) * 1.4
          sepX += (sx / d) * push
          sepY += (sy / d) * push
        }
      }

      const desiredHeading = isHunter
        ? Math.atan2(dyT, dxT)
        : Math.atan2(dyT + sepY * 65, dxT + sepX * 65)
      const angleDiff = wrapAngle(desiredHeading - f.yaw)
      const desiredAngVel = isHunter
        ? clamp(angleDiff * 3.8, -3.6, 3.6)
        : clamp(angleDiff * 1.35, -1.25, 1.25)
      f.angularVel += (desiredAngVel - f.angularVel) * clamp(safeDt * (isHunter ? 7.5 : 2.8), 0, 1)
      f.yaw = wrapAngle(f.yaw + f.angularVel * safeDt)

      // Smoothly update depth z and derive pitch & turn roll
      const prevZ = f.z
      const zSpring = (f.targetZ - f.z) * (isHunter ? 2.4 : 0.42)
      const zDrift = Math.sin(this.time * 0.7 + i * 1.9) * 3.5
      f.z = clamp(f.z + (zSpring + zDrift) * safeDt, 5, Z_BOTTOM - 18)
      const dz = (f.z - prevZ) / safeDt

      const targetPitch = clamp(Math.atan2(dz, f.speed) * 0.7, -0.35, 0.35)
      f.pitch += (targetPitch - f.pitch) * clamp(safeDt * 4, 0, 1)
      const targetRoll = clamp(-f.angularVel * 0.28, -0.32, 0.32)
      f.roll += (targetRoll - f.roll) * clamp(safeDt * 3.5, 0, 1)

      // Speed pulses slightly with tail beat (boosted when stalking/carrying cursor)
      const speedMult = isHunter ? 2.85 : isThief ? 5.25 : 1
      f.speed = f.baseSpeed * speedMult * (0.9 + 0.16 * Math.sin(f.phase * 2))
      const cosY = Math.cos(f.yaw)
      const sinY = Math.sin(f.yaw)
      f.x += cosY * f.speed * safeDt
      f.y += sinY * f.speed * safeDt

      // Keep inside extended pond bounds
      if (f.x < -marginX) f.targetX = this.worldW * 0.55
      if (f.x > this.worldW + marginX) f.targetX = this.worldW * 0.45
      if (f.y < -marginY) f.targetY = this.worldH * 0.55
      if (f.y > this.worldH + marginY) f.targetY = this.worldH * 0.45

      f.phase += safeDt * f.speed * f.swimFreq

      // Emit water surface ripples when koi is near the surface
      f.rippleCooldown -= safeDt
      if (f.z < 38 && f.rippleCooldown <= 0) {
        const surfaceStrength = clamp((38 - f.z) / 32, 0.25, 1)
        const noseOffset = f.length * 0.25
        this.emitRipple(
          f.x + cosY * noseOffset,
          f.y + sinY * noseOffset,
          36 + surfaceStrength * 14,
          0.55 * surfaceStrength,
          2.1,
        )
        f.rippleCooldown = randRange(0.45, 0.72)
      }
    }

    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i]
      if (!r) continue
      r.age += safeDt
      if (r.age >= r.maxAge) {
        this.ripples.splice(i, 1)
      }
    }

    for (const m of this.motes) {
      m.x += (m.vx + Math.sin(this.time * 0.45 + m.phase) * 2.5) * safeDt
      m.y += (m.vy + Math.cos(this.time * 0.38 + m.phase) * 2.5) * safeDt
      if (m.x < 0) m.x += this.worldW
      else if (m.x >= this.worldW) m.x -= this.worldW
      if (m.y < 0) m.y += this.worldH
      else if (m.y >= this.worldH) m.y -= this.worldH
    }
  }

  private sampleKoiColor(f: KoiEntity, s: number, lat: number, isFin: boolean): [number, number, number] {
    if (isFin) {
      if (f.variety === 'yamabuki') return [242, 212, 130]
      if (f.variety === 'tancho') return [225, 224, 218]
      return [230, 228, 222]
    }

    if (f.variety === 'yamabuki') {
      const sheen = 1 - Math.abs(lat) * 0.14
      return [Math.round(240 * sheen), Math.round(184 * sheen), Math.round(72 * sheen)]
    }

    let r = f.variety === 'kohaku' ? 242 : 238
    let g = f.variety === 'kohaku' ? 238 : 236
    let b = f.variety === 'kohaku' ? 228 : 230

    // Evaluate procedural spots in local (s, lat) coordinates
    for (let i = 0; i < f.spots.length; i++) {
      const sp = f.spots[i]
      if (!sp) continue
      const ds = (s - sp.sCenter) / sp.sRad
      const dl = (lat - sp.latCenter) / sp.latRad
      const wobble =
        0.13 * Math.sin(s * 24 + i * 2.1) * Math.cos(lat * 5) +
        0.06 * Math.cos(s * 48 - lat * 9 + i)
      const dist = ds * ds + dl * dl + wobble
      if (dist < 1) {
        if (sp.colorType === 'orange') {
          if (f.variety === 'tancho') {
            r = 245; g = 62; b = 42
          } else if (f.variety === 'kohaku') {
            r = 255; g = 86; b = 40
          } else {
            r = 255; g = 148; b = 36
          }
        } else {
          r = 24; g = 30; b = 34
        }
      }
    }

    // Subtle dorsal ridge shading
    if (Math.abs(lat) < 0.14 && s > 0.2 && s < 0.78) {
      r = Math.round(r * 0.94)
      g = Math.round(g * 0.94)
      b = Math.round(b * 0.94)
    }

    return [r, g, b]
  }

  private plotPoint(
    wx: number,
    wy: number,
    wz: number,
    nx: number,
    ny: number,
    nz: number,
    baseR: number,
    baseG: number,
    baseB: number,
    isFin: boolean,
    s: number,
    lat = 0,
    overrideChar = 0,
  ): void {
    const denom = CAM_Z + wz
    if (denom <= 1) return

    const scale = CAM_Z / denom
    const sx = this.worldW * 0.5 + (wx - this.worldW * 0.5) * scale
    const sy = this.worldH * 0.5 + (wy - this.worldH * 0.5) * scale

    const col = Math.round(sx / this.cellWidth)
    const row = Math.round(sy / this.cellHeight)

    if (col >= 0 && col < this.cols && row >= 0 && row < this.rows) {
      const idx = row * this.cols + col
      const curZ = this.zBuf[idx] ?? Infinity
      if (wz < curZ) {
        // Directional Lambertian lighting (normal pointing up toward -z camera/sun)
        const ndotl = clamp(-(nx * LIGHT_X + ny * LIGHT_Y + nz * LIGHT_Z), 0, 1)
        const spec = wz < 52 ? Math.pow(ndotl, 10) * 0.28 * ((52 - wz) / 52) : 0
        const caustic =
          !isFin && wz < 60
            ? Math.max(0, Math.sin(wx * 0.055 + this.time * 1.5) * Math.cos(wy * 0.055 - this.time * 1.2)) *
              0.16 *
              ((60 - wz) / 60)
            : 0
        const shade = clamp(0.42 + 0.65 * ndotl + spec + caustic, 0.28, 1.2)

        // Beer-Lambert pond depth absorption toward deep emerald water (10, 38, 30)
        const depthT = clamp(wz / Z_BOTTOM, 0, 1)
        const absorb = 1 - Math.exp(-1.75 * depthT)

        const litR = clamp(baseR * shade + (spec + caustic * 0.4) * 180, 0, 255)
        const litG = clamp(baseG * shade + (spec + caustic * 0.5) * 200, 0, 255)
        const litB = clamp(baseB * shade + (spec + caustic * 0.45) * 190, 0, 255)

        const outR = Math.round(litR * (1 - absorb) + 10 * absorb)
        const outG = Math.round(litG * (1 - absorb) + 38 * absorb)
        const outB = Math.round(litB * (1 - absorb) + 30 * absorb)

        const alpha = isFin
          ? clamp((0.62 - depthT * 0.28) * (1 - s * 0.12), 0.18, 0.68)
          : clamp(0.9 - depthT * 0.42, 0.28, 0.92)

        let chCode: number
        if (overrideChar !== 0) {
          chCode = overrideChar
        } else if (isFin) {
          const fi = clamp(Math.floor((1 - depthT * 0.45) * (FIN_CHARS.length - 1)), 0, FIN_CHARS.length - 1)
          chCode = FIN_CHARS.charCodeAt(fi)
        } else {
          // Subtle overlapping diamond scale lattice along torso
          const scaleTex =
            s > 0.20 && s < 0.78 ? Math.sin(s * 92) * Math.cos(lat * 16) * 0.07 : 0
          const lum = clamp(
            0.32 + 0.56 * ndotl + (spec + caustic) * 0.4 + scaleTex - depthT * 0.28,
            0.12,
            0.98,
          )
          const ci = clamp(Math.floor(lum * (DENSITY_RAMP.length - 1)), 1, DENSITY_RAMP.length - 1)
          chCode = DENSITY_RAMP.charCodeAt(ci)
        }

        this.zBuf[idx] = wz
        this.charBuf[idx] = chCode
        this.rBuf[idx] = outR
        this.gBuf[idx] = outG
        this.bBuf[idx] = outB
        this.aBuf[idx] = Math.round(alpha * 255)
        this.kindBuf[idx] = 3
      }
    }

    // Project 3D shadow along light ray onto pond floor plane z = Z_BOTTOM
    if (wz < Z_BOTTOM - 2) {
      const rayT = (Z_BOTTOM - wz) / LIGHT_Z
      const shadowX = wx + rayT * LIGHT_X
      const shadowY = wy + rayT * LIGHT_Y
      const sDenom = CAM_Z + Z_BOTTOM
      const sScale = CAM_Z / sDenom
      const ssx = this.worldW * 0.5 + (shadowX - this.worldW * 0.5) * sScale
      const ssy = this.worldH * 0.5 + (shadowY - this.worldH * 0.5) * sScale
      const sCol = Math.round(ssx / this.cellWidth)
      const sRow = Math.round(ssy / this.cellHeight)

      if (sCol >= 0 && sCol < this.cols && sRow >= 0 && sRow < this.rows) {
        const sIdx = sRow * this.cols + sCol
        const shadowDepth = Z_BOTTOM + 1
        const curShadowZ = this.zBuf[sIdx] ?? Infinity
        const heightAboveFloor = clamp((Z_BOTTOM - wz) / Z_BOTTOM, 0, 1)
        const shadowAlpha = isFin
          ? 0.18 - heightAboveFloor * 0.08
          : 0.48 - heightAboveFloor * 0.24
        if (shadowDepth < curShadowZ) {
          const shadowChar = heightAboveFloor > 0.55 ? 46 : isFin ? 44 : 58 // '.', ',', ':'

          this.zBuf[sIdx] = shadowDepth
          this.charBuf[sIdx] = shadowChar
          this.rBuf[sIdx] = 4
          this.gBuf[sIdx] = 12
          this.bBuf[sIdx] = 10
          this.aBuf[sIdx] = Math.round(clamp(shadowAlpha, 0.08, 0.5) * 255)
          this.kindBuf[sIdx] = 2
        }

        // Soft 1-cell penumbra halo on pond floor
        if (!isFin && shadowAlpha > 0.22 && sCol + 1 < this.cols) {
          const pIdx = sIdx + 1
          if (Z_BOTTOM + 2 < (this.zBuf[pIdx] ?? Infinity)) {
            this.zBuf[pIdx] = Z_BOTTOM + 2
            this.charBuf[pIdx] = 46 // '.'
            this.rBuf[pIdx] = 4
            this.gBuf[pIdx] = 12
            this.bBuf[pIdx] = 10
            this.aBuf[pIdx] = Math.round(clamp(shadowAlpha * 0.45, 0.05, 0.22) * 255)
            this.kindBuf[pIdx] = 2
          }
        }
      }
    }
  }

  private renderFish(f: KoiEntity): void {
    const cosY = Math.cos(f.yaw)
    const sinY = Math.sin(f.yaw)
    const cosP = Math.cos(f.pitch)
    const sinP = Math.sin(f.pitch)
    const cosR = Math.cos(f.roll)
    const sinR = Math.sin(f.roll)

    const L = f.length
    const W = f.length * f.widthScale
    const amp = L * 0.145
    const headSway = L * 0.022

    const transformAndPlot = (
      lx: number,
      ly: number,
      lz: number,
      lnx: number,
      lny: number,
      lnz: number,
      r: number,
      g: number,
      b: number,
      isFin: boolean,
      s: number,
      lat = 0,
      overrideChar = 0,
    ) => {
      // 1. Roll around local X axis
      const y1 = ly * cosR - lz * sinR
      const z1 = ly * sinR + lz * cosR
      const ny1 = lny * cosR - lnz * sinR
      const nz1 = lny * sinR + lnz * cosR

      // 2. Pitch around local Y axis
      const x2 = lx * cosP + z1 * sinP
      const z2 = -lx * sinP + z1 * cosP
      const nx2 = lnx * cosP + nz1 * sinP
      const nz2 = -lnx * sinP + nz1 * cosP

      // 3. Yaw around world Z axis
      const wx = f.x + x2 * cosY - y1 * sinY
      const wy = f.y + x2 * sinY + y1 * cosY
      const wz = f.z + z2

      const wnx = nx2 * cosY - ny1 * sinY
      const wny = nx2 * sinY + ny1 * cosY
      const wnz = nz2

      this.plotPoint(wx, wy, wz, wnx, wny, wnz, r, g, b, isFin, s, lat, overrideChar)
    }

    const sSteps = 90
    const aSteps = 28

    for (let si = 0; si <= sSteps; si++) {
      const s = si / sSteps
      const spineX = (0.35 - s) * L

      // Trigonometric S-wave undulation along spine
      const sPow = Math.pow(s, 1.55)
      const waveArg = f.phase - s * 4.8
      const sway = amp * sPow * Math.sin(waveArg) - headSway * (1 - s) * Math.sin(f.phase)

      // Analytical derivative d(sway)/ds for perpendicular cross-sections
      const dSwayDs =
        amp *
          ((s > 0.001 ? 1.55 * Math.pow(s, 0.55) * Math.sin(waveArg) : 0) -
            4.8 * sPow * Math.cos(waveArg)) +
        headSway * Math.sin(f.phase)
      const bendAngle = Math.atan2(-dSwayDs, L)
      const cosB = Math.cos(bendAngle)
      const sinB = Math.sin(bendAngle)

      const bw = bodyWidth(s) * W
      const bh = bodyHeight(s) * L
      const isTail = s >= 0.80

      for (let ai = 0; ai <= aSteps; ai++) {
        const alpha = -Math.PI * 0.5 + (ai / aSteps) * Math.PI
        const lat = Math.sin(alpha) // [-1, 1]

        // Forked caudal tail notch near tip
        if (s > 0.90) {
          const notch = ((s - 0.90) / 0.10) * 0.45
          if (Math.abs(lat) < notch) continue
        }

        const crossY = lat * bw
        const crossZ = -Math.cos(alpha) * bh // negative z is upward toward camera

        const lx = spineX - crossY * sinB
        const ly = sway + crossY * cosB
        const lz = crossZ

        // Local surface normal in cross-section plane
        const rawNy = lat
        const rawNz = -Math.cos(alpha)
        const nLen = Math.hypot(rawNy, rawNz) || 1
        const lnx = -(rawNy / nLen) * sinB
        const lny = (rawNy / nLen) * cosB
        const lnz = rawNz / nLen

        const [cr, cg, cb] = this.sampleKoiColor(f, s, lat, isTail)
        const tailChar =
          isTail && s > 0.88
            ? Math.abs(lat) > 0.55
              ? 44 // ','
              : 126 // '~'
            : 0
        transformAndPlot(lx, ly, lz, lnx, lny, lnz, cr, cg, cb, isTail, s, lat, tailChar)
      }

      // Multi-layered undulating dorsal fin crest
      if (s >= 0.32 && s <= 0.68) {
        const dT = (s - 0.32) / 0.36
        const dorsalSway = Math.sin(f.phase - s * 4.8 - 0.55) * 2.8
        const [dr, dg, db] = this.sampleKoiColor(f, s, 0, true)
        for (let layer = 1; layer <= 2; layer++) {
          const crestZ = -bh - (1.8 + layer * 1.4) * Math.sin(dT * Math.PI)
          const crestChar = layer === 2 ? 124 : 125 // '.' or '|'
          transformAndPlot(
            spineX,
            sway + dorsalSway * (layer * 0.65),
            crestZ,
            0,
            0,
            -1,
            dr,
            dg,
            db,
            true,
            s,
            0,
            crestChar,
          )
        }
      }
    }

    // Anatomical details: glossy eyes and delicate snout barbels
    const headSwayVal = -headSway * Math.sin(f.phase)
    const eyeS = 0.085
    const eyeX = (0.35 - eyeS) * L
    const eyeW = bodyWidth(eyeS) * W * 0.78
    const eyeZ = -bodyHeight(eyeS) * L * 0.52
    for (const side of [-1, 1]) {
      transformAndPlot(
        eyeX,
        headSwayVal + side * eyeW,
        eyeZ,
        0.15,
        side * 0.45,
        -0.88,
        16,
        20,
        24,
        false,
        eyeS,
        side * 0.72,
        48, // '0'
      )
      // Tiny snout barbels
      const barbelX = (0.35 - 0.01) * L
      const barbelY = headSwayVal + side * (bodyWidth(0.03) * W * 0.65)
      transformAndPlot(
        barbelX,
        barbelY,
        0.5,
        0,
        side * 0.5,
        -0.85,
        215,
        185,
        145,
        true,
        0.01,
        side * 0.4,
        side > 0 ? 44 : 39, // ',' or "'"
      )
    }

    // Pectoral & pelvic fins (swept 3D parametric meshes with directional fin rays)
    const finSpecs = [
      { sStart: 0.24, sEnd: 0.42, span: 0.19 * L, droop: 4.5, phaseOffset: 1.1 },
      { sStart: 0.50, sEnd: 0.60, span: 0.11 * L, droop: 3.0, phaseOffset: 2.0 },
    ]

    for (const fin of finSpecs) {
      for (const side of [-1, 1]) {
        const finFlap = Math.sin(f.phase - fin.phaseOffset) * 2.6 * side
        for (let u = 0; u <= 8; u++) {
          const ut = u / 8
          const s = fin.sStart + (fin.sEnd - fin.sStart) * ut
          const spineX = (0.35 - s) * L
          const sPow = Math.pow(s, 1.55)
          const sway = amp * sPow * Math.sin(f.phase - s * 4.8) - headSway * (1 - s) * Math.sin(f.phase)
          const baseW = bodyWidth(s) * W
          const sweepBack = Math.sin(ut * Math.PI)

          for (let v = 1; v <= 6; v++) {
            const vt = v / 6
            const lx = spineX - vt * fin.span * 0.55 - ut * fin.span * 0.25
            const ly = sway + side * (baseW + vt * fin.span * sweepBack)
            const lz = vt * (fin.droop + finFlap * 0.4)
            const [fr, fg, fb] = this.sampleKoiColor(f, s, side * 0.85, true)
            // Pick fin-ray character aligned with radial fin direction in world space
            const rayAngle = Math.abs(wrapAngle(f.yaw + side * (0.9 + vt * 0.35)))
            const rayChar =
              vt > 0.82
                ? 46 // '.'
                : rayAngle < 0.45 || rayAngle > Math.PI - 0.45
                  ? 45 // '-'
                  : rayAngle > 1.15 && rayAngle < 2.0
                    ? 124 // '|'
                    : side > 0
                      ? 47 // '/'
                      : 92 // '\'
            transformAndPlot(lx, ly, lz, 0, side * 0.2, -0.98, fr, fg, fb, true, s, side * 0.85, rayChar)
          }
        }
      }
    }
  }

  private renderAmbientCaustics(): void {
    const t = this.time
    const total = this.cols * this.rows
    for (let r = 0; r < this.rows; r++) {
      const rowOffset = r * this.cols
      for (let c = 0; c < this.cols; c++) {
        const idx = rowOffset + c
        if (idx >= total || this.charBuf[idx] !== 0) continue

        // Sparse trigonometric caustic interference pattern
        const v =
          Math.sin(c * 0.11 + t * 0.7) * Math.cos(r * 0.16 - t * 0.55) +
          Math.sin((c - r) * 0.08 + t * 0.9)

        if (v > 1.32) {
          const strength = clamp((v - 1.32) / 0.68, 0, 1)
          const ch = v > 1.68 ? 126 : v > 1.5 ? 45 : v > 1.4 ? 44 : 46 // '~', '-', ',', '.'
          this.charBuf[idx] = ch
          this.rBuf[idx] = 44
          this.gBuf[idx] = 132
          this.bBuf[idx] = 98
          this.aBuf[idx] = Math.round((0.06 + strength * 0.1) * 255)
          this.kindBuf[idx] = 1
        }
      }
    }
  }

  private renderMotes(): void {
    for (const m of this.motes) {
      const denom = CAM_Z + m.z
      if (denom <= 1) continue
      const scale = CAM_Z / denom
      const sx = this.worldW * 0.5 + (m.x - this.worldW * 0.5) * scale
      const sy = this.worldH * 0.5 + (m.y - this.worldH * 0.5) * scale
      const col = Math.round(sx / this.cellWidth)
      const row = Math.round(sy / this.cellHeight)
      if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) continue

      const idx = row * this.cols + col
      if (m.z >= (this.zBuf[idx] ?? Infinity)) continue

      const depthT = clamp(m.z / Z_BOTTOM, 0, 1)
      const alpha = clamp((m.isBubble ? 0.34 : 0.2) * (1 - depthT * 0.65), 0.06, 0.35)
      this.zBuf[idx] = m.z
      this.charBuf[idx] = m.isBubble ? 111 : 46 // 'o' or '.'
      this.rBuf[idx] = m.isBubble ? 140 : 72
      this.gBuf[idx] = m.isBubble ? 245 : 170
      this.bBuf[idx] = m.isBubble ? 210 : 135
      this.aBuf[idx] = Math.round(alpha * 255)
      this.kindBuf[idx] = 1
    }
  }

  private renderRipples(): void {
    const band = 24
    const bandSq = band * band

    for (const rp of this.ripples) {
      const radius = rp.age * rp.speed
      const fade = (1 - rp.age / rp.maxAge) * rp.strength
      if (fade <= 0.02) continue

      const maxR = radius + band
      const minCol = clamp(Math.floor((rp.x - maxR) / this.cellWidth), 0, this.cols - 1)
      const maxCol = clamp(Math.ceil((rp.x + maxR) / this.cellWidth), 0, this.cols - 1)
      const minRow = clamp(Math.floor((rp.y - maxR) / this.cellHeight), 0, this.rows - 1)
      const maxRow = clamp(Math.ceil((rp.y + maxR) / this.cellHeight), 0, this.rows - 1)

      for (let r = minRow; r <= maxRow; r++) {
        const wy = (r + 0.5) * this.cellHeight
        const dy = wy - rp.y
        const rowOffset = r * this.cols
        for (let c = minCol; c <= maxCol; c++) {
          const wx = (c + 0.5) * this.cellWidth
          const dx = wx - rp.x
          const d = Math.hypot(dx, dy)
          const diff = d - radius
          if (Math.abs(diff) > band) continue

          const wave = Math.sin(diff * 0.72) * Math.exp(-(diff * diff) / (bandSq * 0.45)) * fade
          if (wave <= 0.14) continue

          const idx = rowOffset + c
          const kind = this.kindBuf[idx] ?? 0
          // Don't obscure deep fish body details, only shimmer gently over empty/caustic/shadow or surface fish
          if (kind === 3 && (this.zBuf[idx] ?? Infinity) > 38) continue

          const angle = Math.abs(Math.atan2(dy, dx))
          let ch = 126 // '~'
          if (wave < 0.22) {
            ch = 46 // '.'
          } else if (angle < 0.5 || angle > Math.PI - 0.5) {
            ch = dx >= 0 ? 41 : 40 // ')' or '('
          } else if (angle > 1.05 && angle < 2.1) {
            ch = wave > 0.34 ? 126 : 45 // '~' or '-'
          } else {
            ch = 39 // "'"
          }

          const alpha = clamp(wave * 0.52, 0.08, 0.44)
          const isCrest = wave > 0.36
          const rr = isCrest ? 150 : 96
          const gg = isCrest ? 255 : 220
          const bb = isCrest ? 214 : 172

          if (kind === 3) {
            // Subtle surface shimmer over shallow fish
            this.rBuf[idx] = Math.round((this.rBuf[idx] ?? 0) * 0.72 + rr * 0.28)
            this.gBuf[idx] = Math.round((this.gBuf[idx] ?? 0) * 0.72 + gg * 0.28)
            this.bBuf[idx] = Math.round((this.bBuf[idx] ?? 0) * 0.72 + bb * 0.28)
          } else {
            this.charBuf[idx] = ch
            this.rBuf[idx] = rr
            this.gBuf[idx] = gg
            this.bBuf[idx] = bb
            this.aBuf[idx] = Math.round(alpha * 255)
            this.kindBuf[idx] = 4
          }
        }
      }
    }
  }

  render(ctx: CanvasRenderingContext2D, cssWidth: number, cssHeight: number): void {
    // Clear frame buffers
    this.zBuf.fill(Infinity)
    this.charBuf.fill(0)
    this.kindBuf.fill(0)

    for (const fish of this.koi) {
      this.renderFish(fish)
    }
    this.renderMotes()
    this.renderAmbientCaustics()
    this.renderRipples()

    ctx.clearRect(0, 0, cssWidth, cssHeight)

    // Subtle dark emerald pond vignette blending into --bg: #0b0d0c
    const cx = cssWidth * 0.5
    const cy = cssHeight * 0.5
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(cx, cy))
    grad.addColorStop(0, 'rgba(11, 34, 27, 0.42)')
    grad.addColorStop(0.65, 'rgba(10, 24, 20, 0.24)')
    grad.addColorStop(1, 'rgba(11, 13, 12, 0)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, cssWidth, cssHeight)

    ctx.font = `${this.fontSize}px 'IBM Plex Mono', 'Courier New', monospace`
    ctx.textBaseline = 'top'

    let lastStyle = ''
    for (let r = 0; r < this.rows; r++) {
      const y = r * this.cellHeight
      const rowOffset = r * this.cols
      for (let c = 0; c < this.cols; c++) {
        const idx = rowOffset + c
        const code = this.charBuf[idx] ?? 0
        if (code === 0) continue

        // Quantize RGBA slightly to cut down fillStyle string allocations
        const rr = (this.rBuf[idx] ?? 0) & 0xfc
        const gg = (this.gBuf[idx] ?? 0) & 0xfc
        const bb = (this.bBuf[idx] ?? 0) & 0xfc
        const aa = Math.round(((this.aBuf[idx] ?? 0) / 255) * 20) / 20
        if (aa <= 0) continue

        const style = `rgba(${rr},${gg},${bb},${aa})`
        if (style !== lastStyle) {
          ctx.fillStyle = style
          lastStyle = style
        }
        ctx.fillText(String.fromCharCode(code), c * this.cellWidth, y)
      }
    }
  }
}
