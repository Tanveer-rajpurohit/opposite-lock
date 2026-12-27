import { type Color, PerspectiveCamera, Scene, Vector3 } from 'three'
import { Audio } from './audio/audio'
import { type CarModel, CarView, loadCar, type Pose, pose } from './car/view'
import { Input } from './core/input'
import { clamp } from './core/math'
import { Pace } from './core/pace'
import { loadSave, record, type Save, writeSave } from './core/save'
import { Pipeline, QUALITY } from './render/pipeline'
import { Spray } from './render/spray'
import { groundShaders } from './render/surfaces'
import { Trails } from './render/trails'
import { U } from './render/uniforms'
import { CAR_IDS, type Car, type CarId, DT } from './sim/car'
import { Land } from './sim/land'
import { MAP_IDS, type MapId, PLACES } from './sim/places'
import { type Entry, Race } from './sim/race'
import { RacingLine } from './sim/rival'
import { Solids, scatter, type Things } from './sim/scatter'
import { Rig } from './view/camera'
import { LOOKS } from './world/looks'
import { Nature } from './world/nature'
import { Props } from './world/props'
import { Sky } from './world/sky'
import { bakeShader, Terrain } from './world/terrain'

export type Phase = 'loading' | 'menu' | 'grid' | 'race' | 'paused' | 'results'
interface World {
  map: MapId
  land: Land
  things: Things
  solids: Solids
  terrain: Terrain
  nature: Nature
  lines: [RacingLine?, RacingLine?]
}
/** Where each car's exhaust ends: metres left, up and behind the middle */
const PIPES: Record<CarId, readonly [number, number, number]> = {
  hatch: [-0.3, 0.27, 1.98],
  coupe: [0.36, 0.28, 2.12],
  mid: [0, 0.3, 1.92],
  saloon: [-0.42, 0.3, 2.18],
}
const nap = () => new Promise<void>((r) => setTimeout(r))

