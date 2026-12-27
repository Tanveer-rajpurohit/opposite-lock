import type { Save } from '../core/save'
import type { Game } from '../game'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

export function settings(game: Game, changed: () => void) {
  const box = $<HTMLDialogElement>('settings')
  const s = game.save.settings
  const row = (
    id: string,
    name: string,
    list: readonly (readonly [string, string])[],
    now: string,
  ) => {
    for (const [value, label] of list) {
      const l = document.createElement('label')
      const i = Object.assign(document.createElement('input'), {
        type: 'radio',
        name,
        value,
        checked: value === now,
      })
      l.append(i, label)
      $(id).querySelector('.row')!.append(l)
    }
  }
  row(
    'units',
    'units',
    [
      ['mph', 'mph'],
      ['km/h', 'km/h'],
    ],
    s.units,
  )
  row(
    'quality',
    'quality',
    [
      ['auto', 'Auto'],
      ['High', 'High'],
      ['Medium', 'Medium'],
      ['Low', 'Low'],
    ],
    s.quality,
  )
  const line = () => {
    $('quality-line').textContent =
      s.quality === 'auto'
        ? `Auto picks for you. Now: ${game.pipe.quality.name}.`
        : 'Lower is smoother on older computers.'
  }
  game.onQuality = line
  const sync = () => {
    $<HTMLInputElement>('volume').value = String(s.volume)
    $<HTMLInputElement>('muted').checked = s.muted
    $<HTMLInputElement>('shake').checked = s.shake
    line()
  }
  box.addEventListener('input', (e) => {
    const i = e.target as HTMLInputElement
    if (i.id === 'volume') {
      s.volume = Number(i.value)
      s.muted = false
      $<HTMLInputElement>('muted').checked = false
    }
    if (i.id === 'muted') s.muted = i.checked
    if (i.id === 'shake') s.shake = i.checked
    if (i.name === 'units') s.units = i.value as Save['settings']['units']
    if (i.name === 'quality') {
      s.quality = i.value as Save['settings']['quality']
      game.setQuality(s.quality)
      line()
    }
    game.audio.applyVolume()
    game.store()
    changed()
  })
  for (const b of document.querySelectorAll<HTMLElement>('[data-settings]')) {
    b.onclick = () => {
      sync()
      box.showModal()
    }
  }
}
