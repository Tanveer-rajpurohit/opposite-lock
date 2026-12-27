import {
  DepthTexture,
  LessEqualCompare,
  LinearFilter,
  Matrix4,
  NearestFilter,
  OrthographicCamera,
  type PerspectiveCamera,
  RedFormat,
  type Scene,
  UnsignedIntType,
  Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three'
import { U } from './uniforms'

const BIAS = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)

/** Three sun shadow maps side by side: sharp near the car, wide in the distance. */
export class Shadows {
  private readonly target: WebGLRenderTarget
  private readonly cams = [0, 1, 2].map(() => new OrthographicCamera())
  private readonly size: number
  private readonly far: readonly [number, number, number]
  private frame = 0
  private readonly mid = new Vector3()
  private readonly look = new Vector3()

  constructor(size: number, far: readonly [number, number, number]) {
    this.size = size
    this.far = far
    const depth = new DepthTexture(size * 3, size, UnsignedIntType)
    depth.compareFunction = LessEqualCompare
    depth.minFilter = depth.magFilter = LinearFilter
    this.target = new WebGLRenderTarget(size * 3, size, {
      format: RedFormat,
      depthTexture: depth,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
    })
    U.uShadowMap.value = depth
    U.uShadowFar.value.set(...far)
    U.uShadowSize.value.set(1 / size, 1 / size)
  }

  /** `casters` holds simple dark copies of everything that throws a shadow. */
  render(renderer: WebGLRenderer, casters: Scene, camera: PerspectiveCamera) {
    this.frame++
    const { size, target, mid, look } = this
    camera.getWorldDirection(look)
    look.y = 0
    look.normalize()
    renderer.setRenderTarget(target)
    let near = 0
    for (let c = 0; c < 3; c++) {
      const cam = this.cams[c]
      const from = near
      near = this.far[c]
      // The widest map moves little on screen, so every other frame is enough.
      if (c === 2 && this.frame > 2 && this.frame % 2) continue
      const half = this.far[c]
      const r = c === 0 ? half * 0.86 : half * 0.8
      mid.copy(camera.position).addScaledVector(look, c === 0 ? half * 0.52 : (from + half) * 0.42)
      const texel = (2 * r) / size
      cam.left = cam.bottom = -r
      cam.right = cam.top = r
      cam.near = 0
      cam.far = 1400
      cam.position.copy(U.uSun.value)
      cam.up.set(0, 1, 0)
      cam.lookAt(0, 0, 0)
      cam.updateMatrixWorld()
      // Move in whole texels, or shadow edges crawl as the car drives.
      mid.applyMatrix4(cam.matrixWorldInverse)
      mid.x = Math.round(mid.x / texel) * texel
      mid.y = Math.round(mid.y / texel) * texel
      mid.applyMatrix4(cam.matrixWorld)
      cam.position.copy(mid).addScaledVector(U.uSun.value, 700)
      cam.updateMatrixWorld()
      cam.updateProjectionMatrix()
      U.uShadowMat.value[c]
        .multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
        .premultiply(BIAS)
      U.uShadowTexel.value.setComponent(c, texel)
      target.viewport.set(c * size, 0, size, size)
      target.scissor.set(c * size, 0, size, size)
      target.scissorTest = true
      renderer.setRenderTarget(target)
      renderer.clear()
      casters.userData.cascade = c
      for (const o of casters.children) o.visible = !((o.userData.skip ?? 0) & (1 << c))
      renderer.render(casters, cam)
    }
  }
  dispose() {
    this.target.depthTexture?.dispose()
    this.target.dispose()
  }
}
