import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  NoColorSpace,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from 'three'
import { LIGHT, NOISE, SHADOW, SKY } from '../render/glsl'
import { U } from '../render/uniforms'
import type { Land } from '../sim/land'
import { type Route, STEP } from '../sim/route'
import type { Look } from './looks'
import { HEIGHT, HILLSHADE } from './terrain'

const VERT = /* glsl */ `
attribute vec3 tint;
varying vec3 vPos, vNor, vTint;
varying vec2 vUv;
void main() {
  vPos = position; vNor = normal; vTint = tint; vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
}`
const FRAG = /* glsl */ `
precision highp float;
varying vec3 vPos, vNor, vTint;
varying vec2 vUv;
uniform vec3 uCam, uDirtCol;
uniform vec4 uClip;
uniform float uSnowy, uWater;
uniform sampler2D uSigns;
${NOISE}
${SKY}
${SHADOW}
${LIGHT}
${HEIGHT}
${HILLSHADE}
void main() {
  if (dot(vec4(vPos, 1.), uClip) < 0.) discard;
  Surf s;
  s.albedo = vTint; s.metal = 0.; s.rough = .62; s.thin = 0.; s.through = vec3(1);
  if (vUv.x >= 0.) {
    vec4 t = texture2D(uSigns, vUv);
    s.albedo = pow(t.rgb, vec3(2.2)); s.rough = .5; s.thin = .25;
  }
  vec3 n = normalize(vNor);
  float above = vPos.y - heightAt(vPos.xz);
  float g = vnoise3(vPos * 6.) * .6 + vnoise3(vPos * 19.) * .4;
  float dirt = smoothstep(.55, .8, g * .7 + smoothstep(1.1, .0, above) * .55 + n.y * uSnowy * .5);
  s.albedo = mix(s.albedo, uDirtCol, dirt * .85); s.rough = mix(s.rough, .85, dirt);
  s.n = n; s.ao = .55 + .45 * smoothstep(0., 1., above);
  float d = distance(vPos, uCam);
  float sun = hillLight(vPos.xz, above) * sunShadow(vPos, n, d, ign(gl_FragCoord.xy), 8);
  vec3 c = shade(s, vPos, normalize(uCam - vPos), sun);
  // Reflective tape answers your own headlights
  if (vUv.x >= 0.) c += s.albedo * lampAt(vPos) * 2.5;
  gl_FragColor = vec4(c, 1.);
}`

/** Collects simple shapes into one mesh. */
class Kit {
  readonly pos: number[] = []
  readonly nor: number[] = []
  readonly uv: number[] = []
  readonly tint: number[] = []
  readonly index: number[] = []

  add(
    g: BufferGeometry,
    m: Matrix4,
    tint: readonly [number, number, number],
    box?: readonly number[],
  ) {
    const p = g.getAttribute('position')
    const n = g.getAttribute('normal')
    const u = g.getAttribute('uv')
    const base = this.pos.length / 3
    const v = new Vector3()
    for (let k = 0; k < p.count; k++) {
      v.fromBufferAttribute(p, k).applyMatrix4(m)
      this.pos.push(v.x, v.y, v.z)
      v.fromBufferAttribute(n, k).transformDirection(m)
      this.nor.push(v.x, v.y, v.z)
      this.tint.push(...tint)
      if (box)
        this.uv.push(box[0] + (box[2] - box[0]) * u.getX(k), box[1] + (box[3] - box[1]) * u.getY(k))
      else this.uv.push(-1, -1)
    }
    const ix = g.index!
    for (let k = 0; k < ix.count; k++) this.index.push(base + ix.getX(k))
  }
  build() {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new Float32BufferAttribute(this.nor, 3))
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2))
    g.setAttribute('tint', new Float32BufferAttribute(this.tint, 3))
    g.setIndex(this.index)
    return g
  }
}

const START = [0, 0.75, 1, 1] as const
const FINISH = [0, 0.5, 1, 0.75] as const
const LEFT = [0, 0, 0.5, 0.5] as const
const RIGHT = [0.5, 0, 1, 0.5] as const

function signs(accent: string) {
  const c = document.createElement('canvas')
  c.width = c.height = 1024
  const g = c.getContext('2d')!
  const banner = (y: number, text: string, fill: string, ink: string) => {
    g.fillStyle = fill
    g.fillRect(0, y, 1024, 256)
    g.fillStyle = ink
    g.font = '700 176px Barlow, sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(text, 512, y + 136)
    for (const x of [0, 928]) {
      for (let a = 0; a < 3; a++)
        for (let b = 0; b < 8; b++) if ((a + b) % 2) g.fillRect(x + a * 32, y + b * 32, 32, 32)
    }
  }
  banner(0, 'START', '#eeece5', '#15161a')
  banner(256, 'FINISH', accent, '#15161a')
  for (const [x, dir] of [
    [0, -1],
    [512, 1],
  ] as const) {
    g.fillStyle = '#15161a'
    g.fillRect(x, 512, 512, 512)
    g.strokeStyle = '#f1efe8'
    g.lineWidth = 74
    g.lineJoin = 'miter'
    for (const k of [-1, 1]) {
      const m = x + 256 + k * 96
      g.beginPath()
      g.moveTo(m - dir * 66, 590)
      g.lineTo(m + dir * 66, 768)
      g.lineTo(m - dir * 66, 946)
      g.stroke()
    }
  }
  const t = new CanvasTexture(c)
  t.colorSpace = NoColorSpace
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = 8
  return t
}

