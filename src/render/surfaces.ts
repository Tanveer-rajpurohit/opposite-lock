import {
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  NearestFilter,
  RepeatWrapping,
  type Texture,
  WebGLArrayRenderTarget,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three'
import { Pass } from './pass'

/** Every ground material that can be made. The order matches the shader below. */
export const RECIPES = [
  'packedSnow',
  'powder',
  'rock',
  'asphalt',
  'litter',
  'gravel',
  'dune',
  'blackSand',
  'moss',
  'strata',
] as const
export type Recipe = (typeof RECIPES)[number]

const TILE_NOISE = /* glsl */ `
float h2(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hv(vec2 p) { return vec2(h2(p), h2(p + 71.7)); }
/** Noise that repeats every w cells */
float n(vec2 p, float w) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6. - 15.) + 10.);
  #define C(o) h2(mod(i + o, w))
  return mix(mix(C(vec2(0)), C(vec2(1, 0)), f.x), mix(C(vec2(0, 1)), C(vec2(1)), f.x), f.y);
}
float fb(vec2 u, float w, int k) {
  float s = 0., a = .5, t = 0.;
  for (int i = 0; i < k; i++) { s += n(u * w + float(i) * 3.7, w) * a; t += a; a *= .5; w *= 2.; }
  return s / t;
}
/** Nearest and second nearest scattered point: stones, cracks, leaves. z is a random number per cell */
vec3 cells(vec2 u, float w) {
  vec2 p = u * w, i = floor(p), f = fract(p);
  float a = 9., b = 9., id = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y), c = mod(i + g, w);
    float d = length(g + hv(c) - f);
    if (d < a) { b = a; a = d; id = h2(c + 9.1); } else b = min(b, d);
  }
  return vec3(a, b, id);
}
`

/** Height of each material in one tile. Everything else is worked out from this. */
const HEIGHT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform int uKind;
${TILE_NOISE}
float leaf(vec2 u, float w, out float id) {
  vec2 p = u * w, i = floor(p), f = fract(p);
  float top = 0.; id = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y), c = mod(i + g, w);
    vec2 d = g + hv(c) - f;
    float a = h2(c + 4.) * 6.283;
    d = mat2(cos(a), sin(a), -sin(a), cos(a)) * d;
    d.x *= 1.9;
    float l = length(d) * (1. + .18 * sin(atan(d.y, d.x) * 6.));
    float k = smoothstep(.62, .5, l) * (.45 + .55 * h2(c + 8.) + d.y * .3 - abs(d.x) * .25);
    if (k > top) { top = k; id = h2(c + 2.); }
  }
  return top;
}
void main() {
  vec2 u = vUv;
  float h = 0., m = 0.;
  vec2 bend = vec2(fb(u + .3, 4., 4), fb(u + .7, 4., 4)) - .5;
  if (uKind == 0) {
    h = fb(u, 6., 6) * .5 + fb(u * vec2(1, 1), 48., 3) * .22;
    vec3 c = cells(u + bend * .03, 26.);
    h += smoothstep(.35, .0, c.x) * .25 * step(.45, c.z);
    m = fb(u + .5, 5., 4);
  } else if (uKind == 1) {
    // Wind ripples, long in one direction, with a finer grain over them.
    float r = u.y * 14. + bend.x * 7. + fb(u, 3., 3) * 2.;
    float w = fract(r); w = w < .72 ? w / .72 : (1. - w) / .28;
    h = fb(u, 4., 5) * .62 + w * .1 * smoothstep(.35, .65, fb(u + .2, 3., 3)) + fb(u, 64., 3) * .14;
    m = fb(u + .5, 40., 2);
  } else if (uKind == 2) {
    float a = 1. - abs(fb(u + bend * .12, 4., 6) * 2. - 1.);
    vec3 c = cells(u + bend * .16, 5.), d = cells(u + bend * .1, 13.);
    h = a * .45 + smoothstep(0., .22, c.y - c.x) * .3 + smoothstep(0., .14, d.y - d.x) * .12 + fb(u, 32., 4) * .2;
    m = c.z * .6 + fb(u, 8., 4) * .4;
  } else if (uKind == 3) {
    vec3 c = cells(u, 88.), d = cells(u + .37, 60.);
    h = .5 + (1. - smoothstep(.1, .5, c.x)) * .2 + (1. - smoothstep(.1, .55, d.x)) * .16 + fb(u, 6., 4) * .3;
    vec3 k = cells(u + bend * .22, 4.);
    float crack = smoothstep(.028, .0, k.y - k.x) * smoothstep(.42, .62, fb(u + .1, 3., 3));
    h -= crack * .5;
    m = c.z * .6 + d.z * .4 - crack;
  } else if (uKind == 4) {
    float a, b, c;
    float l0 = leaf(u, 12., a), l1 = leaf(u + .31, 17., b), l2 = leaf(u + .63, 23., c);
    h = fb(u, 16., 4) * .22; m = .02;
    if (l2 * .7 > h) { h = l2 * .7; m = .1 + c * .9; }
    if (l1 * .85 > h) { h = l1 * .85; m = .1 + b * .9; }
    if (l0 > h) { h = l0; m = .1 + a * .9; }
  } else if (uKind == 5) {
    vec3 a = cells(u, 18.), b = cells(u + .4, 38.), c = cells(u + .8, 74.);
    float s0 = sqrt(max(0., 1. - a.x * a.x * 5.)) * step(.62, a.z);
    float s1 = sqrt(max(0., 1. - b.x * b.x * 4.5)) * step(.4, b.z) * .55;
    float s2 = sqrt(max(0., 1. - c.x * c.x * 4.)) * .3;
    h = max(max(s0, s1), s2) * .72 + fb(u, 5., 5) * .32;
    m = s0 >= max(s1, s2) && s0 > 0. ? a.z : s1 >= s2 ? b.z : c.z;
  } else if (uKind == 6) {
    float r = u.x * 22. + bend.y * 12. + fb(u + .4, 3., 3) * 3.;
    float w = fract(r); w = w < .68 ? w / .68 : (1. - w) / .32;
    h = w * .34 * smoothstep(.3, .6, fb(u, 3., 3)) + fb(u, 5., 5) * .42 + fb(u, 90., 2) * .16;
    vec3 c = cells(u, 30.);
    float s = sqrt(max(0., 1. - c.x * c.x * 14.)) * step(.88, c.z);
    h += s * .3; m = s > 0. ? c.z : fb(u, 40., 3) * .5;
  } else if (uKind == 7) {
    vec3 a = cells(u, 26.), b = cells(u + .3, 60.);
    float s0 = sqrt(max(0., 1. - a.x * a.x * 7.)) * step(.72, a.z);
    float s1 = sqrt(max(0., 1. - b.x * b.x * 5.)) * step(.5, b.z) * .4;
    h = max(s0, s1) * .6 + fb(u, 4., 6) * .4 + fb(u, 110., 2) * .1;
    m = max(s0, s1) > .05 ? .5 + .5 * a.z : fb(u, 50., 2) * .4;
  } else if (uKind == 8) {
    vec3 a = cells(u + bend * .06, 9.), b = cells(u, 44.);
    h = sqrt(max(0., 1. - a.x * a.x * 1.4)) * .5 + (1. - b.x) * .22 + fb(u, 70., 3) * .3;
    m = fb(u + .2, 6., 5);
  } else {
    // Layered desert rock: bands run level, worn back by different amounts.
    float y = u.y * 9. + bend.x * .9 + bend.y * .4;
    float band = h2(vec2(mod(floor(y), 9.), 3.)), next = h2(vec2(mod(floor(y) + 1., 9.), 3.));
    float t = smoothstep(.72, 1., fract(y));
    h = mix(band, next, t) * .5 + fb(u * vec2(1, 3), 8., 1) * .0 + fb(u + bend * .1, 7., 6) * .42;
    vec3 c = cells(u * vec2(1, 1) + bend * .2, 7.);
    h += smoothstep(0., .06, c.y - c.x) * .05;
    m = mix(band, next, t);
  }
  gl_FragColor = vec4(h, m, 0., 1.);
}`

/** Turns heights into the maps a material needs. */
const DERIVE = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uHeight;
uniform float uSize, uRelief;
uniform int uWhat, uKind;
uniform vec3 uTint[3];
${TILE_NOISE}
float at(vec2 d) { return texture2D(uHeight, vUv + d / uSize).r; }
void main() {
  vec4 t = texture2D(uHeight, vUv);
  if (uWhat == 0) {
    // Normal x and y, height, ambient occlusion
    float dx = at(vec2(1, 0)) - at(vec2(-1, 0)), dy = at(vec2(0, 1)) - at(vec2(0, -1));
    vec2 g = -vec2(dx, dy) * uRelief;
    vec3 nn = normalize(vec3(g, 1.));
    float open = 0.;
    for (int i = 0; i < 16; i++) {
      float a = float(i) * 2.399963, r = 2. + float(i) * 1.6;
      open += clamp((at(vec2(cos(a), sin(a)) * r) - t.r) * 3.2, 0., 1.);
    }
    gl_FragColor = vec4(nn.xy * .5 + .5, clamp(t.r, 0., 1.), 1. - open / 16.);
  } else {
    // Colour and roughness
    float m = clamp(t.g, 0., 1.), h = clamp(t.r, 0., 1.);
    vec3 c = mix(uTint[0], uTint[1], smoothstep(.12, .62, h));
    c = mix(c, uTint[2], smoothstep(.35, .95, m) * .75);
    float rough = .86;
    if (uKind == 0) { rough = mix(.42, .8, h); }
    else if (uKind == 1) rough = .82;
    else if (uKind == 3) { c *= .72 + .5 * m; rough = mix(.92, .68, m); }
    else if (uKind == 4) {
      // Each leaf its own autumn colour
      vec3 l = mix(uTint[1], uTint[2], fract(m * 7.3));
      l = mix(l, vec3(.42, .07, .02), step(.72, fract(m * 13.7)) * .7);
      c = m < .08 ? uTint[0] : l * (.45 + .75 * h);
      rough = mix(.9, .55, h);
    }
    else if (uKind == 5 || uKind == 7) { c *= .7 + .6 * fract(m * 9.7); rough = mix(.95, .7, h); }
    else if (uKind == 9 || uKind == 2) { c *= .72 + .5 * h; }
    gl_FragColor = vec4(c, rough);
  }
}`

