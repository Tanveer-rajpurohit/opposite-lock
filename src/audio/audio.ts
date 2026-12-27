import { clamp } from '../core/math'
import type { Settings } from '../core/save'
import type { MapId } from '../sim/places'

export interface Heard {
  on: boolean
  revs: number
  load: number
  gear: number
  speed: number
  /** 0 to 1 */
  slide: number
  road: boolean
  air: boolean
  map: MapId
  rival?: { d: number; revs: number }
  inside: boolean
}
/** How each surface sounds under a tyre: pitch and sharpness of the hiss, on the road and off it */
const GROUND: Record<
  MapId,
  { road: [number, number]; rough: [number, number]; slide: number; grit: number }
> = {
  whitepine: { road: [950, 0.5], rough: [380, 0.7], slide: 1500, grit: 0.25 },
  rainwood: { road: [2600, 0.4], rough: [600, 0.7], slide: 3100, grit: 0.1 },
  redstone: { road: [1400, 0.5], rough: [800, 0.6], slide: 1900, grit: 0.7 },
  blacksand: { road: [1200, 0.5], rough: [650, 0.6], slide: 1700, grit: 0.55 },
}

/** Every sound is synthesised, so there is nothing to download. */
export class Audio {
  private ctx: AudioContext | null = null
  private master!: GainNode
  private noise!: AudioBuffer
  private own!: Engine
  private other!: Engine
  private tyre!: Hiss
  private skid!: Hiss
  private wind!: Hiss
  private stones!: Hiss
  private gear = 1
  private lastPop = 0
  private lastThud = 0
  private readonly settings: Settings

  constructor(settings: Settings) {
    this.settings = settings
  }
  get running() {
    return this.ctx?.state === 'running'
  }
  sleep(quiet: boolean) {
    if (quiet) void this.ctx?.suspend()
    else void this.ctx?.resume()
  }

  /** Browsers only allow sound after a click or key, so this is called from one. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume()
      return
    }
    try {
      this.ctx = new AudioContext()
    } catch {
      return
    }
    const c = this.ctx
    const limit = c.createDynamicsCompressor()
    limit.threshold.value = -14
    limit.connect(c.destination)
    this.master = c.createGain()
    this.master.gain.value = 0
    this.master.connect(limit)
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)
    const d = this.noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    this.own = new Engine(c, this.master, this.noise)
    this.other = new Engine(c, this.master, this.noise)
    this.tyre = hiss(c, this.master, this.noise, 'bandpass')
    this.skid = hiss(c, this.master, this.noise, 'bandpass')
    this.wind = hiss(c, this.master, this.noise, 'lowpass')
    this.stones = hiss(c, this.master, this.noise, 'highpass')
    this.applyVolume()
  }
  applyVolume() {
    if (!this.ctx) return
    const v = this.settings.muted ? 0 : this.settings.volume
    this.master.gain.setTargetAtTime(v * v, this.ctx.currentTime, 0.04)
  }

  update(h: Heard) {
    const c = this.ctx
    if (c?.state !== 'running') return
    const t = c.currentTime
    const on = h.on ? 1 : 0
    this.own.set(h.revs, h.load, on * (h.inside ? 0.3 : 0.24), h.inside ? 0.7 : 1, t)
    const near = h.rival ? clamp(1 - h.rival.d / 45, 0, 1) : 0
    this.other.set((h.rival?.revs ?? 0) * 0.97, 0.8, on * near * near * 0.15, 0.55, t)
    if (h.gear !== this.gear) {
      if (h.on && h.gear > this.gear && t - this.lastPop > 0.25) {
        this.lastPop = t
        this.burst(900, 160, 0.09, 0.35)
      }
      this.gear = h.gear
    }
    const g = GROUND[h.map]
    const fast = clamp(h.speed / 50, 0, 1)
    const touch = h.air ? 0 : on
    const [f, q] = h.road ? g.road : g.rough
    this.tyre.set(f * (0.7 + fast * 0.6), q, touch * fast * (h.road ? 0.17 : 0.34), t)
    this.skid.set(
      g.slide * (0.8 + h.slide * 0.3),
      0.9,
      touch * h.slide * 0.3 * clamp(h.speed / 9, 0, 1),
      t,
    )
    this.wind.set(260 + fast * 900, 0.2, on * fast * fast * (h.inside ? 0.1 : 0.2), t)
    // Stones rattling underneath come and go.
    const rattle = Math.random() < 0.3 ? Math.random() : 0
    this.stones.set(3800, 0.4, touch * fast * g.grit * rattle * 0.13 * (h.road ? 1 : 1.5), t)
  }

  private beep(f: number, len: number, level: number) {
    const c = this.ctx
    if (c?.state !== 'running') return
    const o = c.createOscillator()
    const g = c.createGain()
    o.type = 'triangle'
    o.frequency.value = f
    g.gain.setValueAtTime(level, c.currentTime)
    g.gain.setValueAtTime(level, c.currentTime + len * 0.6)
    g.gain.exponentialRampToValueAtTime(0.0005, c.currentTime + len)
    o.connect(g).connect(this.master)
    o.start()
    o.stop(c.currentTime + len)
  }
  private burst(from: number, to: number, len: number, level: number) {
    const c = this.ctx
    if (c?.state !== 'running') return
    const s = c.createBufferSource()
    s.buffer = this.noise
    const b = c.createBiquadFilter()
    b.type = 'lowpass'
    b.frequency.setValueAtTime(from, c.currentTime)
    b.frequency.exponentialRampToValueAtTime(to, c.currentTime + len)
    const g = c.createGain()
    g.gain.setValueAtTime(level, c.currentTime)
    g.gain.exponentialRampToValueAtTime(0.0005, c.currentTime + len)
    s.connect(b).connect(g).connect(this.master)
    s.start(0, Math.random())
    s.stop(c.currentTime + len)
  }
  /** Countdown: three short notes, then a long high one. */
  count = (go: boolean) => this.beep(go ? 880 : 440, go ? 0.7 : 0.2, 0.3)
  thud(hard: number, landing: boolean) {
    const now = this.ctx?.currentTime ?? 0
    if (now - this.lastThud < 0.09) return
    this.lastThud = now
    this.burst(landing ? 420 : 1900, 60, landing ? 0.28 : 0.22, 0.25 + hard * 0.75)
  }
  passed = (up: boolean) => {
    this.beep(up ? 660 : 330, 0.1, 0.12)
  }
  click = () => this.beep(520, 0.05, 0.08)
}

