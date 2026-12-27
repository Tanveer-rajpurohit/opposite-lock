import type { Game } from '../game'
import { formatTime, type Race } from '../sim/race'
import { type Trace, trace } from './trace'

const $ = (id: string) => document.getElementById(id)!
const SVG = 'http://www.w3.org/2000/svg'
export const LIGHTS = 12

/** How many rev lights are lit. The last three only come on close to the limit. */
export const lights = (revs: number) =>
  Math.round(Math.max(0, Math.min(1, (revs - 0.12) / 0.84)) * LIGHTS)
export const speedIn = (v: number, unit: 'mph' | 'km/h') =>
  Math.round(v * (unit === 'mph' ? 2.23694 : 3.6))

/** The readout over the race. Touches the page only when a value changes. */
export class Hud {
  private readonly game: Game
  private readonly shown = new Map<string, string>()
  private readonly bars: HTMLElement[] = []
  private readonly dots: SVGCircleElement[] = []
  private line: Trace | null = null
  private of: Race | null = null
  private count = ''
  private note = 0
  private lastPlace = 0
  private noteText = ''

  constructor(game: Game) {
    this.game = game
    for (let k = 0; k < LIGHTS; k++)
      this.bars.push($('revs').appendChild(document.createElement('i')))
  }

  private text(id: string, v: string) {
    if (this.shown.get(id) === v) return
    this.shown.set(id, v)
    $(id).textContent = v
  }

  /** A new race is on the line. */
  private begin() {
    const { race, save } = this.game
    if (!race) return
    this.of = race
    const w = 96
    const h = 200
    this.line = trace(race.route, w, h)
    const svg = $('trace')
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`)
    svg.replaceChildren()
    const p = document.createElementNS(SVG, 'path')
    p.setAttribute('d', this.line.path)
    svg.append(p)
    this.dots.length = 0
    for (const e of race.entries) {
      const c = document.createElementNS(SVG, 'circle')
      c.setAttribute('r', e.rival ? '3.5' : '5.5')
      if (!e.rival) c.classList.add('me')
      svg.append(c)
      this.dots.push(c)
    }
    this.lastPlace = race.player.place
    this.note = 0
    this.noteText = ''
    const best = save.best[`${save.map}/${race.route.def.id}`]
    this.text('best', best ? `Best ${formatTime(best.time)}` : '')
    this.show('')
  }

  private show(v: string) {
    if (v === this.count) return
    this.count = v
    const el = $('count')
    el.textContent = v
    el.classList.remove('tick')
    if (!v) return
    void el.offsetWidth
    el.classList.add('tick')
    this.game.audio.count(v === 'Go')
  }

  update(dt: number) {
    const { race, save, phase } = this.game
    if (!race) return
    if (race !== this.of && phase !== 'menu') this.begin()
    const me = race.player
    if (phase === 'grid')
      this.show(race.clock > -3 && race.clock < 0 ? String(Math.ceil(-race.clock)) : '')
    else if (phase === 'race') this.show(race.clock < 0.9 ? 'Go' : '')
    else if (phase !== 'paused') this.show('')

    this.text('unit', save.settings.units)
    this.text('place', `P${me.place}`)
    this.text('speed', String(speedIn(me.car.speed, save.settings.units)))
    this.text('clock', formatTime(Math.max(0, me.time || race.clock)))
    const on = lights(me.car.revs)
    if (this.shown.get('revs') !== String(on)) {
      this.shown.set('revs', String(on))
      this.bars.forEach((b, k) => {
        b.classList.toggle('on', k < on)
      })
    }
    race.entries.forEach((e, k) => {
      const [x, y] = this.line?.at(e.car.spot.i) ?? [0, 0]
      this.dots[k]?.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`)
    })

    this.note -= dt
    if (phase === 'race' && race.clock > 4 && me.place !== this.lastPlace) {
      this.game.audio.passed(me.place < this.lastPlace)
    }
    this.lastPlace = me.place
    let say = this.note > 0 ? this.noteText : ''
    if (race.wrongWay) say = 'Wrong way'
    else if (me.time) say = 'Finish'
    else if (
      phase === 'race' &&
      race.clock > 3 &&
      me.car.speed < 1.5 &&
      Math.abs(me.car.spot.side) > race.route.half
    ) {
      say = this.game.input.usingTouch
        ? 'Pause to get back on the road'
        : 'Press R to get back on the road'
    }
    this.text('note', say)
  }
  say(text: string, secs = 1.6) {
    this.noteText = text
    this.note = secs
  }
}
