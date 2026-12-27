import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NoColorSpace,
  Object3D,
  ShaderMaterial,
  SRGBColorSpace,
  type Texture,
  Vector3,
} from 'three'
import { damp } from '../core/math'
import { LIGHT, NOISE, SHADOW, SKY } from '../render/glsl'
import { U } from '../render/uniforms'
import { type Car, type CarId, RIDE, SAG, WHEEL_R, WHEELS } from '../sim/car'
import type { Look } from '../world/looks'
import { HEIGHT, HILLSHADE } from '../world/terrain'

export interface Design {
  number: string
  name: string
  line: string
  paint: string
  second: string
  /** Stripe pattern drawn in the shader */
  livery: number
  rim: string
  flap: string
}
export const DESIGNS: Record<CarId, Design> = {
  hatch: {
    number: '56',
    name: 'Hatch',
    line: 'Balanced and easy to trust.',
    paint: '#ee5a0c',
    second: '#8f1f05',
    livery: 0,
    rim: '#d9d9d4',
    flap: '#c9ccd0',
  },
  coupe: {
    number: '12',
    name: 'Coupe',
    line: 'Fastest on a straight. Slides wide.',
    paint: '#e4e8ea',
    second: '#0c3f8f',
    livery: 1,
    rim: '#e8e6df',
    flap: '#10418f',
  },
  mid: {
    number: '31',
    name: 'Wedge',
    line: 'Quick off the line, sharp to turn.',
    paint: '#0c5a2c',
    second: '#e9dfc4',
    livery: 2,
    rim: '#c9a24a',
    flap: '#141516',
  },
  saloon: {
    number: '88',
    name: 'Saloon',
    line: 'Most grip, and happy off the road.',
    paint: '#e09a05',
    second: '#1a1a1c',
    livery: 3,
    rim: '#3a3b3e',
    flap: '#b3200e',
  },
}