interface Hiss {
  set(f: number, q: number, level: number, t: number): void
}
function hiss(c: AudioContext, to: AudioNode, noise: AudioBuffer, type: BiquadFilterType): Hiss {
  const s = c.createBufferSource()
  s.buffer = noise
  s.loop = true
  const b = c.createBiquadFilter()
  b.type = type
  const g = c.createGain()
  g.gain.value = 0
  s.connect(b).connect(g).connect(to)
  s.start(0, Math.random())
  return {
    set(f, q, level, t) {
      b.frequency.setTargetAtTime(f, t, 0.06)
      b.Q.setTargetAtTime(q, t, 0.06)
      g.gain.setTargetAtTime(level, t, 0.05)
    },
  }
}

/** A four-cylinder engine: firing pulses, their half-speed growl, and air rushing in. */
class Engine {
  private readonly parts: { o: OscillatorNode; ratio: number }[] = []
  private readonly tone: BiquadFilterNode
  private readonly out: GainNode
  private readonly drive: GainNode
  private readonly air: Hiss

  constructor(c: AudioContext, to: AudioNode, noise: AudioBuffer) {
    const bend = c.createWaveShaper()
    const k = new Float32Array(512)
    for (let i = 0; i < 512; i++) {
      const x = i / 255.5 - 1
      k[i] = Math.tanh(x * 2.6 + 0.35) - 0.33
    }
    bend.curve = k
    this.drive = c.createGain()
    this.tone = c.createBiquadFilter()
    this.tone.type = 'lowpass'
    this.tone.Q.value = 1.4
    this.out = c.createGain()
    this.out.gain.value = 0
    // The uneven mix is what separates a rally engine from a hum.
    for (const [type, ratio, level] of [
      ['sawtooth', 1, 0.5],
      ['square', 0.5, 0.3],
      ['sawtooth', 1.507, 0.16],
      ['triangle', 2.01, 0.24],
    ] as const) {
      const o = c.createOscillator()
      o.type = type
      const g = c.createGain()
      g.gain.value = level
      o.connect(g).connect(this.drive)
      o.start()
      this.parts.push({ o, ratio })
    }
    this.drive.connect(bend).connect(this.tone).connect(this.out).connect(to)
    this.air = hiss(c, to, noise, 'bandpass')
  }
  set(revs: number, load: number, level: number, bright: number, t: number) {
    const f = 34 + revs * 190
    for (const p of this.parts) p.o.frequency.setTargetAtTime(f * p.ratio, t, 0.025)
    this.drive.gain.setTargetAtTime(0.45 + load * 0.75, t, 0.05)
    this.tone.frequency.setTargetAtTime((320 + revs * 1500 + load * 1100) * bright, t, 0.05)
    this.out.gain.setTargetAtTime(level * (0.5 + load * 0.32 + revs * 0.3), t, 0.05)
    this.air.set(500 + revs * 2300, 1.1, level * load * revs * 0.32, t)
  }
}
