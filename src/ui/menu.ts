import { DESIGNS } from '../car/view'
import type { Game } from '../game'
import { CAR_IDS, type CarId } from '../sim/car'
import { MAP_IDS, type MapId, PLACES } from '../sim/places'
import { formatTime } from '../sim/race'
import { LEVELS, type Level } from '../sim/rival'
import { Route, RUN_OFF } from '../sim/route'
import { LOOKS } from '../world/looks'
import { trace } from './trace'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

/** One choice in a group: a real radio button, so keys and screen readers just work. */
function choice(name: string, value: string, on: boolean, inner: string, label = '') {
  const l = document.createElement('label')
  l.innerHTML = `<input type="radio" name="${name}" value="${esc(value)}" ${on ? 'checked' : ''} ${label ? `aria-label="${esc(label)}"` : ''}>${inner}`
  return l
}

/** The road book: place, road, car, rivals. */
export class Menu {
  private readonly game: Game
  private readonly routes = new Map<MapId, [Route, Route]>()
  private loading = false

  constructor(game: Game) {
    this.game = game
    const { save } = game
    for (const id of MAP_IDS) {
      const { name, line } = LOOKS[id]
      $('maps').append(
        choice('map', id, id === save.map, `<span>${name}</span><small>${line}</small>`),
      )
    }
    const plates = $('cars').querySelector('.plates')!
    for (const id of CAR_IDS) {
      const d = DESIGNS[id]
      plates.append(
        choice('car', id, id === save.car, d.number, `Number ${d.number}, ${d.name}. ${d.line}`),
      )
    }
    const levels = $('levels').querySelector('.row')!
    for (const l of LEVELS) levels.append(choice('level', l, l === save.level, l))
    this.roads()
    this.carLine()
    $('pick').addEventListener('change', (e) => this.changed(e.target as HTMLInputElement))
    $('pick').addEventListener('submit', (e) => {
      e.preventDefault()
      if (!this.loading) game.start()
    })
    this.accent()
  }

  private roads() {
    const { save } = this.game
    if (!this.routes.has(save.map)) {
      const [a, b] = PLACES[save.map].routes
      this.routes.set(save.map, [new Route(a), new Route(b)])
    }
    const box = document.createElement('div')
    box.className = 'roads'
    this.routes.get(save.map)!.forEach((r, k) => {
      const t = trace(r, 56, 110)
      const [x, y] = t.at(0)
      const best = save.best[`${save.map}/${r.def.id}`]
      const km = ((r.length - RUN_OFF - r.start) / 1000).toFixed(1)
      box.append(
        choice(
          'route',
          String(k),
          k === save.route,
          `<span><b>${r.def.name}</b><small>${r.def.line}</small><small>${km} km</small>${best ? `<small>Best ${formatTime(best.time)}, P${best.place}</small>` : ''}</span>
          <svg viewBox="0 0 56 110" aria-hidden="true"><path d="${t.path}"/><circle cx="${x}" cy="${y}" r="4"/></svg>`,
        ),
      )
    })
    $('routes').querySelector('.roads')?.remove()
    $('routes').append(box)
  }
  private carLine() {
    const d = DESIGNS[this.game.save.car]
    const p = $('car-line')
    p.innerHTML = `<b>${d.name}.</b> ${d.line}`
  }
  private accent() {
    document.documentElement.style.setProperty('--accent', LOOKS[this.game.save.map].accent)
  }

  private async changed(input: HTMLInputElement) {
    const { game } = this
    const { save } = game
    game.audio.unlock()
    game.audio.click()
    if (input.name === 'map') {
      save.map = input.value as MapId
      this.roads()
      this.accent()
      await this.travel()
      return
    }
    if (input.name === 'route') save.route = Number(input.value) as 0 | 1
    if (input.name === 'car') {
      save.car = input.value as CarId
      this.carLine()
    }
    if (input.name === 'level') save.level = input.value as Level
    if (this.loading) game.store()
    else game.stage()
  }

  /** Fades out, builds the chosen place, fades back in. */
  async travel(first = false) {
    const { game } = this
    const wanted = game.save.map
    const start = $<HTMLButtonElement>('start')
    this.loading = true
    start.disabled = true
    start.textContent = 'Building the road'
    game.covered = true
    const bar = (n: number) => {
      $('loading-bar').style.scale = `${n} 1`
    }
    bar(0)
    const box = $('loading')
    if (!first) {
      box.classList.add('part')
      while (!game.dark) await new Promise((r) => setTimeout(r, 16))
      box.hidden = false
    }
    // Waiting may have let a newer choice in. An old request must not cancel that one.
    if (game.save.map !== wanted) return
    const done = await game.loadMap(wanted, bar)
    // Another place was picked while this one was being built.
    if (!done || game.save.map !== wanted) return
    box.hidden = true
    game.covered = false
    this.loading = false
    start.disabled = false
    start.textContent = 'Start race'
  }

  /** The saved choices may have changed while racing. */
  refresh() {
    this.roads()
    this.accent()
    for (const i of $('pick').querySelectorAll<HTMLInputElement>('input')) {
      const s = this.game.save
      const now: Record<string, string> = {
        map: s.map,
        route: String(s.route),
        car: s.car,
        level: s.level,
      }
      i.checked = now[i.name] === i.value
    }
    this.carLine()
  }
}
