import type { CarId } from '../sim/car'
import type { MapId } from '../sim/places'
import type { Level } from '../sim/rival'

export interface Settings {
  volume: number
  muted: boolean
  quality: 'auto' | 'High' | 'Medium' | 'Low'
  units: 'mph' | 'km/h'
  shake: boolean
}
export interface Save {
  settings: Settings
  map: MapId
  route: 0 | 1
  car: CarId
  level: Level
  camera: 0 | 1 | 2
  /** Best time and finishing place, by map and route */
  best: Record<string, { time: number; place: number; car: CarId }>
}
const KEY = 'opposite-lock'
const fresh = (): Save => ({
  settings: { volume: 0.7, muted: false, quality: 'auto', units: 'mph', shake: true },
  map: 'whitepine',
  route: 0,
  car: 'hatch',
  level: 'Medium',
  camera: 0,
  best: {},
})

/** Storage may be blocked or hold something odd; the game plays on regardless. */
export function loadSave(): Save {
  const base = fresh()
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Save>
    return {
      ...base,
      ...raw,
      settings: { ...base.settings, ...raw.settings },
      best: { ...raw.best },
    }
  } catch {
    return base
  }
}
export function writeSave(s: Save) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // Nothing useful to do: this visit simply is not remembered.
  }
}
/** Keeps a finish if it beats what was there. Returns whether the time is a new best. */
export function record(s: Save, key: string, time: number, place: number, car: CarId) {
  const old = s.best[key]
  const better = !old || time < old.time
  s.best[key] = {
    time: better ? time : old.time,
    car: better ? car : old.car,
    place: Math.min(place, old?.place ?? 9),
  }
  return better
}
