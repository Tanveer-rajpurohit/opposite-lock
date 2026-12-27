import {
  DepthTexture,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  NearestFilter,
  NoToneMapping,
  PerspectiveCamera as Perspective,
  type PerspectiveCamera,
  type Scene,
  UnsignedIntType,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three'
import type { Look } from '../world/looks'
import { HEIGHT, HILLSHADE } from '../world/terrain'
import { LIGHT, NOISE, SHADOW, SKY } from './glsl'
import { Pass } from './pass'
import { Shadows } from './shadows'
import { U } from './uniforms'

export interface Quality {
  name: 'High' | 'Medium' | 'Low'
  /** Most pixels drawn, in millions */
  pixels: number
  samples: number
  shadow: number
  shadowFar: readonly [number, number, number]
  /** Steps through the air for light shafts */
  shafts: number
  blur: number
  mirror: number
  trees: number
  ground: number
  trail: number
}
export const QUALITY: readonly Quality[] = [
  {
    name: 'High',
    pixels: 2.1,
    samples: 4,
    shadow: 2048,
    shadowFar: [15, 62, 280],
    shafts: 20,
    blur: 12,
    mirror: 0.5,
    trees: 1,
    ground: 1024,
    trail: 2048,
  },
  {
    name: 'Medium',
    pixels: 1.45,
    samples: 4,
    shadow: 1536,
    shadowFar: [13, 50, 190],
    shafts: 12,
    blur: 8,
    mirror: 0.35,
    trees: 0.75,
    ground: 1024,
    trail: 1536,
  },
  {
    name: 'Low',
    pixels: 0.8,
    samples: 0,
    shadow: 1024,
    shadowFar: [12, 40, 130],
    shafts: 8,
    blur: 6,
    mirror: 0.25,
    trees: 0.5,
    ground: 512,
    trail: 1024,
  },
]

const DEPTH = /* glsl */ `
uniform highp sampler2D uDepth;
uniform mat4 uUnproject;
vec3 worldAt(vec2 uv, float z) {
  vec4 q = uUnproject * vec4(vec3(uv, z) * 2. - 1., 1.);
  return q.xyz / q.w;
}
`
const AIR = /* glsl */ `
uniform vec3 uHazeSun, uHazeFar;
uniform vec3 uHaze;
uniform float uWater;
/** How much air lies between two points, thinner higher up */
float airBetween(vec3 a, vec3 b, float base) {
  float l = distance(a, b), y0 = a.y - base, y1 = b.y - base;
  float k = 1. / uHaze.y;
  float d = y1 - y0;
  float e0 = exp(-clamp(y0 * k, -1.5, 8.)), e1 = exp(-clamp(y1 * k, -1.5, 8.));
  float m = abs(d) < .5 ? e0 : (e0 - e1) / (d * k);
  return l * uHaze.x * clamp(m, 0., 4.);
}
vec3 hazeCol(vec3 d) {
  float s = max(dot(d, uSun), 0.);
  return mix(uHazeFar, uHazeSun, .05 + .95 * pow(s, 6.));
}
`

/** Light shafts: walks through the air and asks, at each step, whether the sun reaches it. */
const SHAFTS = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec3 uCam;
uniform float uTime, uFrame, uShaft, uBase;
${DEPTH}
${NOISE}
${SKY}
${SHADOW}
${LIGHT}
${HEIGHT}
${HILLSHADE}
${AIR}
void main() {
  float z = texture2D(uDepth, vUv).r;
  vec3 to = worldAt(vUv, z);
  vec3 ray = to - uCam;
  float l = min(length(ray), uShadowFar.z * .8);
  vec3 d = normalize(ray);
  float grain = ign(gl_FragCoord.xy + 5.588 * mod(uFrame, 32.));
  float s = max(dot(d, uSun), 0.);
  float phase = .1 + 1.15 * pow(s, 7.) + .4 * pow(s, 2.);
  float lit = 0., lamp = 0.;
  float last = 0.;
  for (int i = 0; i < STEPS; i++) {
    float t = (float(i) + grain) / float(STEPS);
    t = t * t * l;
    float w = t - last; last = t;
    vec3 p = uCam + d * t;
    float thick = exp(-max(p.y - uBase, 0.) / (uHaze.y * .55));
    thick *= .55 + .9 * vnoise3(p * .07 + vec3(uTime * .12, 0., 0.));
    if (phase > .12) {
      int c = t < uShadowFar.x ? 0 : t < uShadowFar.y ? 1 : 2;
      vec3 q = (uShadowMat[c] * vec4(p, 1.)).xyz;
      float open = shadowTap(c, q);
      if (t > 60.) open *= hillLight(p.xz, p.y - heightAt(p.xz));
      lit += open * thick * w;
    }
    if (uLamp > 0.) lamp += lampAt(p) * thick * w * exp(-t * .035);
  }
  vec3 c = uSunCol * lit * phase * uShaft * .001;
  c += vec3(1., .85, .64) * lamp * .0016;
  gl_FragColor = vec4(min(c, vec3(20.)), 1.);
}`

/** Evens out the grain of the light shafts without smearing them over edges. */
const SMOOTH = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uMap;
uniform highp sampler2D uDepth;
uniform vec2 uStep, uNear;
float lin(float z) { return uNear.x * uNear.y / (uNear.y - z * (uNear.y - uNear.x)); }
void main() {
  float z = lin(texture2D(uDepth, vUv).r);
  vec4 s = vec4(0); float t = 0.;
  for (int i = -4; i <= 4; i++) {
    vec2 u = vUv + uStep * float(i);
    float w = exp(-float(i * i) * .09) * max(.02, 1. - abs(lin(texture2D(uDepth, u).r) - z) / (z * .12 + .5));
    s += texture2D(uMap, u) * w; t += w;
  }
  gl_FragColor = s / t;
}`

/** Scene, air, shafts and spray put together. Alpha marks things that must stay sharp. */
const JOIN = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uMap, uShafts, uSpray;
uniform vec3 uCam;
uniform float uBase;
${DEPTH}
${SKY}
${AIR}
void main() {
  vec4 m = texture2D(uMap, vUv);
  vec3 c = clamp(m.rgb, 0., 60.);
  if (c != c) c = vec3(0);
  float z = texture2D(uDepth, vUv).r;
  vec3 to = worldAt(vUv, z), d = normalize(to - uCam);
  float air = z >= 1. ? .3 * exp(-max(d.y, 0.) * 18.) + step(d.y, 0.) : 1. - exp(-airBetween(uCam, to, uBase));
  c = mix(c, hazeCol(d), clamp(air, 0., 1.));
  c += texture2D(uShafts, vUv).rgb;
  vec4 s = texture2D(uSpray, vUv);
  c = c * (1. - s.a) + s.rgb;
  gl_FragColor = vec4(c, m.a * (1. - s.a) + s.a);
}`

/** Smears each pixel along the way it moved since the last frame. Cars are left sharp. */
const MOTION = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uMap;
uniform vec2 uRes;
uniform mat4 uWas;
uniform float uBlur, uFrame;
${DEPTH}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
void main() {
  vec4 c = texture2D(uMap, vUv);
  float z = min(texture2D(uDepth, vUv).r, .99999);
  vec4 was = uWas * vec4(worldAt(vUv, z), 1.);
  vec2 v = (vUv - (was.xy / was.w * .5 + .5)) * uBlur;
  v = was.w > 0. ? v : vec2(0);
  float l = length(v * uRes);
  v *= min(1., .045 * uRes.y / max(l, .001));
  if (l < .7 || c.a < .5) { gl_FragColor = c; return; }
  float grain = ign(gl_FragCoord.xy + 3.7 * mod(uFrame, 16.)) - .5;
  vec3 s = c.rgb; float t = 1.;
  for (int i = 0; i < TAPS; i++) {
    float k = (float(i) + .5 + grain) / float(TAPS) - .5;
    vec4 q = textureLod(uMap, vUv + v * k, 0.);
    float w = smoothstep(.4, .9, q.a);
    s += q.rgb * w; t += w;
  }
  gl_FragColor = vec4(s / t, 1.);
}`

const DOWN = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uMap;
uniform vec2 uPx;
uniform float uFirst;
vec3 tap(vec2 o) {
  vec3 c = clamp(texture2D(uMap, vUv + o * uPx).rgb, 0., 60.);
  // One very bright pixel must not make the whole glow flicker.
  return uFirst > .5 ? c / (1. + max(c.r, max(c.g, c.b)) * .12) : c;
}
void main() {
  vec3 c = tap(vec2(0)) * .125;
  c += (tap(vec2(-1, -1)) + tap(vec2(1, -1)) + tap(vec2(-1, 1)) + tap(vec2(1, 1))) * .125;
  c += (tap(vec2(-2, -2)) + tap(vec2(2, -2)) + tap(vec2(-2, 2)) + tap(vec2(2, 2))) * .03125;
  c += (tap(vec2(-2, 0)) + tap(vec2(2, 0)) + tap(vec2(0, 2)) + tap(vec2(0, -2))) * .0625;
  gl_FragColor = vec4(c, 1.);
}`
const UP = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uMap, uMore;
uniform vec2 uPx;
vec3 tap(vec2 o) { return texture2D(uMore, vUv + o * uPx).rgb; }
void main() {
  vec3 c = tap(vec2(0)) * .25 + (tap(vec2(-1, 0)) + tap(vec2(1, 0)) + tap(vec2(0, -1)) + tap(vec2(0, 1))) * .125
    + (tap(vec2(-1, -1)) + tap(vec2(1, -1)) + tap(vec2(-1, 1)) + tap(vec2(1, 1))) * .0625;
  gl_FragColor = vec4(mix(texture2D(uMap, vUv).rgb, c, .62), 1.);
}`

/** Film: exposure, glow, tone curve, grade, vignette, grain, and a last smoothing of edges. */
const FILM = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uMap, uBloom;
uniform vec2 uRes;
uniform vec4 uGrade;
uniform vec3 uLow, uHigh, uInk;
uniform float uTime, uFade, uSmooth, uRush;
vec3 curve(vec3 c) {
  // AgX: keeps bright colours from turning into flat neon.
  const mat3 IN = mat3(.842479062253094, .0423282422610123, .0423756549057051,
    .0784335999999992, .878468636469772, .0784336, .0792237451477643, .0791661274605434, .879142973793104);
  const mat3 OUT = mat3(1.19687900512017, -.0528968517574562, -.0529716355144438,
    -.0980208811401368, 1.15190312990417, -.0980434501171241, -.0990297440797205, -.0989611768448433, 1.15107367264116);
  c = IN * max(c, 1e-10);
  c = clamp((log2(c) + 12.47393) / 16.5, 0., 1.);
  vec3 a = c * c, b = a * a;
  c = 15.5 * b * a - 40.14 * b * c + 31.96 * b - 6.868 * a * c + .4298 * a + .1191 * c - .00232;
  // A touch more punch than the neutral curve
  float l = dot(c, vec3(.2126, .7152, .0722));
  c = pow(max(c, 0.), vec3(uGrade.y * 1.22));
  l = dot(c, vec3(.2126, .7152, .0722));
  c = l + (c - l) * uGrade.z * 1.28;
  return OUT * c;
}
vec3 look(vec2 u) { return texture2D(uMap, u).rgb; }
float lum(vec3 c) { c = c * uGrade.x; return dot(c / (1. + c), vec3(.299, .587, .114)); }
void main() {
  vec2 px = 1. / uRes;
  vec3 c = look(vUv);
  if (uSmooth > .5) {
    // Finds jagged edges and blends along them.
    vec3 a = look(vUv + px * vec2(-1, -1)), b = look(vUv + px * vec2(1, -1)), d = look(vUv + px * vec2(-1, 1)), e = look(vUv + px * vec2(1, 1));
    float la = lum(a), lb = lum(b), ld = lum(d), le = lum(e), lc = lum(c);
    float lo = min(lc, min(min(la, lb), min(ld, le))), hi = max(lc, max(max(la, lb), max(ld, le)));
    if (hi - lo > max(.03, hi * .1)) {
      vec2 dir = vec2(-((la + lb) - (ld + le)), (la + ld) - (lb + le));
      float k = 1. / (min(abs(dir.x), abs(dir.y)) + max((la + lb + ld + le) * .03, .008));
      dir = clamp(dir * k, -6., 6.) * px;
      vec3 r = .5 * (look(vUv + dir * -.1667) + look(vUv + dir * .1667));
      vec3 s = r * .5 + .25 * (look(vUv - dir * .5) + look(vUv + dir * .5));
      float ls = lum(s);
      c = ls < lo || ls > hi ? r : s;
    }
  }
  vec2 q = vUv - .5;
  // Colours split very slightly towards the corners, as in a real lens.
  float split = dot(q, q) * (.0022 + uRush * .003);
  c.r = mix(c.r, look(vUv - q * split).r, .8); c.b = mix(c.b, look(vUv + q * split).b, .8);
  c += texture2D(uBloom, vUv).rgb * uGrade.w;
  float r2 = dot(q * vec2(.85, 1.), q * vec2(.85, 1.));
  c *= uGrade.x * (1. - r2 * .78);
  c = curve(c);
  float l = dot(c, vec3(.2126, .7152, .0722));
  c *= mix(uLow, uHigh, smoothstep(.1, .8, l));
  c = pow(clamp(c, 0., 1.), vec3(2.2));
  c = mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
  float g = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61., vec2(12.9898, 78.233))) * 43758.5453) - .5;
  c += g * .022 * (1. - l * .6);
  c = mix(c, uInk, uFade);
  gl_FragColor = vec4(c, 1.);
}`

const half = (w = 1, h = 1) =>
  new WebGLRenderTarget(w, h, {
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
  })
const v = <T>(value: T) => ({ value })

/** Draws one frame: shadows, mirror, scene, air, blur, glow and film look. */
export class Pipeline {
  readonly renderer: WebGLRenderer
  quality: Quality = QUALITY[0]
  shadows!: Shadows
  width = 1
  height = 1
  private frame = 0
  private main!: WebGLRenderTarget
  private mirror: WebGLRenderTarget
  private readonly shaftA = half()
  private readonly shaftB = half()
  readonly spray = half()
  private readonly joined = half()
  private readonly moved = half()
  private readonly downs = [0, 1, 2, 3, 4, 5].map(() => half())
  private readonly ups = [0, 1, 2, 3, 4].map(() => half())
  private readonly was = new Matrix4()
  private readonly now = new Matrix4()
  private fresh = true
  private readonly mirrorCam = new Perspective()
  /** Shared by every step that needs to know where a pixel is in the world */
  readonly view = {
    uDepth: v<DepthTexture | null>(null),
    uUnproject: v(new Matrix4()),
    uRes: v(new Vector2()),
    uFrame: v(0),
    uBase: v(0),
    uNear: v(new Vector2(0.25, 7000)),
  }
  private readonly air = {
    uHazeSun: v(new Vector3()),
    uHazeFar: v(new Vector3()),
    uHaze: v(new Vector3()),
    uShaft: v(1),
  }
  readonly film = {
    uMap: v(this.moved.texture),
    uBloom: v(this.ups[0].texture),
    uRes: this.view.uRes,
    uGrade: v(new Vector4(1, 1, 1, 0.1)),
    uLow: v(new Vector3(1, 1, 1)),
    uHigh: v(new Vector3(1, 1, 1)),
    uInk: v(new Vector3(0.05, 0.055, 0.065)),
    uTime: U.uTime,
    uFade: v(1),
    uSmooth: v(1),
    uRush: v(0),
  }
  readonly blur = v(0.5)
  private shaftPass!: Pass
  private motionPass!: Pass
  private readonly smoothPass = new Pass(
    { uMap: v(this.shaftA.texture), uStep: v(new Vector2()), ...this.view },
    SMOOTH,
  )
  private readonly joinPass: Pass
  private readonly downPass = new Pass(
    { uMap: v(this.moved.texture), uPx: v(new Vector2()), uFirst: v(0) },
    DOWN,
  )
  private readonly upPass = new Pass(
    { uMap: v(this.moved.texture), uMore: v(this.moved.texture), uPx: v(new Vector2()) },
    UP,
  )
  private readonly filmPass = new Pass(this.film, FILM)

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    })
    // Direct3D prints harmless notes for every shader; ask for them with #shaders.
    this.renderer.debug.checkShaderErrors = location.hash === '#shaders'
    this.renderer.toneMapping = NoToneMapping
    this.renderer.autoClear = false
    this.renderer.setClearColor(0, 0)
    this.mirror = new WebGLRenderTarget(1, 1, {
      type: HalfFloatType,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: true,
    })
    U.uMirror.value = this.mirror.texture
    this.joinPass = new Pass(
      {
        ...U,
        ...this.view,
        ...this.air,
        uMap: v(null),
        uShafts: v(this.shaftA.texture),
        uSpray: v(this.spray.texture),
      },
      JOIN,
    )
  }

  setQuality(q: Quality) {
    this.quality = q
    this.shadows?.dispose()
    this.shadows = new Shadows(q.shadow, q.shadowFar)
    this.shaftPass?.dispose()
    this.motionPass?.dispose()
    this.shaftPass = new Pass({ ...U, ...this.view, ...this.air }, SHAFTS, {
      defines: { STEPS: q.shafts },
    })
    this.motionPass = new Pass(
      { uMap: v(this.joined.texture), uWas: v(this.was), uBlur: this.blur, ...this.view },
      MOTION,
      { defines: { TAPS: q.blur } },
    )
    this.film.uSmooth.value = 1
    this.main?.depthTexture?.dispose()
    this.main?.dispose()
    const depth = new DepthTexture(1, 1, UnsignedIntType)
    depth.minFilter = depth.magFilter = NearestFilter
    this.main = new WebGLRenderTarget(1, 1, {
      type: HalfFloatType,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      samples: q.samples,
      depthTexture: depth,
    })
    this.view.uDepth.value = depth
    this.joinPass.material.uniforms.uMap.value = this.main.texture
    this.resize()
  }

  setLook(look: Look) {
    const { haze, grade } = look
    this.air.uHazeSun.value.set(...haze.sun)
    this.air.uHazeFar.value.set(...haze.far)
    this.air.uHaze.value.set(haze.density, haze.height, 0)
    this.air.uShaft.value = haze.shafts
    this.film.uGrade.value.set(grade.exposure, grade.contrast, grade.saturation, look.bloom)
    this.film.uLow.value.set(...grade.shadows)
    this.film.uHigh.value.set(...grade.lights)
    this.cut()
  }
  /** Compiles every shader side by side, so the first frame does not have to do it one by one. */
  async warm(scene: Scene, casters: Scene, spray: Scene, camera: PerspectiveCamera) {
    const { renderer: r } = this
    const jobs = [
      this.shaftPass.warm(r, this.shaftA),
      this.smoothPass.warm(r, this.shaftB),
      this.joinPass.warm(r, this.joined),
      this.motionPass.warm(r, this.moved),
      this.downPass.warm(r, this.moved),
      this.upPass.warm(r, this.moved),
      this.filmPass.warm(r, null),
    ]
    r.setRenderTarget(this.main)
    jobs.push(r.compileAsync(scene, camera), r.compileAsync(casters, camera))
    r.setRenderTarget(this.spray)
    jobs.push(r.compileAsync(spray, camera))
    r.setRenderTarget(null)
    // Only a head start: if the driver never answers, the first frame compiles what is left.
    await Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, 6000))])
  }

  /** The view jumped, so nothing should smear into the next frame. */
  cut() {
    this.fresh = true
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    let w = window.innerWidth * dpr
    let h = window.innerHeight * dpr
    const over = Math.sqrt((w * h) / (this.quality.pixels * 1e6))
    if (over > 1) {
      w /= over
      h /= over
    }
    w = Math.max(2, Math.round(w))
    h = Math.max(2, Math.round(h))
    this.width = w
    this.height = h
    this.renderer.setSize(w, h, false)
    this.main.setSize(w, h)
    this.joined.setSize(w, h)
    this.moved.setSize(w, h)
    const hw = Math.ceil(w / 2)
    const hh = Math.ceil(h / 2)
    for (const t of [this.shaftA, this.shaftB, this.spray]) t.setSize(hw, hh)
    this.downs.forEach((t, k) => {
      t.setSize(Math.max(2, hw >> k), Math.max(2, hh >> k))
    })
    this.ups.forEach((t, k) => {
      t.setSize(Math.max(2, hw >> k), Math.max(2, hh >> k))
    })
    const m = this.quality.mirror
    this.mirror.setSize(Math.ceil(w * m), Math.ceil(h * m))
    this.view.uRes.value.set(w, h)
    this.fresh = true
  }

  /** Draws the world upside down as seen in a flat wet road at height y. */
  private reflect(scene: Scene, camera: PerspectiveCamera, y: number, hide: () => () => void) {
    const cam = this.mirrorCam
    // Drawn upside down, so that surfaces still face the right way after mirroring.
    cam.projectionMatrix.makeScale(1, -1, 1).multiply(camera.projectionMatrix)
    const flip = new Matrix4().set(1, 0, 0, 0, 0, -1, 0, 2 * y, 0, 0, 1, 0, 0, 0, 0, 1)
    cam.matrixAutoUpdate = false
    cam.matrixWorldAutoUpdate = false
    cam.matrixWorldInverse.copy(camera.matrixWorldInverse).multiply(flip)
    cam.matrixWorld.copy(cam.matrixWorldInverse).invert()
    U.uMirrorMat.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(cam.projectionMatrix)
      .multiply(camera.matrixWorldInverse)
      .multiply(flip)
    const show = hide()
    U.uClip.value.set(0, 1, 0, -y + 0.05)
    const on = U.uMirrorOn.value
    U.uMirrorOn.value = 0
    // A picture cannot be read while it is being drawn.
    U.uMirror.value = null
    const { renderer } = this
    renderer.setRenderTarget(this.mirror)
    renderer.clear()
    renderer.render(scene, cam)
    U.uClip.value.set(0, 0, 0, 1)
    U.uMirrorOn.value = on
    U.uMirror.value = this.mirror.texture
    show()
  }

  render(
    scene: Scene,
    casters: Scene,
    spray: Scene,
    camera: PerspectiveCamera,
    mirrorY: number | null,
    hide: () => () => void,
  ) {
    const { renderer: r, view } = this
    this.frame++
    view.uFrame.value = this.frame
    view.uBase.value = Math.min(camera.position.y - 1.5, view.uBase.value || camera.position.y)
    view.uBase.value += (camera.position.y - 2 - view.uBase.value) * 0.02
    camera.updateMatrixWorld()
    this.now.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    view.uUnproject.value.copy(this.now).invert()
    if (this.fresh) {
      this.was.copy(this.now)
      view.uBase.value = camera.position.y - 2
      this.fresh = false
    }
    this.shadows.render(r, casters, camera)
    U.uMirrorOn.value = mirrorY === null ? 0 : 1
    if (mirrorY !== null) this.reflect(scene, camera, mirrorY, hide)

    r.setRenderTarget(this.main)
    r.clear()
    r.render(scene, camera)

    r.setRenderTarget(this.spray)
    r.clear()
    r.render(spray, camera)

    this.shaftPass.run(r, this.shaftA)
    const s = this.smoothPass.material.uniforms
    s.uMap.value = this.shaftA.texture
    s.uStep.value.set(1 / this.shaftA.width, 0)
    this.smoothPass.run(r, this.shaftB)
    s.uMap.value = this.shaftB.texture
    s.uStep.value.set(0, 1 / this.shaftA.height)
    this.smoothPass.run(r, this.shaftA)
    this.joinPass.run(r, this.joined)
    this.motionPass.run(r, this.moved)

    const d = this.downPass.material.uniforms
    this.downs.forEach((t, k) => {
      const from = k ? this.downs[k - 1] : this.moved
      d.uMap.value = from.texture
      d.uPx.value.set(1 / from.width, 1 / from.height)
      d.uFirst.value = k ? 0 : 1
      this.downPass.run(r, t)
    })
    const u = this.upPass.material.uniforms
    for (let k = 4; k >= 0; k--) {
      const more = k === 4 ? this.downs[5] : this.ups[k + 1]
      u.uMap.value = this.downs[k].texture
      u.uMore.value = more.texture
      u.uPx.value.set(1 / more.width, 1 / more.height)
      this.upPass.run(r, this.ups[k])
    }
    this.filmPass.run(r, null)
    this.was.copy(this.now)
  }
}