const VERT = /* glsl */ `
attribute vec4 extra;
varying vec3 vPos, vNor, vObj, vObjN;
varying vec2 vUv;
varying float vAo;
flat varying int vMat;
void main() {
  vMat = int(extra.x + .5);
  vAo = extra.y / 255.;
  vUv = extra.zw / 255.;
  vObj = position; vObjN = normal;
  vec4 p = modelMatrix * vec4(position, 1.);
  vPos = p.xyz;
  vNor = mat3(modelMatrix) * normal;
  gl_Position = projectionMatrix * viewMatrix * p;
}`
const FRAG = /* glsl */ `
precision highp float;
varying vec3 vPos, vNor, vObj, vObjN;
varying vec2 vUv;
varying float vAo;
flat varying int vMat;
uniform vec3 uCam, uPaint, uSecond, uRim, uFlap, uDirtCol;
uniform vec4 uClip;
uniform sampler2D uDecal;
uniform float uDirt, uSnowy, uBrake, uNight, uLivery, uWheel, uBlink, uWater;
${NOISE}
${SKY}
${SHADOW}
${LIGHT}
${HEIGHT}
${HILLSHADE}
vec3 paintAt(vec3 p) {
  float t = 0.;
  if (uLivery < .5) t = smoothstep(.004, -.004, abs(p.y - .47 - p.z * .02) - .012) + step(p.y, .43) * step(abs(p.z), 3.);
  else if (uLivery < 1.5) {
    // Three slanted blue bands over the tail, one along the sill
    float d = p.z + p.y * .75 + .82;
    t = smoothstep(.004, -.004, abs(d) - .17) + smoothstep(.004, -.004, abs(d + .3) - .06) + smoothstep(.004, -.004, abs(d + .45) - .03);
    t = max(t, smoothstep(.396, .39, p.y));
  } else if (uLivery < 2.5) {
    // Cream bands over the nose and roof
    t = smoothstep(.004, -.004, abs(abs(p.x) - .17) - .075) * step(.6, vObjN.y + step(1.45, p.z));
    t = max(t, smoothstep(.004, -.004, abs(p.y - .5 - max(-p.z, 0.) * .04) - .022));
  } else t = step(p.y, .345) + smoothstep(.004, -.004, abs(p.y - .56) - .02) * step(abs(vObjN.y), .6) + step(.5, vObjN.y) * step(.45, p.z) * step(p.y, 1.);
  return mix(uPaint, uSecond, clamp(t, 0., 1.));
}
void main() {
  if (dot(vec4(vPos, 1.), uClip) < 0.) discard;
  if (uBlink > .5 && ign(gl_FragCoord.xy) > .55) discard;
  vec3 n = normalize(vNor), v = normalize(uCam - vPos);
  if (!gl_FrontFacing && vMat != 2) n = -n;
  float dist = distance(vPos, uCam);
  Surf s;
  s.metal = 0.; s.rough = .5; s.thin = 0.; s.through = vec3(1); s.albedo = vec3(.02); s.ao = vAo;
  float coat = 0.;
  vec3 glow = vec3(0);
  if (vMat == 0 || vMat == 14) { s.albedo = vMat == 0 ? paintAt(vObj) : vec3(.42, .03, .012); s.rough = .42; coat = 1.; }
  else if (vMat == 1) { s.albedo = vec3(.022, .022, .024); s.rough = .52 + .15 * vnoise3(vObj * 240.); }
  else if (vMat == 2) { s.albedo = vec3(.006, .008, .009); s.rough = .05; coat = .6; }
  else if (vMat == 3) {
    // Lens: small ridges catch the light even when it is off
    float rib = abs(fract(vObj.x * 62.) - .5) * 2.;
    s.albedo = vec3(.36, .008, .006) * (.6 + .5 * rib); s.rough = .16; coat = 1.;
    glow = vec3(1., .035, .012) * (.28 + uNight * .7 + uBrake * 7.5) * (.45 + .75 * rib) * step(vObj.z, 0.);
    if (uWheel > .5 || vObj.y < .5) { glow = vec3(0); s.rough = .5; }
  } else if (vMat == 4) {
    float rib = abs(fract(vObj.x * 46.) - .5) * 2.;
    s.albedo = vec3(.62, .65, .68) * (.55 + .45 * rib); s.rough = .1; coat = 1.;
    if (vObj.z > 0.) glow = vec3(1., .88, .68) * uNight * 16. * (.5 + rib);
  } else if (vMat == 5) { s.albedo = vec3(.85, .24, .015); s.rough = .16; coat = 1.; glow = vec3(1., .35, .03) * (.12 + uNight * .4); }
  else if (vMat == 6) { s.albedo = vec3(.62, .62, .64); s.metal = 1.; s.rough = .24; }
  else if (vMat == 7) { s.albedo = vec3(.017); s.rough = .86; }
  else if (vMat == 8) { s.albedo = uRim; s.metal = .35; s.rough = .34; coat = .5; }
  else if (vMat == 9) { s.albedo = pow(texture2D(uDecal, vUv).rgb, vec3(2.2)); s.rough = .4; coat = .7; }
  else if (vMat == 10) { s.albedo = vec3(.006); s.rough = .9; }
  else if (vMat == 11) { s.albedo = uFlap; s.rough = .62; s.thin = .3; }
  else if (vMat == 12) { s.albedo = vec3(.4); s.metal = 1.; s.rough = .35; }
  else { s.albedo = vec3(.012); s.rough = .42; }

  // --- Dirt and snow: thrown up from below and packed onto the back ---
  vec3 q = vObj;
  float big = vnoise3(q * 3.1 + 7.) * .55 + vnoise3(q * 8.3) * .3 + vnoise3(q * 21.) * .15;
  float small = vnoise3(q * 54.) * .6 + vnoise3(q * 120.) * .4;
  float where_;
  if (uWheel > .5) where_ = .62 - smoothstep(.2, .31, length(q.yz)) * .12;
  else {
    float low = smoothstep(1.02, .22, q.y);
    float back = smoothstep(-1.55, -1.85, q.z) * smoothstep(1.02, .7, q.y);
    float behind = max(smoothstep(.55, .0, abs(q.z - .72)), smoothstep(.45, .0, abs(q.z + 1.72))) * smoothstep(.85, .4, q.y);
    float top = smoothstep(.75, .98, vObjN.y) * uSnowy * .34;
    where_ = low * .4 + back * .66 + behind * .32 + top + (1. - vAo) * .3;
    if (vMat == 11) where_ += .5;
    if (vMat == 2) where_ = where_ * .5 + back * .0 + (1. - smoothstep(.0, .2, min(vUv.y, min(vUv.x, 1. - vUv.x)))) * .3 * uSnowy;
  }
  float d = where_ * uDirt * 1.25 + (big - .5) * .95 * smoothstep(0., .25, uDirt);
  float cover = smoothstep(.4, .52, d + (small - .5) * .16);
  float film = smoothstep(.12, .6, d) * .3 * uDirt;
  if (vMat == 3 || vMat == 4 || vMat == 5) { cover *= .32; film *= .4; }
  if (vMat == 9) { cover *= .55; }
  if (vMat == 10) cover *= .5;
  vec3 dirt = uDirtCol * (.82 + .3 * small);
  s.albedo = mix(s.albedo, dirt, max(film, cover));
  s.rough = mix(s.rough, .82, max(film, cover));
  s.metal *= 1. - cover;
  s.thin = max(s.thin, cover * uSnowy * .6);
  s.through = mix(s.through, vec3(.75, .87, 1.), cover * uSnowy);
  coat *= 1. - max(cover, film * 1.4);
  glow *= 1. - cover * .85;
  if (cover > .02 && dist < 30.) {
    // Packed snow has thickness, so its edges catch the light.
    float e = .012;
    vec3 g = vec3(vnoise3((q + vec3(e, 0, 0)) * 8.3), vnoise3((q + vec3(0, e, 0)) * 8.3), vnoise3((q + vec3(0, 0, e)) * 8.3)) - vnoise3(q * 8.3);
    vec3 g2 = vec3(vnoise3((q + vec3(.003, 0, 0)) * 54.), vnoise3((q + vec3(0, .003, 0)) * 54.), vnoise3((q + vec3(0, 0, .003)) * 54.)) - vnoise3(q * 54.);
    n = normalize(n - (g * 1.6 + g2 * .9) * cover);
  }
  s.n = n;
  float sun = hillLight(vPos.xz, vPos.y - heightAt(vPos.xz));
  if (sun > 0.) sun *= sunShadow(vPos, gl_FrontFacing ? normalize(vNor) : -normalize(vNor), dist, ign(gl_FragCoord.xy), 12);
  s.ao *= mix(.6, 1., smoothstep(.1, .7, vPos.y - heightAt(vPos.xz)));
  vec3 c = shade(s, vPos, v, sun);
  if (coat > 0.) {
    // Clear lacquer over the paint: a second, mirror-sharp layer.
    float f = .04 + .96 * pow(1. - max(dot(n, v), 0.), 5.);
    vec3 r = reflect(-v, n);
    float seen = smoothstep(.12, .75, vAo) * mix(1., .35 + .65 * sun, smoothstep(.2, -.2, r.y));
    c = mix(c, envAt(r, .003) * seen * 1.15, f * coat * (vMat == 2 ? 1.5 : 1.));
    c += uSunCol * sun * coat * (ggx(n, v, uSun, .09) * .05 + ggx(n, v, uSun, .22) * .02);
  }
  gl_FragColor = vec4(max(c, 0.) + glow, 0.);
}`
const CAST_V = /* glsl */ `void main() { gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.); }`
const CAST_F = /* glsl */ `void main() { gl_FragColor = vec4(1.); }`

