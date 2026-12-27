import {
  BufferGeometry,
  CustomBlending,
  DynamicDrawUsage,
  Float32BufferAttribute,
  HalfFloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  MaxEquation,
  Mesh,
  OneFactor,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three'
import { U } from './uniforms'

/** Pieces of track kept: enough for four cars over a whole race. */
const MAX = 150000
const VERT = /* glsl */ `
attribute vec4 a, b;
uniform vec4 uTrailBox;
varying vec2 vAt;
varying vec2 vStrength;
varying float vWide;
void main() {
  // From one wheel position to the next, a little longer so pieces join up.
  vec2 d = b.xy - a.xy;
  float l = max(length(d), .001);
  vec2 f = d / l, r = vec2(f.y, -f.x);
  float w = a.w;
  vec2 p = mix(a.xy, b.xy, position.y) + f * (position.y * 2. - 1.) * .07 + r * position.x * (w + .2);
  vAt = vec2(position.x * (w + .2), position.y);
  vWide = w;
  vStrength = mix(vec2(a.z), vec2(b.z), position.y);
  vStrength.y = b.w;
  vec2 u = (p - uTrailBox.xy) / uTrailBox.z * 2.;
  gl_Position = max(abs(a.x - uTrailBox.x), abs(a.y - uTrailBox.y)) > uTrailBox.z * .5 + 2.
    ? vec4(2., 2., 2., 1.) : vec4(u, 0., 1.);
}`
const FRAG = /* glsl */ `
varying vec2 vAt;
varying vec2 vStrength;
varying float vWide;
void main() {
  float x = abs(vAt.x);
  float dip = smoothstep(vWide + .02, vWide - .05, x);
  float edge = smoothstep(vWide - .03, vWide + .05, x) * smoothstep(vWide + .2, vWide + .08, x);
  gl_FragColor = vec4(dip * vStrength.x, edge * vStrength.x, dip * vStrength.y, 1.);
}`

const picture = (size: number) =>
  new WebGLRenderTarget(size, size, {
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
  })

/**
 * Every tyre mark of the race, kept as a list and redrawn around the camera.
 * Marks never fade, and a rival's marks are there when you reach them.
 */
export class Trails {
  private target: WebGLRenderTarget
  private readonly scene = new Scene()
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly a = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4)
  private readonly b = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4)
  private readonly geometry = new InstancedBufferGeometry()
  private readonly last = new Map<number, [number, number, number]>()
  private readonly width: number
  private size: number
  private from = 0
  private fresh = 0
  count = 0

  constructor(size: number, width: number) {
    this.size = size
    this.width = width
    this.target = picture(size)
    U.uTrail.value = this.target.texture
    const quad = new BufferGeometry()
    quad.setAttribute(
      'position',
      new Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3),
    )
    this.geometry.setAttribute('position', quad.getAttribute('position'))
    this.geometry.setIndex([0, 1, 2, 0, 2, 3])
    for (const [name, at] of [
      ['a', this.a],
      ['b', this.b],
    ] as const) {
      at.setUsage(DynamicDrawUsage)
      this.geometry.setAttribute(name, at)
    }
    this.geometry.instanceCount = 0
    const mesh = new Mesh(
      this.geometry,
      new ShaderMaterial({
        uniforms: { uTrailBox: U.uTrailBox },
        vertexShader: VERT,
        fragmentShader: FRAG,
        side: 2,
        depthTest: false,
        depthWrite: false,
        blending: CustomBlending,
        blendEquation: MaxEquation,
        blendSrc: OneFactor,
        blendDst: OneFactor,
      }),
    )
    mesh.frustumCulled = false
    this.scene.add(mesh)
  }

  /** Sharper or coarser, with every mark kept. */
  resize(size: number) {
    if (size === this.size) return
    this.target.dispose()
    this.size = size
    this.target = picture(size)
    U.uTrail.value = this.target.texture
  }

  clear() {
    this.count = this.from = this.fresh = 0
    this.geometry.instanceCount = 0
    this.last.clear()
  }
  /** The wheel left the ground, so the next mark starts fresh. */
  lift(wheel: number) {
    this.last.delete(wheel)
  }
  /** Wheel `id` is now at x, z. depth 0 to 1, bare 0 to 1 is how far it dug down. */
  press(id: number, x: number, z: number, depth: number, bare: number, half: number) {
    const was = this.last.get(id)
    if (!was) {
      this.last.set(id, [x, z, depth])
      return
    }
    const d = Math.hypot(x - was[0], z - was[1])
    if (d < 0.5) return
    if (d < 6) {
      const k = this.from
      this.a.setXYZW(k, was[0], was[1], was[2], half)
      this.b.setXYZW(k, x, z, depth, bare)
      this.from = (k + 1) % MAX
      this.count = Math.min(MAX, this.count + 1)
      this.fresh++
    }
    was[0] = x
    was[1] = z
    was[2] = depth
  }

  render(renderer: WebGLRenderer, x: number, z: number) {
    if (this.fresh) {
      for (const at of [this.a, this.b]) {
        const start = this.from - this.fresh
        if (start >= 0) at.addUpdateRange(start * 4, this.fresh * 4)
        at.needsUpdate = true
      }
      this.fresh = 0
    }
    this.geometry.instanceCount = this.count
    const texel = this.width / this.size
    U.uTrailBox.value.set(
      Math.round(x / texel) * texel,
      Math.round(z / texel) * texel,
      this.width,
      texel,
    )
    renderer.setRenderTarget(this.target)
    renderer.clear()
    renderer.render(this.scene, this.camera)
    for (const at of [this.a, this.b]) at.clearUpdateRanges()
  }
}
