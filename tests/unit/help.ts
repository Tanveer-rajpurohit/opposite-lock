import { Land } from '../../src/sim/land'
import { type MapId, PLACES } from '../../src/sim/places'
import { Solids, scatter } from '../../src/sim/scatter'

const kept = new Map<MapId, { land: Land; solids: Solids; things: ReturnType<typeof scatter> }>()
export function world(map: MapId) {
  if (!kept.has(map)) {
    const land = Land.now(PLACES[map])
    const things = scatter(land, map)
    kept.set(map, { land, things, solids: new Solids(land, things, map) })
  }
  return { ...kept.get(map)!, place: PLACES[map] }
}
