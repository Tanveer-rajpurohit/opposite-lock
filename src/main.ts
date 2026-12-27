import './style.css'
import { DESIGNS } from './car/view'
import { Game, type Phase } from './game'
import { PLACES } from './sim/places'
import { formatTime } from './sim/race'
import { Hud } from './ui/hud'
import { Menu } from './ui/menu'
import { settings } from './ui/settings'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const PAGES = ['menu', 'paused', 'results'] as const

function broken(title: string, text: string) {
  for (const id of ['loading', 'hud', 'touch', ...PAGES]) $(id).hidden = true
  $<HTMLDialogElement>('settings').close()
  $('broken').hidden = false
  $('broken-title').textContent = title
  $('broken-text').textContent = text
  $('reload').focus()
}
$('reload').onclick = () => location.reload()

/** Filled in again as each rival crosses the line. */
function timeCard(game: Game) {
  const race = game.race!
  const rows = [...race.entries].sort((a, b) => a.place - b.place)
  $('card').replaceChildren(
    ...rows.map((e) => {
      const d = DESIGNS[e.car.id]
      const tr = document.createElement('tr')
      if (!e.rival) tr.className = 'me'
      const cell = (text: string) => {
        const td = document.createElement('td')
        td.textContent = text
        tr.append(td)
        return td
      }
      cell(String(e.place))
      const plate = document.createElement('i')
      plate.textContent = d.number
      cell('').append(plate, e.rival ? d.name : 'You')
      cell(e.time ? formatTime(e.time) : 'Still driving')
      return tr
    }),
  )
}

function results(game: Game) {
  const race = game.race!
  const { place, time } = race.player
  $('results-title').textContent = ['You won', 'Second place', 'Third place', 'Last place'][
    place - 1
  ]
  $('results-line').textContent = game.newBest
    ? `${formatTime(time)}. Your best on this road.`
    : `${formatTime(time)} on ${race.route.def.name}.`
  timeCard(game)
  const other = PLACES[game.save.map].routes[game.save.route ? 0 : 1]
  $('next').textContent = `Try ${other.name}`
}

/** The game, or nothing if this browser cannot draw it. */
function start() {
  try {
    const game = new Game($<HTMLCanvasElement>('view'))
    const gl = game.pipe.renderer.getContext()
    return gl.getExtension('EXT_color_buffer_float') ? game : null
  } catch {
    return null
  }
}

async function boot() {
  const game = start()
  if (!game) {
    broken(
      'No 3D here',
      'This browser cannot draw the game. Try a current version of Chrome, Edge, Firefox or Safari, with hardware acceleration switched on.',
    )
    return
  }
  Object.assign(window, { game })
  $('view').addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    game.halt()
    broken(
      'The picture was lost',
      'The graphics card stopped answering. Reload to carry on. Your best times are safe.',
    )
  })
  // The number panels are painted with the game's own typeface.
  await Promise.all([document.fonts.load('700 200px Barlow'), game.loadCars()])
  const hud = new Hud(game)
  const menu = new Menu(game)
  settings(game, () => hud.update(0))

  const device = () => {
    document.body.classList.toggle('touching', game.input.usingTouch)
    $('touch').hidden = !(game.input.usingTouch && (game.phase === 'race' || game.phase === 'grid'))
  }
  game.input.onDevice = device
  let was: Phase = 'loading'
  /** Cars that have finished */
  let home = 0
  game.onPhase = (p) => {
    $('menu').hidden = p !== 'menu'
    $('paused').hidden = p !== 'paused'
    $('results').hidden = p !== 'results'
    $('hud').hidden = p !== 'race' && p !== 'grid' && p !== 'paused'
    hud.update(0)
    if (p === 'menu' && was !== 'loading') menu.refresh()
    if (p === 'results') results(game)
    if (p !== 'grid' && p !== 'race') {
      const first = { menu: 'start', paused: 'resume', results: 'rematch', loading: 'start' }[p]
      $(first).focus({ preventScroll: true })
    } else (document.activeElement as HTMLElement | null)?.blur()
    device()
    was = p
  }
  game.onFrame = (dt) => {
    if (game.phase !== 'menu') hud.update(dt)
    if (game.phase === 'results') {
      const now = game.race!.entries.filter((e) => e.time).length
      if (now !== home) timeCard(game)
      home = now
    }
    if (game.phase === 'race' && game.race!.clock > 4) $('t-hint').style.opacity = '0'
  }

  $('resume').onclick = () => game.resume()
  $('again').onclick = $('rematch').onclick = () => game.start()
  $('p-reset').onclick = () => {
    game.resume()
    if (game.phase === 'race') game.race!.putBack(game.race!.player)
  }
  $('p-camera').onclick = () => {
    game.nextCamera()
    game.resume()
  }
  $('quit').onclick = $('home').onclick = () => game.menu()
  $('next').onclick = () => {
    game.save.route = game.save.route ? 0 : 1
    game.start()
  }
  $('t-pause').onclick = () => game.pause()
  for (const b of document.querySelectorAll<HTMLElement>('[data-hold]')) {
    const name = b.dataset.hold!
    b.addEventListener('pointerdown', (e) => {
      b.setPointerCapture(e.pointerId)
      game.input.press(name, true)
    })
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      b.addEventListener(end, () => game.input.press(name, false))
    }
    b.addEventListener('contextmenu', (e) => e.preventDefault())
  }
  // Gamepad on menus: move the focus through whatever is open.
  game.input.onMenu = (move) => {
    const open = document.querySelector('dialog[open]') ?? PAGES.map($).find((e) => !e.hidden)
    if (!open) return
    const list = [...open.querySelectorAll<HTMLElement>('button:not(:disabled), input')]
    const now = list.indexOf(document.activeElement as HTMLElement)
    if (move === 0) list[now]?.click()
    else list[(now + move + list.length) % list.length]?.focus()
  }

  await menu.travel(true)
  game.run()
  game.menu()
}
boot().catch((e) => {
  console.error(e)
  broken(
    'The game could not start',
    'Something needed for the game did not load. Check your connection and reload.',
  )
})