/** Joins the race, the picture, the sound and the controls. */
export class Game {
  readonly save: Save = loadSave()
  readonly pipe: Pipeline
  readonly input: Input
  readonly audio: Audio
  readonly camera = new PerspectiveCamera(50, 1, 0.25, 7000)
  readonly rig = new Rig()
  phase: Phase = 'loading'
  race: Race | null = null
  onPhase: (p: Phase) => void = () => {}
  onFrame: (dt: number) => void = () => {}
  onQuality: (name: string) => void = () => {}
  /** Milliseconds between frames, for measuring */
  readonly times: number[] = []
  newBest = false
  private world: World | null = null
  private props: Props | null = null
  private readonly scene = new Scene()
  private readonly casters = new Scene()
  private readonly sky = new Sky()
  private readonly spray: Spray
  private trails!: Trails
  private readonly views = new Map<CarId, CarView>()
  private readonly was = new Map<CarId, Pose>()
  private readonly gears = new Map<CarId, number>()
  private owed = 0
  private last = 0
  private running = true
  private before: Phase = 'menu'
  private resultsIn = 0
  private recorded = false
  private readonly pace = new Pace()
  private readonly step = new Vector3()
  private readonly seen = new Vector3()
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)')
  private fade = 1
  private loadId = 0

  constructor(canvas: HTMLCanvasElement) {
    this.pipe = new Pipeline(canvas)
    this.input = new Input(canvas)
    this.audio = new Audio(this.save.settings)
    this.spray = new Spray(this.pipe)
    this.scene.matrixWorldAutoUpdate = true
    this.scene.add(this.sky.mesh)
    for (const p of [...groundShaders(), bakeShader()]) {
      void p.warm(this.pipe.renderer, this.pipe.spray)
    }
    this.setQuality(this.save.settings.quality)
    addEventListener('resize', () => this.resize())
    document.addEventListener('visibilitychange', () => {
      this.audio.sleep(document.hidden)
      if (document.hidden) this.pause()
    })
    addEventListener('blur', () => this.pause())
    this.input.onAction = (a) => {
      if (a === 'pause') this.phase === 'paused' ? this.resume() : this.pause()
      if (a === 'mute') this.mute()
      if (this.phase !== 'race' && this.phase !== 'grid') return
      if (a === 'camera') this.nextCamera()
      if (a === 'reset' && this.phase === 'race' && this.race) this.race.putBack(this.race.player)
    }
  }

  setQuality(name: Save['settings']['quality']) {
    const q = QUALITY.find((k) => k.name === name) ?? QUALITY[this.guess()]
    this.applyQuality(q)
  }
  /** A first guess; the frame counter corrects it while driving. */
  private guess() {
    const small = Math.min(innerWidth, innerHeight) < 500
    return small ? 2 : 0
  }
  private applyQuality(q: (typeof QUALITY)[number]) {
    this.pipe.setQuality(q)
    this.spray.share = q.trees
    // Marks already made are kept, only drawn sharper or coarser.
    if (this.trails) this.trails.resize(q.trail)
    else this.trails = new Trails(q.trail, 150)
    if (this.world) {
      this.spray.setLook(LOOKS[this.world.map])
      // The new plants are made before the old ones go, so their shaders are still at hand.
      const old = this.world.nature
      this.detach(this.world)
      this.dress(this.world)
      old.dispose()
    }
    this.resize()
    this.pace.reset()
    this.onQuality(q.name)
  }
  resize() {
    this.pipe.resize()
    this.camera.aspect = innerWidth / innerHeight
    this.camera.updateProjectionMatrix()
  }

  async loadCars() {
    const list = await Promise.all(
      CAR_IDS.map(async (id) => [id, await loadCar(id)] as [CarId, CarModel]),
    )
    for (const [id, m] of list) {
      const v = new CarView(id, m)
      this.views.set(id, v)
      this.scene.add(v.root)
      this.casters.add(...v.cast.children)
    }
  }

  private detach(w: World) {
    this.scene.remove(w.nature.group)
    this.casters.remove(...w.nature.casters)
  }
  private dress(w: World) {
    w.nature = new Nature(
      this.pipe.renderer,
      w.land,
      w.things,
      LOOKS[w.map],
      this.pipe.quality.trees,
    )
    this.scene.add(w.nature.group)
    this.casters.add(...w.nature.casters)
  }

  /**
   * Builds a place from its seed. One at a time: a newer request waits for the one before it,
   * and anything that is no longer wanted gives up. True if this is still the wanted place.
   */
  async loadMap(map: MapId, progress: (n: number) => void = () => {}) {
    const mine = ++this.loadId
    const before = this.building
    let done = () => {}
    this.building = new Promise((r) => {
      done = r
    })
    try {
      await before
      if (mine !== this.loadId) return false
      return await this.build(map, mine, progress)
    } finally {
      done()
    }
  }
  private building: Promise<void> = Promise.resolve()

  private async build(map: MapId, mine: number, progress: (n: number) => void) {
    if (this.world?.map === map) return true
    const place = PLACES[map]
    const look = LOOKS[map]
    const land = await Land.make(place, (n) => progress(n * 0.55))
    if (mine !== this.loadId) return false
    if (this.world) {
      this.detach(this.world)
      this.world.nature.dispose()
      this.scene.remove(this.world.terrain.mesh)
      if (this.world.terrain.water) this.scene.remove(this.world.terrain.water)
      this.world.terrain.dispose()
      this.clearProps()
      this.world = null
    }
    const a = (look.sun.turn * Math.PI) / 180
    const e = (look.sun.up * Math.PI) / 180
    U.uSun.value.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e))
    const set = (c: Color, v: readonly number[]) => c.setRGB(v[0], v[1], v[2])
    set(U.uSunCol.value, look.sun.colour)
    set(U.uZenith.value, look.zenith)
    set(U.uHorizon.value, look.horizon)
    set(U.uGlow.value, look.glow)
    set(U.uBounce.value, look.bounce)
    U.uCloud.value.set(...look.clouds)
    U.uStars.value = look.stars
    U.uWet.value = look.wet
    this.sky.light(this.pipe.renderer)
    this.pipe.setLook(look)
    this.spray.setLook(look)
    progress(0.65)
    await nap()
    const things = scatter(land, map)
    progress(0.75)
    await nap()
    const terrain = new Terrain(
      this.pipe.renderer,
      land,
      things,
      look,
      MAP_IDS.indexOf(map),
      this.pipe.quality.ground,
    )
    progress(0.85)
    await nap()
    const world: World = {
      map,
      land,
      things,
      solids: new Solids(land, things, map),
      terrain,
      nature: null as unknown as Nature,
      lines: [],
    }
    this.dress(world)
    this.world = world
    this.scene.add(terrain.mesh)
    if (terrain.water) this.scene.add(terrain.water)
    for (const v of this.views.values()) v.setLook(look)
    this.stage()
    progress(0.9)
    await this.pipe.warm(this.scene, this.casters, this.spray.scene, this.camera)
    progress(1)
    await nap()
    return mine === this.loadId
  }

  private clearProps() {
    if (!this.props) return
    this.scene.remove(this.props.group)
    this.casters.remove(this.props.cast)
    this.props.dispose()
    this.props = null
  }

  /** Lines the cars up for the chosen route, car and level. */
  stage() {
    const w = this.world
    if (!w || w.map !== this.save.map) return
    const { route: k, car, level } = this.save
    const route = w.land.routes[k]
    this.clearProps()
    this.props = new Props(w.land, route, LOOKS[w.map], LOOKS[w.map].accent)
    this.scene.add(this.props.group)
    this.casters.add(this.props.cast)
    w.terrain.uniforms.uHalf.value = route.half
    w.lines[k] ??= new RacingLine(route, PLACES[w.map])
    this.race = new Race(w.land, PLACES[w.map], route, w.solids, car, level, w.lines[k])
    this.race.onReset = (e) => this.wasReset(e)
    this.trails.clear()
    this.spray.clear()
    for (const e of this.race.entries) {
      const v = this.views.get(e.car.id)
      if (v) v.dirt = 0.22
      this.was.set(e.car.id, pose(e.car))
    }
    // Let the springs settle before anyone looks.
    this.rig.snap(this.race.player.car)
    this.pipe.cut()
    this.owed = 0
    this.newBest = this.recorded = false
    this.resultsIn = 0
    this.store()
  }
  store() {
    writeSave(this.save)
  }

  private setPhase(p: Phase) {
    this.phase = p
    this.input.active = p === 'race' || p === 'grid'
    if (!this.input.active) this.input.release()
    this.pace.reset()
    this.onPhase(p)
  }
  menu() {
    this.stage()
    this.setPhase('menu')
  }
  start() {
    this.audio.unlock()
    this.stage()
    this.setPhase('grid')
  }
  pause() {
    if (this.phase !== 'race' && this.phase !== 'grid') return
    this.before = this.phase
    this.setPhase('paused')
  }
  resume() {
    if (this.phase === 'paused') this.setPhase(this.before)
  }
  mute() {
    this.save.settings.muted = !this.save.settings.muted
    this.audio.applyVolume()
    this.store()
  }
  nextCamera() {
    this.save.camera = ((this.save.camera + 1) % 3) as 0 | 1 | 2
    if (this.race) this.rig.snap(this.race.player.car)
    this.pipe.cut()
    this.store()
  }
  private wasReset(e: Entry) {
    const k = this.race!.entries.indexOf(e)
    for (let w = 0; w < 4; w++) this.trails.lift(k * 4 + w)
    this.was.set(e.car.id, pose(e.car))
    if (e === this.race!.player) {
      this.rig.snap(e.car)
      this.pipe.cut()
    }
  }

  run() {
    this.last = performance.now()
    const loop = (now: number) => {
      if (!this.running) return
      requestAnimationFrame(loop)
      const dt = (now - this.last) / 1000
      this.last = now
      this.times.push(dt * 1000)
      if (this.times.length > 600) this.times.shift()
      this.frame(Math.min(dt, 0.1))
      if (this.phase === 'race' && this.save.settings.quality === 'auto' && this.pace.tooSlow(dt)) {
        const at = QUALITY.indexOf(this.pipe.quality)
        if (at < QUALITY.length - 1) this.applyQuality(QUALITY[at + 1])
      }
    }
    requestAnimationFrame(loop)
  }
  halt() {
    this.running = false
    this.audio.sleep(true)
  }

  private frame(dt: number) {
    const { race, world } = this
    if (!this.input.active) this.input.readMenu()
    if (!race || !world) return
    const moving = this.phase === 'race' || this.phase === 'grid' || this.phase === 'results'
    const me = race.player
    if (this.phase !== 'paused') U.uTime.value += dt
    if (moving) {
      this.input.read(dt, me.car.speed)
      this.owed += dt
      while (this.owed >= DT) {
        this.owed -= DT
        for (const e of race.entries) Object.assign(this.was.get(e.car.id)!, pose(e.car))
        race.step(this.input.controls)
        this.marks(DT)
      }
      if (this.phase === 'grid' && race.phase === 'racing') this.setPhase('race')
      if (this.phase === 'race' && race.phase === 'finished') {
        // Kept the moment the line is crossed, whatever the player does next.
        if (!this.recorded) {
          this.recorded = true
          const key = `${this.save.map}/${race.route.def.id}`
          this.newBest = record(this.save, key, me.time, me.place, me.car.id)
          this.store()
        }
        this.resultsIn += dt
        if (this.resultsIn >= 1.6) this.setPhase('results')
      }
    }
    this.draw(dt, moving)
    this.sound()
    this.onFrame(dt)
  }

  /** Ruts, spray and dirt from every wheel. */
  private marks(dt: number) {
    const race = this.race!
    const eye = this.camera.position
    const look = LOOKS[this.world!.map]
    const snowy = look.dirt.snow
    race.entries.forEach((e, n) => {
      const { car } = e
      const v = this.views.get(car.id)!
      const near = Math.hypot(car.x - eye.x, car.z - eye.z)
      const s = Math.sin(car.yaw)
      const c = Math.cos(car.yaw)
      const wild = clamp(car.slide / 9 + car.spin * 0.8, 0, 1)
      v.dirt = clamp(
        v.dirt + dt * look.dirt.rate * (car.speed / 40) * (0.011 + wild * 0.02 + car.draft * 0.02),
        0,
        0.95,
      )
      const hard = car.landed || car.knock
      if (e === race.player && hard > 1.5) {
        this.rig.bump(hard * 0.07)
        this.audio.thud(clamp(hard / 10, 0.1, 1), car.landed > car.knock)
      }
      for (let k = 0; k < 4; k++) {
        const w = car.wheels[k]
        const id = n * 4 + k
        if (w.load < 0.05) {
          this.trails.lift(id)
          continue
        }
        const [x, z] = car.point(k % 2 ? -0.78 : 0.78, k < 2 ? 1.27 : -1.23)
        const dig = k > 1 ? wild : car.slide / 12
        this.trails.press(
          id,
          x,
          z,
          clamp(0.55 + dig * 0.6, 0, 1),
          clamp(0.25 + dig, 0, 1),
          0.11 + clamp(car.slide * 0.012, 0, 0.12),
        )
        // Marks are kept however far away the car is; spray is only for what can be seen.
        if (near > 170) continue
        // How much is thrown up depends on speed, sliding and what lies underneath.
        const loose = w.onRoad ? 0.45 : 1.25
        const wetRoad = look.puddles > 0 && w.onRoad ? 0.9 : 1
        const rate =
          (k > 1 ? 1 : 0.35) *
          loose *
          wetRoad *
          (car.speed * 0.55 + car.slide * 5 + car.spin * 16) *
          (near < 60 ? 1 : 0.4)
        if (Math.random() < rate * dt * 1.15) {
          const lift = 0.5 + Math.random() * 1.1 + wild * 1.1
          const side = (Math.random() - 0.5) * 1.5
          this.step.set(x - s * 0.2, w.ground + 0.1, z - c * 0.2)
          this.spray.add(
            this.step,
            car.vx * 0.34 + c * side + (car.vx * c - car.vz * s) * c * 0.3,
            lift,
            car.vz * 0.34 - s * side,
            0.55 + Math.random() * 0.75 + snowy * 0.35,
            0.22,
            1.2 + car.speed * 0.028 + wild * 1.1,
            false,
          )
        }
        if (wild + (w.onRoad ? 0 : 0.35) > 0.3 && Math.random() < rate * dt * 0.8 && near < 45) {
          this.step.set(x, w.ground + 0.08, z)
          const kick = 2 + Math.random() * 3.5
          this.spray.add(
            this.step,
            car.vx * 0.45 - s * kick * car.spin + (Math.random() - 0.5) * 3,
            1.4 + Math.random() * 2.8,
            car.vz * 0.45 - c * kick * car.spin + (Math.random() - 0.5) * 3,
            0.5 + Math.random() * 0.45,
            0.03 + Math.random() * 0.05,
            0.03,
            true,
          )
        }
      }
      if (car.landed > 2 && near < 170) {
        for (let k = 0; k < 14; k++) {
          this.step.set(
            car.x + (Math.random() - 0.5) * 2,
            car.y - 0.35,
            car.z + (Math.random() - 0.5) * 2,
          )
          this.spray.add(
            this.step,
            car.vx * 0.5 + (Math.random() - 0.5) * 5,
            1 + Math.random() * 1.6,
            car.vz * 0.5 + (Math.random() - 0.5) * 5,
            0.8 + Math.random() * 0.6,
            0.4,
            2.4,
            false,
          )
        }
      }
      if (near < 70) this.fumes(car, s, c, dt)
      car.landed = car.knock = 0
    })
  }

  /** Breath from the exhaust: thick when pulling away, a pop on every gear change. */
  private fumes(car: Car, s: number, c: number, dt: number) {
    const was = this.gears.get(car.id) ?? 1
    this.gears.set(car.id, car.gear)
    const pop = car.gear > was && car.throttle > 0.5
    const slow = clamp(1 - car.speed / 22, 0, 1)
    const count = pop ? 5 : Math.random() < (4 + car.throttle * 26 * slow) * dt ? 1 : 0
    const [side, height, back] = PIPES[car.id]
    for (let k = 0; k < count; k++) {
      this.step.set(car.x + c * side - s * back, car.y - 0.5 + height, car.z - s * side - c * back)
      const push = 1.2 + Math.random() * 1.6 + (pop ? 2.5 : 0)
      this.spray.add(
        this.step,
        car.vx * 0.55 - s * push + (Math.random() - 0.5) * 0.5,
        0.25 + Math.random() * 0.4,
        car.vz * 0.55 - c * push + (Math.random() - 0.5) * 0.5,
        0.35 + Math.random() * 0.4 + slow * 0.5,
        0.07,
        0.45 + slow * 0.5,
        false,
      )
    }
  }

  private draw(dt: number, moving: boolean) {
    const race = this.race!
    const w = this.world!
    const t = moving ? this.owed / DT : 1
    race.entries.forEach((e, k) => {
      const v = this.views.get(e.car.id)!
      const blink = e.reset < 1.4 && Math.floor(e.reset * 9) % 2 === 0
      v.update(e.car, this.was.get(e.car.id)!, t, moving ? dt : 0, blink)
      const p = v.root.position
      U.uCars.value[k].set(
        p.x,
        p.z,
        e.car.yaw,
        clamp(1.35 - (p.y - w.land.height(p.x, p.z)) * 0.8, 0, 1),
      )
    })
    const me = race.player.car
    const view = this.views.get(me.id)!
    const p = view.root.position
    if (this.phase === 'menu' || this.phase === 'loading') {
      this.rig.showroom(this.camera, me, w.land, dt, this.still.matches, innerWidth > innerHeight)
    } else if (this.phase !== 'paused') {
      const a = this.was.get(me.id)!
      this.rig.follow(
        this.camera,
        me,
        {
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: a.yaw + Math.atan2(Math.sin(me.yaw - a.yaw), Math.cos(me.yaw - a.yaw)) * t,
          pitch: me.pitch,
          roll: me.roll,
        },
        this.phase === 'results' ? 1 : this.save.camera,
        w.land,
        dt,
        this.save.settings.shake && !this.still.matches,
      )
    }
    const cam = this.camera
    cam.updateMatrixWorld()
    this.step.copy(cam.position).sub(this.seen).divideScalar(Math.max(dt, 1e-3))
    if (this.step.length() > 120 || !moving) this.step.set(0, 0, 0)
    this.seen.copy(cam.position)
    this.spray.update(this.step)
    U.uCam.value.copy(cam.position)
    const night = LOOKS[w.map].lamps
    U.uLamp.value = night * 9
    if (night) {
      const f = Math.cos(me.pitch)
      U.uLampDir.value
        .set(Math.sin(me.yaw) * f, Math.sin(me.pitch) - 0.045, Math.cos(me.yaw) * f)
        .normalize()
      U.uLampPos.value.set(p.x + Math.sin(me.yaw) * 1.7, p.y + 0.25, p.z + Math.cos(me.yaw) * 1.7)
    }
    w.nature.update(cam.position.x, cam.position.z)
    cam.getWorldDirection(this.step)
    this.trails.render(
      this.pipe.renderer,
      cam.position.x + this.step.x * 55,
      cam.position.z + this.step.z * 55,
    )
    // Longer smear on slow frames would look like a fault, so tie it to a 60th of a second.
    this.pipe.blur.value =
      this.still.matches || !moving ? 0 : clamp(0.42 / 60 / Math.max(dt, 1 / 240), 0.1, 1.6)
    this.pipe.film.uRush.value = clamp((me.speed - 35) / 25, 0, 1)
    U.uRush.value = clamp((me.speed - 6) / 18, 0, 1) * (moving ? 1 : 0)
    this.fade = clamp(this.fade + (this.covered ? dt : -dt) * 3.2, 0, 1)
    this.pipe.film.uFade.value = this.fade
    // The road under the car, not the car itself, so puddles stay still during a jump.
    const mirror = LOOKS[w.map].mirror ? w.land.height(p.x, p.z) : null
    U.uMirrorY.value = mirror ?? 0
    this.pipe.render(this.scene, this.casters, this.spray.scene, cam, mirror, () =>
      this.hideForMirror(),
    )
  }
  /** While true the picture stays dark, to hide a change of place. */
  covered = true
  get dark() {
    return this.fade >= 1
  }

  private hideForMirror() {
    const w = this.world!
    const list = [w.terrain.water, ...w.nature.small].filter((m) => m?.visible)
    for (const m of list) m!.visible = false
    return () => {
      for (const m of list) m!.visible = true
    }
  }

  private sound() {
    const race = this.race!
    const { car } = race.player
    const driving = this.phase === 'race' || this.phase === 'grid'
    const others = race.entries
      .filter((e) => e.rival)
      .map((e) => ({ d: Math.hypot(e.car.x - car.x, e.car.z - car.z), revs: e.car.revs }))
      .sort((a, b) => a.d - b.d)
    this.audio.update({
      on: driving,
      revs: car.revs,
      load: car.throttle,
      gear: car.gear,
      speed: car.speed,
      slide: clamp(car.slide / 9 + car.spin * 0.5, 0, 1),
      road: car.wheels[2].onRoad,
      air: car.airborne > 0.08,
      map: this.save.map,
      rival: others[0],
      inside: this.save.camera === 2,
    })
  }
}
