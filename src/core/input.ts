import { type Controls, idle } from '../sim/car'
import { clamp, damp } from './math'

export type Action = 'camera' | 'pause' | 'reset' | 'mute'
const KEYS: Record<string, string> = {
  KeyW: 'go',
  ArrowUp: 'go',
  KeyS: 'stop',
  ArrowDown: 'stop',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  Space: 'hand',
}
const ACTIONS: Record<string, Action> = {
  KeyC: 'camera',
  KeyP: 'pause',
  Escape: 'pause',
  KeyR: 'reset',
  KeyM: 'mute',
}

/** Keys are all or nothing, so ease them: slower at speed, quicker when letting go. */
export const easeKey = (now: number, want: number, speed: number, dt: number) =>
  damp(now, want, want === 0 || want * now < 0 ? 11 : 5.5 - Math.min(speed, 50) * 0.05, dt)

/** Turns keys, gamepad and touch into the same pedals and wheel. */
export class Input {
  readonly controls: Controls = idle()
  active = false
  usingTouch = false
  onAction: (a: Action) => void = () => {}
  onDevice: () => void = () => {}
  /** Gamepad moves on menus: -1 back, 1 forward, 0 choose */
  onMenu: (move: -1 | 0 | 1) => void = () => {}
  private readonly held = new Set<string>()
  private key = 0
  private touch = { id: -1, from: 0, steer: 0 }
  private padBefore: boolean[] = []

  constructor(surface: HTMLElement) {
    addEventListener('keydown', (e) => {
      // An open settings sheet owns the keyboard, Escape included.
      if (e.repeat || document.querySelector('dialog[open]')) return
      const action = ACTIONS[e.code]
      if (action) this.onAction(action)
      if (!this.active || !KEYS[e.code]) return
      // Someone with a touch screen and a keyboard has picked the keyboard.
      if (this.usingTouch) {
        this.usingTouch = false
        this.onDevice()
      }
      this.held.add(KEYS[e.code])
      e.preventDefault()
    })
    addEventListener('keyup', (e) => {
      if (KEYS[e.code]) this.held.delete(KEYS[e.code])
    })
    addEventListener('blur', () => this.release())
    addEventListener(
      'pointerdown',
      (e) => {
        const touch = e.pointerType === 'touch'
        if (touch === this.usingTouch) return
        this.usingTouch = touch
        this.onDevice()
      },
      true,
    )
    surface.addEventListener(
      'touchstart',
      (e) => {
        if (!this.active) return
        const t = e.changedTouches[0]
        if (this.touch.id < 0) this.touch = { id: t.identifier, from: t.clientX, steer: 0 }
        e.preventDefault()
      },
      { passive: false },
    )
    surface.addEventListener(
      'touchmove',
      (e) => {
        for (const t of e.changedTouches) {
          if (t.identifier === this.touch.id) {
            this.touch.steer = clamp((t.clientX - this.touch.from) / 64, -1, 1)
          }
        }
        if (this.active) e.preventDefault()
      },
      { passive: false },
    )
    const end = (e: TouchEvent) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.touch.id) this.touch = { id: -1, from: 0, steer: 0 }
      }
    }
    surface.addEventListener('touchend', end)
    surface.addEventListener('touchcancel', end)
  }

  /** Lets go of everything, so nothing stays pressed across a pause. */
  release() {
    this.held.clear()
    this.key = 0
    this.touch = { id: -1, from: 0, steer: 0 }
    Object.assign(this.controls, idle())
  }
  /** On-screen buttons call these. */
  press(name: string, down: boolean) {
    if (down) this.held.add(name)
    else this.held.delete(name)
  }
  private pad() {
    const pad = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard')
    if (!pad) return null
    const on = pad.buttons.map((b) => b.pressed)
    const before = this.padBefore
    this.padBefore = on
    return { pad, hit: (i: number) => on[i] && !before[i], on }
  }
  /** While nobody is driving the gamepad works the menus instead. */
  readMenu() {
    const p = this.pad()
    if (!p) return
    if (p.hit(9) && !document.querySelector('dialog[open]')) this.onAction('pause')
    if (p.hit(0)) this.onMenu(0)
    if (p.hit(12) || p.hit(14)) this.onMenu(-1)
    if (p.hit(13) || p.hit(15)) this.onMenu(1)
  }

  read(dt: number, speed: number) {
    const h = this.held
    const c = this.controls
    const want = (h.has('right') ? 1 : 0) - (h.has('left') ? 1 : 0)
    this.key = easeKey(this.key, want, speed, dt)
    let steer = this.key + Math.sign(this.touch.steer) * Math.abs(this.touch.steer) ** 1.3
    let go = h.has('go') ? 1 : 0
    let stop = h.has('stop') ? 1 : 0
    let hand = h.has('hand')
    // On a phone the car drives itself forward; the buttons slow it.
    if (this.usingTouch && !stop) go = hand ? 0.7 : 1
    const p = this.pad()
    if (p) {
      const x = p.pad.axes[0]
      const dead = Math.abs(x) < 0.1 ? 0 : (x - Math.sign(x) * 0.1) / 0.9
      steer += Math.sign(dead) * Math.abs(dead) ** 1.5
      go = Math.max(go, p.pad.buttons[7].value)
      stop = Math.max(stop, p.pad.buttons[6].value)
      hand ||= p.on[0] || p.on[5]
      if (p.hit(3)) this.onAction('camera')
      if (p.hit(1)) this.onAction('reset')
      if (p.hit(9)) this.onAction('pause')
    }
    c.steer = clamp(steer, -1, 1)
    c.throttle = go
    c.brake = stop
    c.handbrake = hand
  }
}