/** Start and finish gates, bend signs and marker posts of one route. */
export class Props {
  readonly group = new Group()
  readonly cast: Mesh
  private readonly trash: { dispose(): void }[] = []

  constructor(land: Land, route: Route, look: Look, accent: string) {
    const kit = new Kit()
    const box = new BoxGeometry(1, 1, 1)
    const pole = new CylinderGeometry(0.5, 0.5, 1, 7)
    const sheet = new PlaneGeometry(1, 1)
    const up = new Vector3(0, 1, 0)
    const q = new Quaternion()
    const put = (
      g: BufferGeometry,
      s: number,
      side: number,
      lift: number,
      size: [number, number, number],
      tint: readonly [number, number, number],
      turn = 0,
      pic?: readonly number[],
      level = false,
      on = 0,
    ) => {
      const p = route.at(s, side)
      const y = level ? p.y : land.height(p.x, p.z)
      q.setFromAxisAngle(up, Math.atan2(p.tx, p.tz) + turn)
      const at = new Vector3(p.x + p.tx * on, y + lift, p.z + p.tz * on)
      kit.add(g, new Matrix4().compose(at, q, new Vector3(...size)), tint, pic)
    }
    const steel = [0.09, 0.095, 0.1] as const
    for (const [s, pic] of [
      [route.start, START],
      [route.finish, FINISH],
    ] as const) {
      const w = route.half + 1.7
      for (const side of [w, -w]) {
        for (const d of [-0.3, 0.3])
          put(pole, s, side, 2.4, [0.09, 6.4, 0.09], steel, 0, undefined, false, d)
        for (let k = 0; k < 6; k++) put(box, s, side, 0.6 + k * 0.85, [0.045, 0.045, 0.6], steel)
        put(box, s, side, 0.12, [0.8, 0.42, 1.3], [0.42, 0.42, 0.4])
      }
      for (const y of [4.55, 5.75])
        put(box, s, 0, y, [w * 2, 0.08, 0.08], steel, 0, undefined, true)
      // Written on both sides
      put(sheet, s, 0, 5.15, [w * 2 - 0.3, 1.12, 1], [1, 1, 1], Math.PI, pic, true, -0.06)
      put(sheet, s, 0, 5.15, [w * 2 - 0.3, 1.12, 1], [1, 1, 1], 0, pic, true, 0.06)
    }
    // Arrow boards on the outside of tight bends
    let last = 0
    for (let i = 12; i < route.n - 12; i++) {
      const s = i * STEP
      const b = Math.abs(route.bend[i])
      if (b < 0.0125 || s - last < 16 || s < route.start + 40 || s > route.finish - 20) continue
      if (b < Math.abs(route.bend[i - 1]) * 0.7) continue
      last = s
      const left = route.bend[i] > 0
      const side = (route.half + 2.3) * (left ? -1 : 1)
      const face = Math.PI + (left ? 0.35 : -0.35)
      put(sheet, s, side, 1.05, [1.15, 0.8, 1], [1, 1, 1], face, left ? LEFT : RIGHT)
      put(box, s, side, 1.05, [1.17, 0.82, 0.03], steel, face, undefined, false, 0.03)
      for (const d of [-0.4, 0.4])
        put(pole, s, side + d, 0.4, [0.05, 1.5, 0.05], [0.3, 0.29, 0.27], 0, undefined, false, 0.06)
    }
    // Marker posts, so the road's edge can be read far ahead
    for (let s = route.start + 25; s < route.finish; s += 34) {
      for (const k of [1, -1]) {
        const side = (route.half + 1.25) * k
        put(pole, s, side, 0.45, [0.055, 1.3, 0.055], [0.5, 0.49, 0.46])
        put(pole, s, side, 0.98, [0.062, 0.2, 0.062], k > 0 ? [0.75, 0.12, 0.02] : [0.7, 0.7, 0.68])
      }
    }
    const g = kit.build()
    const pic = signs(accent)
    const m = new ShaderMaterial({
      uniforms: {
        ...U,
        uSigns: { value: pic },
        uDirtCol: { value: new Vector3(...look.dirt.colour) },
        uSnowy: { value: look.dirt.snow },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: 2,
    })
    const mesh = new Mesh(g, m)
    mesh.frustumCulled = false
    this.group.add(mesh)
    const dark = new ShaderMaterial({
      vertexShader:
        'void main() { gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
      fragmentShader: 'void main() { gl_FragColor = vec4(1.); }',
      side: 2,
    })
    this.cast = new Mesh(g, dark)
    this.cast.frustumCulled = false
    this.trash.push(g, pic, m, dark, box, pole, sheet)
  }
  dispose() {
    for (const t of this.trash) t.dispose()
  }
}
