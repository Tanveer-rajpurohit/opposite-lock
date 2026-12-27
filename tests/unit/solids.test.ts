import { expect, it } from 'vitest'
import { MAP_IDS } from '../../src/sim/places'
import { inReach, shown } from '../../src/sim/scatter'
import { world } from './help'

it.each(MAP_IDS)('%s: everything solid is drawn at every quality', (map) => {
  const { land, solids, things } = world(map)
  for (const share of [1, 0.75, 0.5]) {
    const seen = new Set(
      shown(land, things.tree, share).map((k) => `${things.tree.x[k]},${things.tree.z[k]}`),
    )
    for (const k of shown(land, things.rock, 1)) seen.add(`${things.rock.x[k]},${things.rock.z[k]}`)
    for (let k = 0; k < solids.x.length; k++) {
      if (!seen.has(`${solids.x[k]},${solids.z[k]}`))
        throw Error(`unseen at ${solids.x[k]}, ${solids.z[k]}`)
    }
  }
  // Lower quality still has to save something.
  const far = [...things.tree.x.keys()].filter(
    (k) => !inReach(land, things.tree.x[k], things.tree.z[k]),
  )
  expect(shown(land, things.tree, 0.5).length).toBeLessThan(things.tree.count - far.length * 0.4)
})
