import {
  CustomBlending,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector3,
  type Vector4,
} from 'three'
import type { Look, Weather } from '../world/looks'
import { HEIGHT, HILLSHADE } from '../world/terrain'
import { LIGHT, NOISE, SHADOW, SKY } from './glsl'
import type { Pipeline } from './pipeline'
import { U } from './uniforms'

const MAX = 3600
const VERT = /* glsl */ `
attribute vec4 birth, fly, look;
uniform vec3 uCam;
uniform float uTime;
varying vec2 vUv;
varying float vAge, vKind, vSeed, vSun, vZ;
varying vec3 vPos;
${SKY}
${SHADOW}
${HEIGHT}
${HILLSHADE}
void main() {
  float age = (uTime - birth.w) / fly.w;
  if (age < 0. || age >= 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float t = age * fly.w;
  float drag = look.z > .5 ? .7 : 2.6;
  // Air slows it down, then it falls: powder slowly, clods fast.
  vec3 p = birth.xyz + fly.xyz * (1. - exp(-drag * t)) / drag;
  p.y -= (look.z > .5 ? 4.9 : .55) * t * t;
  if (look.z < .5) p.xz += vec2(sin(look.w * 40. + t * 2.), cos(look.w * 30. + t * 1.7)) * .12 * t;
  float g = heightAt(p.xz);
  p.y = max(p.y, g + .02);
  float size = mix(look.x, look.y, look.z > .5 ? age : 1. - pow(1. - age, 2.2));
  vec3 to = normalize(uCam - p), r = normalize(cross(vec3(0, 1, 0), to)), u = cross(to, r);
  float a = look.w * 6.283 + (look.w - .5) * t * 1.6;
  vec2 q = mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy;
  vPos = p + (r * q.x + u * q.y) * size;
  vUv = position.xy * 2.; vAge = age; vKind = look.z; vSeed = look.w;
  float d = distance(p, uCam);
  vSun = hillLight(p.xz, p.y - g);
  int c = d < uShadowFar.x ? 0 : d < uShadowFar.y ? 1 : 2;
  if (d < uShadowFar.z) vSun *= shadowTap(c, (uShadowMat[c] * vec4(p + vec3(0, .2, 0), 1.)).xyz);
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.);
  vZ = gl_Position.w;
}`
const FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying float vAge, vKind, vSeed, vSun, vZ;
varying vec3 vPos;
uniform vec3 uCam, uTint;
uniform float uThick;
uniform highp sampler2D uDepth;
uniform vec2 uRes, uNear;
${NOISE}
${SKY}
${LIGHT}
void main() {
  float r = length(vUv);
  if (r > 1.) discard;
  float z = texture2D(uDepth, gl_FragCoord.xy * 2. / uRes).r;
  z = uNear.x * uNear.y / (uNear.y - z * (uNear.y - uNear.x));
  float soft = clamp((z - vZ) / (vKind > .5 ? .05 : .55), 0., 1.);
  if (soft <= 0.) discard;
  vec3 v = normalize(uCam - vPos);
  float a;
  vec3 c;
  float s = max(dot(-v, uSun), 0.);
  if (vKind > .5) {
    a = smoothstep(1., .55, r) * (1. - smoothstep(.8, 1., vAge));
    c = uTint * (uSunCol * vSun * .5 + skyLight(vec3(0, 1, 0)));
  } else {
    float n = fbm(vUv * 1.5 + vSeed * 50. + vAge * .7, 4);
    a = smoothstep(1., .1, r + (n - .5) * 1.1) * pow(1. - vAge, 1.5) * smoothstep(0., .06, vAge);
    a *= .5 * uThick;
    vec3 bump = normalize(vec3(vUv * .8, .75) + (n - .5));
    float side = .5 + .5 * dot(bump.xy, vec2(.0, 1.));
    // Glows when the sun is behind it
    c = uTint * (uSunCol * vSun * (.24 + .28 * side + 1.1 * pow(s, 5.)) + skyLight(vec3(0, side, 0)) * .85);
    c += vec3(1., .86, .66) * uTint * lampAt(vPos) * .5;
  }
  a *= soft * smoothstep(.25, 1.1, vZ);
  gl_FragColor = vec4(min(c, vec3(20.)) * a, a);
}`

/** Falling snow, leaves, dust or sea spray around the camera. */
const AIR_VERT = /* glsl */ `
attribute vec4 birth;
uniform vec3 uCam, uDrift, uRun;
uniform float uTime, uKind;
varying vec2 vUv;
varying float vA, vSeed, vZ, vSun;
varying vec3 vPos;
${SKY}
${SHADOW}
void main() {
  vec3 box = vec3(34., 18., 34.);
  float s = birth.w;
  vec3 p = birth.xyz * box + uDrift * uTime * (.6 + s * .8);
  p += vec3(sin(uTime * (.7 + s) + s * 40.), sin(uTime * .9 + s * 90.) * .4, cos(uTime * (.8 + s) + s * 70.)) * .5;
  // The same flakes forever, wrapped round the camera
  p = mod(p - uCam + box * .5, box) - box * .5 + uCam;
  float d = distance(p, uCam);
  float size = uKind < .5 ? mix(.011, .026, s) : uKind < 1.5 ? mix(.035, .075, s) : .008;
  vec3 to = normalize(uCam - p);
  // Stretched by how fast the camera passes it
  vec3 run = uRun * .011;
  run -= to * dot(run, to);
  float l = length(run);
  vec3 along = l > 1e-4 ? run / l : vec3(0, 1, 0), side = normalize(cross(along, to));
  float spin = uKind > .5 && uKind < 1.5 ? abs(sin(uTime * (3. + s * 4.) + s * 60.)) * .8 + .2 : 1.;
  vPos = p + side * position.x * size * 2. * spin + along * position.y * (size * 2. + l);
  vUv = position.xy * 2.; vSeed = s;
  vA = smoothstep(17., 11., d) * smoothstep(.5, 1.6, d) * (size / (size + l * .4));
  int c = d < uShadowFar.x ? 0 : 1;
  vSun = shadowTap(c, (uShadowMat[c] * vec4(p, 1.)).xyz);
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.);
  vZ = gl_Position.w;
}`
const AIR_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying float vA, vSeed, vZ, vSun;
varying vec3 vPos;
uniform vec3 uCam, uTint, uTintB;
uniform highp sampler2D uDepth;
uniform vec2 uRes, uNear;
${SKY}
void main() {
  float z = texture2D(uDepth, gl_FragCoord.xy * 2. / uRes).r;
  z = uNear.x * uNear.y / (uNear.y - z * (uNear.y - uNear.x));
  if (z < vZ) discard;
  float a = vA * smoothstep(1., .5, length(vUv * vec2(1., 1.)));
  float s = max(dot(normalize(vPos - uCam), uSun), 0.);
  vec3 c = mix(uTint, uTintB, vSeed) * (uSunCol * vSun * (.3 + pow(s, 6.) * 1.2) + skyLight(vec3(0, 1, 0)));
  gl_FragColor = vec4(c * a, a);
}`