export interface CarModel {
  body: BufferGeometry
  wheel: BufferGeometry
}

/** Reads the packed files written by blender/build_cars.py. */
export async function loadCar(id: CarId): Promise<CarModel> {
  const res = await fetch(`${import.meta.env.BASE_URL}models/${id}.car`)
  if (!res.ok) throw new Error(`Car ${id} could not be loaded (${res.status})`)
  const raw = await res.arrayBuffer()
  const view = new DataView(raw)
  if (view.getUint32(0, false) !== 0x4f4c4b31) throw new Error(`Car ${id} is damaged`)
  let at = 8
  const next = () => {
    const n = view.getUint32(at, true)
    const m = view.getUint32(at + 4, true)
    const base = [0, 1, 2].map((k) => view.getFloat32(at + 8 + k * 4, true))
    const size = view.getFloat32(at + 20, true)
    at += 24
    const packed = new Uint16Array(raw.slice(at, at + n * 8))
    at += n * 8
    const nor = new Int8Array(raw.slice(at, at + n * 4))
    at += n * 4
    const extra = new Uint8Array(raw.slice(at, at + n * 4))
    at += n * 4
    const index = new Uint16Array(raw.slice(at, at + m * 2))
    at += (m + (m % 2)) * 2
    const pos = new Float32Array(n * 3)
    for (let k = 0; k < n; k++) {
      for (let c = 0; c < 3; c++) pos[k * 3 + c] = (packed[k * 4 + c] / 65535) * size + base[c]
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(pos, 3))
    g.setAttribute('normal', new BufferAttribute(nor, 4, true))
    g.setAttribute('extra', new BufferAttribute(extra, 4))
    g.setIndex(new BufferAttribute(index, 1))
    g.computeBoundingSphere()
    return g
  }
  return { body: next(), wheel: next() }
}

