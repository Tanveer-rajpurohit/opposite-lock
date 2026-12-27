import {
  BufferGeometry,
  Float32BufferAttribute,
  GLSL3,
  type IUniform,
  Mesh,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three'
import { FULLSCREEN } from './glsl'

const shape = new BufferGeometry()
shape.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
shape.setAttribute('uv', new Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2))
const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)

/** One full-screen step of image work. */
export class Pass {
  readonly material: ShaderMaterial
  private readonly scene = new Scene()

  constructor(uniforms: Record<string, IUniform>, fragment: string, extra = {}) {
    this.material = new ShaderMaterial({
      uniforms,
      vertexShader: FULLSCREEN,
      fragmentShader: fragment,
      depthTest: false,
      depthWrite: false,
      ...extra,
    })
    const mesh = new Mesh(shape, this.material)
    mesh.frustumCulled = false
    this.scene.add(mesh)
  }
  run(renderer: WebGLRenderer, target: WebGLRenderTarget | null, layer = 0) {
    renderer.setRenderTarget(target, layer)
    renderer.render(this.scene, camera)
  }
  /** Starts compiling without waiting for it. */
  warm(renderer: WebGLRenderer, target: WebGLRenderTarget | null) {
    renderer.setRenderTarget(target)
    return renderer.compileAsync(this.scene, camera)
  }
  dispose() {
    this.material.dispose()
  }
}
export const MRT = { glslVersion: GLSL3 }