/** Kept alive so the shaders are compiled once, early, while the land is being worked out. */
export const groundShaders = () => [new Pass({}, HEIGHT), new Pass({}, DERIVE)]

export interface GroundMaps {
  /** Normal, height and occlusion, one layer per material */
  shape: Texture
  /** Colour and roughness */
  colour: Texture
  dispose(): void
}
export interface LayerSpec {
  kind: Recipe
  /** Low, high and accent colour */
  tint: readonly [string | number, string | number, string | number]
  relief?: number
}

/** Paints all materials of one map on the graphics card, in a few milliseconds. */
export function makeGround(
  renderer: WebGLRenderer,
  layers: readonly LayerSpec[],
  toLinear: (c: string | number) => [number, number, number],
  size: number,
): GroundMaps {
  const height = new WebGLRenderTarget(size, size, {
    type: HalfFloatType,
    wrapS: RepeatWrapping,
    wrapT: RepeatWrapping,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
    depthBuffer: false,
  })
  const make = () => {
    const t = new WebGLArrayRenderTarget(size, size, layers.length, {
      wrapS: RepeatWrapping,
      wrapT: RepeatWrapping,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: true,
      depthBuffer: false,
    })
    t.texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())
    return t
  }
  const shape = make()
  const colour = make()
  const first = new Pass({ uKind: { value: 0 } }, HEIGHT)
  const uniforms = {
    uHeight: { value: height.texture },
    uSize: { value: size },
    uRelief: { value: 1 },
    uWhat: { value: 0 },
    uKind: { value: 0 },
    uTint: {
      value: new Array(9).fill(0) as number[],
    },
  }
  const second = new Pass(uniforms, DERIVE)
  layers.forEach((l, k) => {
    const kind = RECIPES.indexOf(l.kind)
    first.material.uniforms.uKind.value = uniforms.uKind.value = kind
    uniforms.uRelief.value = (l.relief ?? 1) * (size / 1024) * 5
    uniforms.uTint.value = l.tint.flatMap(toLinear)
    first.run(renderer, height)
    uniforms.uWhat.value = 0
    second.run(renderer, shape, k)
    uniforms.uWhat.value = 1
    second.run(renderer, colour, k)
  })
  renderer.setRenderTarget(null)
  height.dispose()
  first.dispose()
  second.dispose()
  return {
    shape: shape.texture,
    colour: colour.texture,
    dispose() {
      shape.dispose()
      colour.dispose()
    },
  }
}
