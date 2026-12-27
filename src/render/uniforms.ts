import {
  Color,
  type CubeTexture,
  type DepthTexture,
  Matrix4,
  type Texture,
  Vector2,
  Vector3,
  Vector4,
} from 'three'

const v = <T>(value: T) => ({ value })

/** Values every shader may read. One object each, shared by reference. */
export const U = {
  uTime: v(0),
  uCam: v(new Vector3()),
  /** Towards the sun or moon */
  uSun: v(new Vector3(0, 1, 0)),
  uSunCol: v(new Color()),
  uZenith: v(new Color()),
  uHorizon: v(new Color()),
  /** Sky close to the sun */
  uGlow: v(new Color()),
  /** Light bounced up from the ground */
  uBounce: v(new Color()),
  uCloud: v(new Vector4()),
  uStars: v(0),
  uEnv: v<CubeTexture | Texture | null>(null),

  uHeights: v<Texture | null>(null),
  /** Normal x and z, height of the hill shadow above ground, metres from the road centre */
  uGround: v<Texture | null>(null),
  /** Tree cover, road guard */
  uCover: v<Texture | null>(null),
  uWater: v(-1e4),

  uShadowMap: v<DepthTexture | null>(null),
  uShadowMat: v([new Matrix4(), new Matrix4(), new Matrix4()]),
  uShadowFar: v(new Vector3()),
  uShadowTexel: v(new Vector3()),
  uShadowSize: v(new Vector2(1, 1)),

  uTrail: v<Texture | null>(null),
  /** Centre x and z, width in metres, texel size in metres */
  uTrailBox: v(new Vector4(0, 0, 1, 1)),

  uMirror: v<Texture | null>(null),
  uMirrorMat: v(new Matrix4()),
  uMirrorOn: v(0),
  /** Height of the mirror plane */
  uMirrorY: v(0),
  /** Plane used to clip the mirrored view: normal and offset */
  uClip: v(new Vector4(0, 0, 0, 1)),

  /** Position and heading of each car, for the soft dark patch under it */
  uCars: v([new Vector4(), new Vector4(), new Vector4(), new Vector4()]),
  uCarsUp: v([new Vector3(), new Vector3(), new Vector3(), new Vector3()]),
  /** Player's headlights: position, direction, strength */
  uLampPos: v(new Vector3()),
  uLampDir: v(new Vector3(0, 0, 1)),
  uLamp: v(0),
  uWind: v(new Vector2(1, 0)),
  uWet: v(0),
  /** 0 slow, 1 so fast that tiny details would only streak */
  uRush: v(0),
}
