import {
  BoxGeometry,
  CubeCamera,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  Scene,
  ShaderMaterial,
  WebGLCubeRenderTarget,
  type WebGLRenderer,
} from 'three'
import { NOISE, SKY } from '../render/glsl'
import { U } from '../render/uniforms'

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
  gl_Position = p.xyww;
}`
const FRAG = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec4 uCloud;
uniform float uStars, uTime, uProbe;
${NOISE}
${SKY}
float cloudAt(vec2 p, int n) {
  float big = fbm(p * .55, 3);
  float d = fbm(p + vec2(fbm(p * 1.7, 3)) * .9, n);
  return smoothstep(1. - uCloud.x - uCloud.z * .25, 1. - uCloud.x + uCloud.z * .4, d * .7 + big * .42);
}
void main() {
  vec3 d = normalize(vDir);
  vec3 c = skyBase(d);
  float s = max(dot(d, uSun), 0.);
  if (uStars > 0. && d.y > 0.) {
    vec3 q = d * 260., id = floor(q);
    vec3 r = hash33(id);
    float dot_ = smoothstep(.42, .0, length(fract(q) - .5 - (r - .5) * .4));
    c += uStars * dot_ * step(.985, r.x) * (.4 + r.y * 1.4) * smoothstep(.05, .5, d.y);
  }
  // A thin sheet of cloud high above, lit from behind near the sun.
  if (d.y > .008) {
    vec2 p = d.xz / (d.y + .13) * uCloud.y * 1.15 + vec2(uTime * .004, 0.);
    float k = cloudAt(p, 6);
    float thick = cloudAt(p + normalize(uSun.xz) * .16, 4);
    vec3 lit = uSunCol * .15 * uCloud.w * (1. - thick * .62) * (.55 + 1.6 * pow(s, 6.));
    vec3 cloud = mix(uHorizon, uZenith, .35) * uCloud.w * (1. - thick * .25) + lit;
    c = mix(c, cloud, k * smoothstep(.01, .2, d.y) * .82);
    c += uSunCol * pow(s, 500.) * 1.6 * (1. - k * .8);
  }
  if (uProbe > .5) {
    // What the paint sees below the horizon: ground, and a dark uneven tree line.
    float a = atan(d.x, d.z);
    float line = .045 + .05 * vnoise(vec2(a * 9., 1.)) + .03 * vnoise(vec2(a * 40., 4.));
    vec3 ground = uBounce * (.55 + .5 * max(dot(normalize(d.xz), normalize(uSun.xz)), 0.));
    float t = smoothstep(line + .012, line - .012, d.y) * smoothstep(-.03, .0, d.y);
    c = mix(c, uHorizon * .16 + uZenith * .05, t * .85);
    c = mix(c, ground, smoothstep(.0, -.035, d.y));
  } else c += uGlow * .0;
  gl_FragColor = vec4(min(c, vec3(40.)), 1.);
}`

const paint = (probe: number) =>
  new ShaderMaterial({
    uniforms: { ...U, uProbe: { value: probe } },
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: 2,
    depthWrite: false,
  })

export class Sky {
  readonly mesh: Mesh
  private readonly env = new WebGLCubeRenderTarget(256, {
    type: HalfFloatType,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
  })

  constructor() {
    this.mesh = new Mesh(new BoxGeometry(2, 2, 2), paint(0))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 10
  }

  /** Paints the sky into a cube that lights and reflects in everything else. */
  light(renderer: WebGLRenderer) {
    const scene = new Scene()
    const m = paint(1)
    const probe = new Mesh(this.mesh.geometry, m)
    probe.frustumCulled = false
    scene.add(probe)
    const cam = new CubeCamera(0.1, 10, this.env)
    cam.update(renderer, scene)
    m.dispose()
    U.uEnv.value = this.env.texture
  }
}
