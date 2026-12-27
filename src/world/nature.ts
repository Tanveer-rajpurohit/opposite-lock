import {
  type BufferGeometry,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Sphere,
  type Texture,
  Vector2,
  Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three'
import { LIGHT, NOISE, SHADOW, SKY } from '../render/glsl'
import { U } from '../render/uniforms'
import { type Land, SIZE } from '../sim/land'
import { type Scatter, shown, type Things } from '../sim/scatter'
import type { Look } from './looks'
import { basalt, boulder, broadleaf, leafPicture, pine, tuft } from './plants'
import { HEIGHT, HILLSHADE } from './terrain'

/** place: x, y, z, size. more: turn, random number */
const PLACE = /* glsl */ `
attribute vec4 place;
attribute vec2 more;
attribute vec3 info;
uniform vec3 uCam;
uniform vec2 uRange;
uniform float uTime, uSway, uPlump;
varying vec3 vPos, vNor, vInfo, vRoot;
varying vec2 vUv;
varying float vMix, vFade, vDist;
vec3 stand(vec3 p) {
  float c = cos(more.x), s = sin(more.x);
  vec3 q = vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x) * place.w;
  float gust = sin(uTime * 1.3 + place.x * .11 + place.z * .07) * .6 + sin(uTime * 2.9 + place.x * .4) * .4;
  q.xz += vec2(.8, .6) * info.z * info.z * gust * uSway * (.3 + q.y * .02);
  q.xz += sin(uTime * 6. + p.xy * 3.) * .012 * info.z * uSway * info.x;
  return q + place.xyz;
}
`
const VERT = /* glsl */ `
${PLACE}
void main() {
  vRoot = place.xyz;
  vPos = stand(position);
  float c = cos(more.x), s = sin(more.x);
  vNor = vec3(c * normal.x + s * normal.z, normal.y, c * normal.z - s * normal.x);
  vInfo = info; vUv = uv; vMix = more.y;
  vDist = distance(place.xyz, uCam);
  // 1 fully here, 0 handed over to the next level of detail
  vFade = smoothstep(uRange.y, uRange.y * .86, vDist) * (uRange.x > 0. ? smoothstep(uRange.x * .86, uRange.x, vDist) : 1.);
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.);
}`

const MATERIAL = /* glsl */ `
uniform vec3 uLeafA, uLeafB, uBark, uCap;
uniform float uSnow, uCapped, uPlant;
/** Colour of leaf, bark or stone at a point */
Surf surface(vec3 p, vec3 n, vec3 pic, vec3 info, float mix_, float up) {
  Surf s;
  s.metal = 0.;
  s.ao = info.y;
  s.thin = 0.; s.through = vec3(1);
  if (info.x > .5) {
    float t = clamp(pic.g * .5 + mix_ * .95 - .25, 0., 1.);
    s.albedo = mix(uLeafA, uLeafB, t) * (.55 + pic.g * .85);
    float snow = uSnow * smoothstep(.25, .72, pic.b * .75 + info.y * .35 + up * .18 + (vnoise(p.xz * .9 + p.y) - .5) * .5);
    s.thin = .55;
    s.through = uPlant > 1.5 ? vec3(1.25, .8, .3) : vec3(.95, 1., .55);
    s.albedo = mix(s.albedo, vec3(.88, .9, .94), snow);
    s.through = mix(s.through, vec3(.9, .95, 1.), snow);
    s.rough = .78;
  } else {
    float g = vnoise3(p * vec3(5., 1.3, 5.)) * .6 + vnoise3(p * 13.) * .4;
    s.albedo = uBark * (.55 + g * .95);
    s.rough = .88;
    float cap = uCapped * smoothstep(.38, .72, up + (g - .5) * .7);
    s.albedo = mix(s.albedo, uCap * (.8 + g * .3), cap);
    if (uSnow > 0.) { s.thin = cap * .5; s.through = vec3(.75, .87, 1.); }
  }
  return s;
}
`
const FRAG = /* glsl */ `
precision highp float;
varying vec3 vPos, vNor, vInfo, vRoot;
varying vec2 vUv;
varying float vMix, vFade, vDist;
uniform vec3 uCam;
uniform vec4 uClip;
uniform sampler2D uLeaf;
uniform float uCut, uWater;
${NOISE}
${SKY}
${SHADOW}
${LIGHT}
${HEIGHT}
${HILLSHADE}
${MATERIAL}
void main() {
  if (dot(vec4(vPos, 1.), uClip) < 0.) discard;
  float grain = ign(gl_FragCoord.xy);
  if (vFade < .999 && grain > vFade) discard;
  vec3 pic = vec3(1., .5, 0.);
  float alpha = 1.;
  if (uCut > .5 && vInfo.x > .5) {
    pic = texture2D(uLeaf, vUv).rgb;
    // Thin needles vanish at a distance unless they are thickened a little.
    float a = pic.r * (1. + min(vDist * .012, .9));
    alpha = clamp((a - .5) / max(fwidth(a), .02) + .5, 0., 1.);
    if (alpha < .1) discard;
  }
  vec3 n = normalize(vNor);
  vec3 v = normalize(uCam - vPos);
  if (vInfo.x < .5) {
    if (dot(n, v) < 0.) n = -n;
    float e = .05;
    vec3 q = vPos * 3.1;
    float b0 = vnoise3(q) + vnoise3(q * 3.1) * .5;
    n = normalize(n - (vec3(vnoise3(q + vec3(.15, 0, 0)) + vnoise3(q * 3.1 + vec3(.3, 0, 0)) * .5,
      vnoise3(q + vec3(0, .15, 0)) + vnoise3(q * 3.1 + vec3(0, .3, 0)) * .5,
      vnoise3(q + vec3(0, 0, .15)) + vnoise3(q * 3.1 + vec3(0, 0, .3)) * .5) - b0) * 1.5 * smoothstep(90., 20., vDist));
  }
  Surf s = surface(vPos, n, pic, vInfo, vMix, n.y);
  s.n = n;
  s.ao *= mix(.55, 1., smoothstep(0., .9, vPos.y - vRoot.y + .15));
  float sun = hillLight(vPos.xz, vPos.y - heightAt(vPos.xz));
  if (sun > 0.) sun *= sunShadow(vPos, n, vDist, grain, 4);
  sun *= mix(.45, 1., s.ao);
  gl_FragColor = vec4(shade(s, vPos, v, sun), alpha);
}`

const CAST_VERT = /* glsl */ `
${PLACE}
void main() {
  vUv = uv; vInfo = info; vMix = 0.; vFade = 1.; vDist = 0.; vRoot = vec3(0); vNor = normal;
  vPos = stand(position);
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.);
}`
const CAST_FRAG = /* glsl */ `
varying vec3 vInfo;
varying vec2 vUv;
uniform sampler2D uLeaf;
uniform float uCut;
void main() {
  if (uCut > .5 && vInfo.x > .5 && texture2D(uLeaf, vUv).r < .42) discard;
  gl_FragColor = vec4(1.);
}`

/** The widest map is too coarse for leaves, so cards are drawn smaller and solid: far cheaper. */
const SOLID_VERT = /* glsl */ `
${PLACE}
void main() {
  vUv = uv; vInfo = info; vMix = 0.; vFade = 1.; vDist = 0.; vRoot = vec3(0); vNor = normal;
  vPos = stand(info.x > .5 ? mix(vec3(0., position.y, 0.), position, uPlump) : position);
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.);
}`
const SOLID_FRAG = /* glsl */ `void main() { gl_FragColor = vec4(1.); }`

/** Far trees: a flat picture of the tree, lit with a second picture of its shape. */
const CARD_VERT = /* glsl */ `
attribute vec4 place;
attribute vec2 more;
uniform vec3 uCam;
uniform vec2 uRange, uCard;
varying vec3 vPos, vRight, vFwd;
varying vec2 vUv;
varying float vMix, vFade, vDist;
void main() {
  vec3 to = uCam - place.xyz;
  vDist = length(to);
  vFade = smoothstep(uRange.x * .86, uRange.x, vDist);
  if (vDist < uRange.x * .85) { gl_Position = vec4(2., 2., 2., 1.); return; }
  vFwd = normalize(vec3(to.x, 0., to.z));
  vRight = vec3(vFwd.z, 0., -vFwd.x);
  float flip = more.y > .5 ? 1. : -1.;
  vPos = place.xyz + (vRight * position.x * uCard.x + vec3(0, (position.y + .5) * uCard.y - .6, 0)) * place.w;
  vUv = vec2(position.x * flip + .5, position.y + .5);
  vRight *= flip;
  vMix = more.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.);
}`
const CARD_FRAG = /* glsl */ `
precision highp float;
varying vec3 vPos, vRight, vFwd;
varying vec2 vUv;
varying float vMix, vFade, vDist;
uniform sampler2D uPic, uBump;
uniform vec3 uCam;
uniform vec4 uClip;
uniform float uWater;
${NOISE}
${SKY}
${SHADOW}
${LIGHT}
${HEIGHT}
${HILLSHADE}
${MATERIAL}
void main() {
  if (dot(vec4(vPos, 1.), uClip) < 0.) discard;
  if (vFade < .999 && ign(gl_FragCoord.xy) > vFade) discard;
  vec4 c = texture2D(uPic, vUv);
  float a = c.a * 1.25;
  float alpha = clamp((a - .45) / max(fwidth(a), .05) + .5, 0., 1.);
  if (alpha < .1) discard;
  vec3 q = texture2D(uBump, vUv).rgb / max(c.a, .05) * 2. - 1.;
  vec3 pic = c.rgb / max(c.a, .05);
  vec3 n = normalize(vRight * q.x + vec3(0, q.y, 0) + vFwd * max(q.z, .05));
  Surf s = surface(vPos, n, vec3(1., pic.g, pic.b), vec3(step(.3, pic.r), pic.r * 1.4 - .35, 0.), vMix, n.y);
  s.ao = clamp(pic.r * 1.4 - .35, .15, 1.);
  s.n = n;
  float sun = hillLight(vPos.xz, vPos.y - heightAt(vPos.xz));
  if (sun > 0.) sun *= sunShadow(vPos, n, vDist, .5, 2);
  // Neighbours shade the lower half of a tree in a wood.
  sun *= mix(1. - texture2D(uCover, landUv(vPos.xz)).r * .75, 1., smoothstep(.15, .75, vUv.y)) * mix(.45, 1., s.ao);
  gl_FragColor = vec4(shade(s, vPos, normalize(uCam - vPos), sun), alpha);
}`
/** Draws the pictures used by CARD: brightness and shade in one, normals in the other. */
const SHOT_VERT = /* glsl */ `
attribute vec3 info;
varying vec3 vNor, vInfo;
varying vec2 vUv;
void main() { vNor = normal; vInfo = info; vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`
const SHOT_FRAG = /* glsl */ `
varying vec3 vNor, vInfo;
varying vec2 vUv;
uniform sampler2D uLeaf;
uniform float uBump, uCut;
void main() {
  vec3 pic = vec3(1., .5, 0.);
  if (uCut > .5 && vInfo.x > .5) { pic = texture2D(uLeaf, vUv).rgb; if (pic.r < .45) discard; }
  vec3 n = normalize(vNor);
  gl_FragColor = uBump > .5 ? vec4(n * .5 + .5, 1.)
    : vec4(vInfo.x > .5 ? .25 + vInfo.y * .714 : .1, pic.g, pic.b, 1.);
}`

const CHUNK = 512
const SHAPES = 3

interface Level {
  geometry: InstancedBufferGeometry
  place: InstancedBufferAttribute
  more: InstancedBufferAttribute
  /** Simpler shape at the same places, for the wide shadow maps */
  twin?: InstancedBufferGeometry
}
function instanced(g: BufferGeometry, max: number, moving: boolean): Level {
  const geometry = new InstancedBufferGeometry()
  geometry.index = g.index
  for (const k of Object.keys(g.attributes)) geometry.setAttribute(k, g.attributes[k])
  const place = new InstancedBufferAttribute(new Float32Array(max * 4), 4)
  const more = new InstancedBufferAttribute(new Float32Array(max * 2), 2)
  if (moving) {
    place.setUsage(DynamicDrawUsage)
    more.setUsage(DynamicDrawUsage)
  }
  geometry.setAttribute('place', place)
  geometry.setAttribute('more', more)
  geometry.instanceCount = 0
  return { geometry, place, more }
}

/** One kind of thing in the close range: refilled as the camera moves. */
class Crowd {
  readonly levels: { far: number; shapes: Level[] }[] = []
  private readonly buckets = new Map<number, number[]>()
  private readonly s: Scatter
  private readonly y: Float32Array
  private static readonly B = 48

  constructor(s: Scatter, y: Float32Array, list: readonly number[]) {
    this.s = s
    this.y = y
    for (const k of list) {
      const key = Crowd.key(s.x[k], s.z[k])
      if (!this.buckets.has(key)) this.buckets.set(key, [])
      this.buckets.get(key)!.push(k)
    }
  }
  private static key(x: number, z: number) {
    return Math.floor((x + SIZE) / Crowd.B) * 1024 + Math.floor((z + SIZE) / Crowd.B)
  }
  fill(x: number, z: number) {
    const { s, y, levels } = this
    const far = levels[levels.length - 1].far
    const counts = levels.map(() => new Array(SHAPES).fill(0) as number[])
    const r = Math.ceil(far / Crowd.B)
    for (let a = -r; a <= r; a++) {
      for (let b = -r; b <= r; b++) {
        const list = this.buckets.get(Crowd.key(x + a * Crowd.B, z + b * Crowd.B))
        if (!list) continue
        for (const k of list) {
          const d = Math.hypot(s.x[k] - x, s.z[k] - z)
          let near = 0
          for (let l = 0; l < levels.length; l++) {
            // Levels overlap a little, so one can dissolve into the next.
            if (d < levels[l].far + 8 && d > near * 0.86 - 8) {
              const v = k % SHAPES
              const lv = levels[l].shapes[v]
              const n = counts[l][v]
              if (n < lv.place.count) {
                lv.place.setXYZW(n, s.x[k], y[k], s.z[k], s.scale[k])
                lv.more.setXY(n, s.turn[k], s.mix[k])
                counts[l][v]++
              }
            }
            near = levels[l].far
          }
        }
      }
    }
    levels.forEach((l, i) => {
      l.shapes.forEach((v, j) => {
        v.geometry.instanceCount = counts[i][j]
        if (v.twin) v.twin.instanceCount = counts[i][j]
        for (const at of [v.place, v.more]) {
          at.clearUpdateRanges()
          at.addUpdateRange(0, counts[i][j] * at.itemSize)
          at.needsUpdate = true
        }
      })
    })
  }
}

/** All trees, stones and grass of a map. */
export class Nature {
  readonly group = new Group()
  /** Dark copies for the shadow maps */
  readonly casters: Mesh[] = []
  /** Grass, which no puddle needs to show */
  readonly small: Mesh[] = []
  private readonly crowds: Crowd[] = []
  private readonly trash: { dispose(): void }[] = []
  private readonly at = new Vector2(1e9, 1e9)

  constructor(renderer: WebGLRenderer, land: Land, things: Things, look: Look, share: number) {
    const heights = (s: Scatter, sink: number) => {
      const y = new Float32Array(s.count)
      for (let k = 0; k < s.count; k++) y[k] = land.height(s.x[k], s.z[k]) - sink * s.scale[k]
      return y
    }
    const leaf = leafPicture(look.tree.kind)
    this.trash.push(leaf)
    const v3 = (c: readonly number[]) => ({ value: new Vector3(c[0], c[1], c[2]) })
    const paint = (kind: 'tree' | 'rock' | 'tuft') => ({
      uLeaf: { value: leaf as Texture },
      uLeafA: v3(kind === 'tuft' ? look.tuft.dry : look.tree.leaf[0]),
      uLeafB: v3(kind === 'tuft' ? look.tuft.tip : look.tree.leaf[1]),
      uBark: v3(kind === 'rock' ? look.rock.colour : look.tree.bark),
      uCap: v3(look.rock.cap),
      uSnow: { value: kind === 'tuft' ? look.tree.snow * 0.35 : look.tree.snow },
      uCapped: {
        value:
          kind === 'rock'
            ? look.rock.capped
            : look.tree.kind === 'basalt'
              ? 0.4
              : look.tree.snow * 0.6,
      },
      uPlant: { value: look.tree.kind === 'broadleaf' ? 2 : 1 },
      uCut: { value: kind === 'tree' && look.tree.kind !== 'basalt' ? 1 : 0 },
      uPlump: { value: look.tree.kind === 'pine' ? 0.72 : 0.8 },
      uSway: {
        value: kind === 'tuft' ? 0.35 : look.tree.kind === 'basalt' || kind === 'rock' ? 0 : 0.22,
      },
    })

    // --- Trees ---
    const { kind } = look.tree
    const shape = (k: number, near: boolean) =>
      kind === 'pine'
        ? pine(11 + k, near)
        : kind === 'basalt'
          ? basalt(21 + k, near)
          : broadleaf(31 + k, near, kind === 'shrub')
    const treeY = heights(things.tree, 0.1)
    const treeList = shown(land, things.tree, share)
    const trees = new Crowd(things.tree, treeY, treeList)
    const nearFar = kind === 'pine' ? 46 : 42
    const midFar = 205
    this.level(
      trees,
      [0, 1, 2].map((k) => shape(k, true)),
      0,
      nearFar,
      420,
      paint('tree'),
      // Shadows are soft, so the simple tree is enough to cast them.
      7,
      [0, 1, 2].map((k) => shape(k, false)),
    )
    this.level(
      trees,
      [0, 1, 2].map((k) => shape(k, false)),
      nearFar,
      midFar,
      2200,
      paint('tree'),
      1,
    )
    this.crowds.push(trees)
    this.cards(
      renderer,
      things.tree,
      treeY,
      treeList,
      [0, 1, 2].map((k) => shape(k, true)),
      midFar,
      paint('tree'),
    )

    // --- Stones ---
    const sharp = kind === 'pine' || kind === 'broadleaf' ? 0.55 : 0.95
    const rocks = new Crowd(things.rock, heights(things.rock, 0.18), shown(land, things.rock, 1))
    this.level(
      rocks,
      [0, 1, 2].map((k) => boulder(51 + k, 14, sharp)),
      0,
      60,
      500,
      paint('rock'),
      4,
    )
    this.level(
      rocks,
      [0, 1, 2].map((k) => boulder(51 + k, 6, sharp)),
      60,
      380,
      3600,
      paint('rock'),
      4,
    )
    this.crowds.push(rocks)

    // --- Grass ---
    const grass = things.tuft
    const tall: Scatter = { ...grass, scale: grass.scale.map((s) => s * look.tuft.height * 1.5) }
    const thin = [...grass.mix.keys()].filter((k) => grass.mix[k] <= share)
    const tufts = new Crowd(tall, heights(grass, 0), thin)
    this.level(
      tufts,
      [0, 1, 2].map((k) => tuft(71 + k)),
      0,
      85,
      2600,
      paint('tuft'),
      8,
    )
    this.crowds.push(tufts)
  }

  /** `skip` marks the shadow maps this level stays out of, one bit each. */
  private level(
    crowd: Crowd,
    shapes: BufferGeometry[],
    near: number,
    far: number,
    max: number,
    paint: Record<string, { value: unknown }>,
    skip: number,
    simple?: BufferGeometry[],
  ) {
    const uniforms = { ...U, ...paint, uRange: { value: new Vector2(near, far) } }
    const material = new ShaderMaterial({
      uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: 2,
      alphaToCoverage: true,
    })
    const dark = new ShaderMaterial({
      uniforms,
      vertexShader: CAST_VERT,
      fragmentShader: CAST_FRAG,
      side: 2,
    })
    const solid = new ShaderMaterial({
      uniforms,
      vertexShader: SOLID_VERT,
      fragmentShader: SOLID_FRAG,
      side: 2,
    })
    this.trash.push(material, dark, solid)
    const cast = (g: InstancedBufferGeometry, m: ShaderMaterial, out: number) => {
      const c = new Mesh(g, m)
      c.frustumCulled = false
      c.userData.skip = out
      this.casters.push(c)
    }
    const levels = shapes.map((g, k) => {
      const l = instanced(g, max, true)
      const mesh = new Mesh(l.geometry, material)
      mesh.frustumCulled = false
      this.group.add(mesh)
      if (skip === 8) this.small.push(mesh)
      else if (!simple) {
        if ((skip | 4) !== 7) cast(l.geometry, dark, skip | 4)
        if (!(skip & 4)) cast(l.geometry, solid, 3)
      }
      if (simple) {
        l.twin = instanced(simple[k], 1, true).geometry
        l.twin.setAttribute('place', l.place)
        l.twin.setAttribute('more', l.more)
        cast(l.twin, dark, 4)
        cast(l.twin, solid, 3)
        this.trash.push(l.twin)
      }
      this.trash.push(l.geometry)
      return l
    })
    crowd.levels.push({ far, shapes: levels })
  }

  /** Distant trees: photographs of the real models, in squares that are skipped when out of view. */
  private cards(
    renderer: WebGLRenderer,
    s: Scatter,
    y: Float32Array,
    list: readonly number[],
    shapes: BufferGeometry[],
    near: number,
    paint: Record<string, { value: unknown }>,
  ) {
    const quad = new PlaneGeometry(1, 1)
    const chunks = SIZE / CHUNK
    shapes.forEach((shape, v) => {
      shape.computeBoundingBox()
      const box = shape.boundingBox!
      const w = 2 * Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z)
      const h = box.max.y + 0.6
      const shot = (bump: number) => {
        const t = new WebGLRenderTarget(256, 512, {
          minFilter: LinearMipmapLinearFilter,
          magFilter: LinearFilter,
          generateMipmaps: true,
        })
        const scene = new Scene()
        const m = new ShaderMaterial({
          uniforms: { uLeaf: paint.uLeaf, uCut: paint.uCut, uBump: { value: bump } },
          vertexShader: SHOT_VERT,
          fragmentShader: SHOT_FRAG,
          side: 2,
        })
        scene.add(new Mesh(shape, m))
        const cam = new OrthographicCamera(-w / 2, w / 2, h - 0.6, -0.6, 0, 40)
        cam.position.z = 20
        renderer.setRenderTarget(t)
        renderer.clear()
        renderer.render(scene, cam)
        renderer.setRenderTarget(null)
        m.dispose()
        this.trash.push(t)
        return t.texture
      }
      const material = new ShaderMaterial({
        uniforms: {
          ...U,
          ...paint,
          uPic: { value: shot(0) },
          uBump: { value: shot(1) },
          uCard: { value: new Vector2(w, h) },
          uRange: { value: new Vector2(near, 1e5) },
        },
        vertexShader: CARD_VERT,
        fragmentShader: CARD_FRAG,
        side: 2,
        alphaToCoverage: true,
      })
      this.trash.push(material)
      const lists: number[][] = Array.from({ length: chunks * chunks }, () => [])
      for (const k of list) {
        if (k % SHAPES !== v) continue
        const cx = Math.floor((s.x[k] + SIZE / 2) / CHUNK)
        const cz = Math.floor((s.z[k] + SIZE / 2) / CHUNK)
        lists[cz * chunks + cx]?.push(k)
      }
      lists.forEach((mine, c) => {
        if (!mine.length) return
        const l = instanced(quad, mine.length, false)
        let lo = 1e9
        let hi = -1e9
        mine.forEach((k, n) => {
          l.place.setXYZW(n, s.x[k], y[k], s.z[k], s.scale[k])
          l.more.setXY(n, s.turn[k], s.mix[k])
          lo = Math.min(lo, y[k])
          hi = Math.max(hi, y[k] + 16)
        })
        l.geometry.instanceCount = mine.length
        const mid = new Vector3(
          ((c % chunks) + 0.5) * CHUNK - SIZE / 2,
          (lo + hi) / 2,
          (Math.floor(c / chunks) + 0.5) * CHUNK - SIZE / 2,
        )
        l.geometry.boundingSphere = new Sphere(mid, Math.hypot(CHUNK * 0.72, (hi - lo) / 2))
        const mesh = new Mesh(l.geometry, material)
        this.group.add(mesh)
        this.trash.push(l.geometry)
      })
    })
  }

  update(x: number, z: number) {
    if (Math.hypot(x - this.at.x, z - this.at.y) < 5) return
    this.at.set(x, z)
    for (const c of this.crowds) c.fill(x, z)
  }
  dispose() {
    for (const t of this.trash) t.dispose()
  }
}
