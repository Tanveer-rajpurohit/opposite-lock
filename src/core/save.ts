import { CAR_IDS, type CarId } from '../sim/car'
import { MAP_IDS, type MapId } from '../sim/places'
import { LEVELS, type Level } from '../sim/rival'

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

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** Takes only what makes sense from a stored save, and defaults for the rest. */
export function clean(raw: unknown): Save {
  const base = fresh()
  if (!isObject(raw)) return base
  const pick = <T>(v: unknown, list: readonly T[], or: T) => (list.includes(v as T) ? (v as T) : or)
  const flag = (v: unknown, or: boolean) => (typeof v === 'boolean' ? v : or)
  const s = isObject(raw.settings) ? raw.settings : {}
  const b = base.settings
  const best: Save['best'] = {}
  for (const [key, v] of Object.entries(isObject(raw.best) ? raw.best : {})) {
    if (!isObject(v) || typeof v.time !== 'number' || !(v.time > 0)) continue
    best[key] = {
      time: v.time,
      place: pick(v.place, [1, 2, 3, 4], 4),
      car: pick(v.car, CAR_IDS, base.car),
    }
  }
  return {
    settings: {
      volume: typeof s.volume === 'number' && s.volume >= 0 && s.volume <= 1 ? s.volume : b.volume,
      muted: flag(s.muted, b.muted),
      quality: pick(s.quality, ['auto', 'High', 'Medium', 'Low'], b.quality),
      units: pick(s.units, ['mph', 'km/h'], b.units),
      shake: flag(s.shake, b.shake),
    },
    map: pick(raw.map, MAP_IDS, base.map),
    route: pick(raw.route, [0, 1], base.route),
    car: pick(raw.car, CAR_IDS, base.car),
    level: pick(raw.level, LEVELS, base.level),
    camera: pick(raw.camera, [0, 1, 2], base.camera),
    best,
  }
}

/** Storage may be blocked or hold something odd; the game plays on regardless. */
export function loadSave(): Save {
  const base = fresh()
  try {
    return clean(JSON.parse(localStorage.getItem(KEY) ?? '{}'))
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