/** Number panel, plate and windscreen strip, drawn once per car. */
function stickers(d: Design): Texture {
  const c = document.createElement('canvas')
  c.width = c.height = 512
  const g = c.getContext('2d')!
  g.fillStyle = '#e9e7e0'
  g.fillRect(0, 0, 512, 512)
  g.fillStyle = '#15161a'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = '700 200px Barlow, sans-serif'
  // Pictures start at the bottom left, canvas at the top left.
  g.fillText(d.number, 128, 392)
  g.lineWidth = 6
  g.strokeStyle = '#15161a'
  g.strokeRect(9, 265, 238, 238)
  g.fillStyle = d.livery === 0 ? '#15161a' : d.second === '#e9dfc4' ? '#0c3d1f' : d.second
  g.fillRect(0, 0, 512, 128)
  g.fillStyle = '#f2f0e9'
  g.font = '700 62px Barlow, sans-serif'
  g.fillText('OPPOSITE LOCK', 256, 66)
  const t = new CanvasTexture(c)
  t.colorSpace = NoColorSpace
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = 8
  return t
}
const rgb = (c: string) => {
  const k = new Color().setStyle(c, SRGBColorSpace)
  return new Vector3(k.r, k.g, k.b)
}

/** The picture of one car, following its physics. */
export class CarView {
  readonly root = new Group()
  /** Shadow-only twin */
  readonly cast = new Group()
  private readonly tilt = new Object3D()
  private readonly wheels: { turn: Object3D; spin: Object3D }[] = []
  private readonly uniforms
  private readonly wheelUniforms
  private spun = 0
  dirt = 0
  readonly id: CarId
  private readonly casters: [Mesh, Object3D][] = []