const WEATHER: Record<
  Weather,
  {
    kind: number
    count: number
    drift: [number, number, number]
    a?: [number, number, number]
    b?: [number, number, number]
  }
> = {
  snow: { kind: 0, count: 1500, drift: [0.9, -1.1, -0.5] },
  leaves: {
    kind: 1,
    count: 110,
    drift: [1.3, -0.9, -0.6],
    a: [0.6, 0.17, 0.02],
    b: [0.8, 0.5, 0.06],
  },
  dust: { kind: 2, count: 700, drift: [1.6, 0.1, 0.8] },
  spray: { kind: 2, count: 900, drift: [-2.6, -0.4, 0.6] },
}

/** Everything the tyres throw up, and the weather. Drawn at half size, with soft edges. */
export class Spray {
  readonly scene = new Scene()
  private readonly birth = new InstancedBufferAttribute(new Float32Array(MAX * 4).fill(-1e6), 4)
  private readonly fly = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4)
  private readonly look = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4)
  private next = 0
  private first = 0
  private count = 0
  private readonly tint = { value: new Vector3() }
  private readonly thick = { value: 1 }
  private readonly air = {
    uTint: { value: new Vector3() },
    uTintB: { value: new Vector3() },
    uDrift: { value: new Vector3() },
    uRun: { value: new Vector3() },
    uKind: { value: 0 },
  }
  private readonly weather: InstancedBufferGeometry
  share = 1

  constructor(pipe: Pipeline) {
    const quad = new PlaneGeometry(1, 1)
    const g = new InstancedBufferGeometry()
    g.setAttribute('position', quad.getAttribute('position'))
    g.setIndex(quad.index)
    for (const [k, a] of [
      ['birth', this.birth],
      ['fly', this.fly],
      ['look', this.look],
    ] as const) {
      a.setUsage(DynamicDrawUsage)
      g.setAttribute(k, a)
    }
    g.instanceCount = MAX
    const blend = {
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      side: 2,
    } as const
    const puffs = new Mesh(
      g,
      new ShaderMaterial({
        uniforms: { ...U, ...pipe.view, uTint: this.tint, uThick: this.thick },
        vertexShader: VERT,
        fragmentShader: FRAG,
        ...blend,
      }),
    )
    puffs.frustumCulled = false
    this.scene.add(puffs)
    const w = new InstancedBufferGeometry()
    w.setAttribute('position', quad.getAttribute('position'))
    w.setIndex(quad.index)
    const at = new Float32Array(1500 * 4)
    for (let k = 0; k < at.length; k++) at[k] = Math.random()
    w.setAttribute('birth', new InstancedBufferAttribute(at, 4))
    this.weather = w
    const flakes = new Mesh(
      w,
      new ShaderMaterial({
        uniforms: { ...U, ...pipe.view, ...this.air },
        vertexShader: AIR_VERT,
        fragmentShader: AIR_FRAG,
        ...blend,
      }),
    )
    flakes.frustumCulled = false
    this.scene.add(flakes)
  }

  setLook(l: Look) {
    this.tint.value.set(...l.spray)
    this.thick.value = l.thick
    const w = WEATHER[l.weather]
    this.weather.instanceCount = Math.round(w.count * this.share)
    this.air.uKind.value = w.kind
    this.air.uDrift.value.set(...w.drift)
    this.air.uTint.value.set(...(w.a ?? l.spray))
    this.air.uTintB.value.set(...(w.b ?? l.spray))
    this.clear()
  }
  clear() {
    this.birth.array.fill(-1e6)
    this.birth.clearUpdateRanges()
    this.birth.needsUpdate = true
    this.count = 0
    this.first = this.next
  }

  add(
    p: Vector4 | Vector3,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    from: number,
    to: number,
    clod: boolean,
  ) {
    const k = this.next
    this.birth.setXYZW(k, p.x, p.y, p.z, U.uTime.value)
    this.fly.setXYZW(k, vx, vy, vz, life)
    this.look.setXYZW(k, from, to, clod ? 1 : 0, Math.random())
    this.next = (k + 1) % MAX
    this.count++
  }

  /** `run` is the camera's speed, used to stretch flakes. */
  update(run: Vector3) {
    this.air.uRun.value.copy(run)
    if (!this.count) return
    for (const a of [this.birth, this.fly, this.look]) {
      a.clearUpdateRanges()
      if (this.first + this.count <= MAX) a.addUpdateRange(this.first * 4, this.count * 4)
      a.needsUpdate = true
    }
    this.first = this.next
    this.count = 0
  }
}