  constructor(id: CarId, model: CarModel) {
    this.id = id
    const d = DESIGNS[id]
    const shared = {
      ...U,
      uDecal: { value: stickers(d) },
      uPaint: { value: rgb(d.paint) },
      uSecond: { value: rgb(d.second) },
      uRim: { value: rgb(d.rim) },
      uFlap: { value: rgb(d.flap) },
      uLivery: { value: d.livery },
      uDirt: { value: 0 },
      uDirtCol: { value: new Vector3(1, 1, 1) },
      uSnowy: { value: 0 },
      uBrake: { value: 0 },
      uNight: { value: 0 },
      uBlink: { value: 0 },
    }
    this.uniforms = { ...shared, uWheel: { value: 0 } }
    this.wheelUniforms = { ...shared, uWheel: { value: 1 } }
    const make = (uniforms: Record<string, { value: unknown }>) =>
      new ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, side: 2 })
    const paint = make(this.uniforms)
    const tyre = make(this.wheelUniforms)
    const dark = new ShaderMaterial({ vertexShader: CAST_V, fragmentShader: CAST_F, side: 2 })
    const add = (g: BufferGeometry, m: ShaderMaterial, to: Object3D) => {
      const mesh = new Mesh(g, m)
      to.add(mesh)
      const c = new Mesh(g, dark)
      c.matrixAutoUpdate = false
      c.matrixWorldAutoUpdate = false
      c.frustumCulled = false
      this.cast.add(c)
      this.casters.push([c, mesh])
      return mesh
    }
    this.root.add(this.tilt)
    this.tilt.rotation.order = 'YXZ'
    const body = add(model.body, paint, this.tilt)
    body.position.y = -RIDE
    WHEELS.forEach(([l, f]) => {
      const turn = new Object3D()
      const spin = new Object3D()
      turn.position.set(l, 0, f)
      if (l < 0) turn.scale.x = -1
      turn.add(spin)
      this.tilt.add(turn)
      add(model.wheel, tyre, spin)
      this.wheels.push({ turn, spin })
    })
  }

  setLook(look: Look) {
    this.uniforms.uDirtCol.value.set(...look.dirt.colour)
    this.uniforms.uSnowy.value = look.dirt.snow
    this.uniforms.uNight.value = look.lamps
  }

  /** Places the picture between the last two physics steps. */
  update(car: Car, was: Pose, t: number, dt: number, blink: boolean) {
    const mix = (a: number, b: number) => a + (b - a) * t
    this.root.position.set(mix(was.x, car.x), mix(was.y, car.y), mix(was.z, car.z))
    let turn = car.yaw - was.yaw
    if (turn > Math.PI) turn -= Math.PI * 2
    if (turn < -Math.PI) turn += Math.PI * 2
    this.tilt.rotation.set(-mix(was.pitch, car.pitch), was.yaw + turn * t, mix(was.roll, car.roll))
    this.spun += (car.ahead / WHEEL_R) * dt
    this.wheels.forEach((w, k) => {
      const front = k < 2
      const locked = !front && car.handbrake && car.speed > 2
      if (front) w.turn.rotation.y = car.steer * (w.turn.scale.x < 0 ? 1 : 1)
      if (!locked) w.spin.rotation.x = this.spun
      const rest = WHEEL_R - RIDE + car.wheels[k].squash - SAG
      w.turn.position.y = dt ? damp(w.turn.position.y, rest, 30, dt) : rest
    })
    this.uniforms.uBrake.value = damp(
      this.uniforms.uBrake.value,
      car.brake > 0.05 || car.handbrake ? 1 : 0,
      24,
      dt,
    )
    this.uniforms.uDirt.value = this.dirt
    this.uniforms.uBlink.value = blink ? 1 : 0
    this.root.updateMatrixWorld()
    for (const [c, m] of this.casters) c.matrixWorld.copy(m.matrixWorld)
  }
  set visible(on: boolean) {
    this.root.visible = on
  }
}
export interface Pose {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  roll: number
}
export const pose = (c: Pose): Pose => ({
  x: c.x,
  y: c.y,
  z: c.z,
  yaw: c.yaw,
  pitch: c.pitch,
  roll: c.roll,
})
