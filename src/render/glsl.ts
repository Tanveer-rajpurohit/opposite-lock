/** Shader pieces shared by everything that is drawn. */
export const NOISE = /* glsl */ `
float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec2 hash22(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
vec3 hash33(vec3 p) {
  p = fract(p * vec3(.1031, .1030, .0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x),
             mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
float vnoise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  float a = i.x + i.y * 57. + i.z * 113.;
  #define H(o) fract(sin(a + o) * 43758.5453)
  return mix(mix(mix(H(0.), H(1.), f.x), mix(H(57.), H(58.), f.x), f.y),
             mix(mix(H(113.), H(114.), f.x), mix(H(170.), H(171.), f.x), f.y), f.z);
}
float fbm(vec2 p, int n) {
  float s = 0., a = .5;
  for (int i = 0; i < n; i++) { s += vnoise(p) * a; p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= .5; }
  return s;
}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
`

/** Sky colour in a direction, without clouds: also used to light things. */
export const SKY = /* glsl */ `
uniform vec3 uSun, uSunCol, uZenith, uHorizon, uGlow, uBounce;
vec3 skyBase(vec3 d) {
  float up = max(d.y, 0.);
  float s = max(dot(d, uSun), 0.);
  vec3 c = mix(uHorizon, uZenith, 1. - exp(-up * 3.4));
  float low = exp(-up * 5.);
  c += uGlow * (pow(s, 5.) * .32 * (.35 + low) + pow(s, 48.) * .75);
  return c;
}
/** Light arriving from the whole sky onto a surface facing n */
vec3 skyLight(vec3 n) {
  float side = dot(normalize(n.xz + 1e-4), normalize(uSun.xz + 1e-4)) * length(n.xz);
  vec3 up = mix(uHorizon, uZenith, .62) + uGlow * .05;
  vec3 rim = uHorizon + uGlow * .16 * max(side, 0.);
  vec3 c = mix(rim, up, clamp(n.y * .75 + .25, 0., 1.));
  return mix(c, uBounce, clamp(.5 - n.y * .5, 0., 1.) * .85);
}
`

export const SHADOW = /* glsl */ `
uniform highp sampler2DShadow uShadowMap;
uniform mat4 uShadowMat[3];
uniform vec3 uShadowFar, uShadowTexel;
uniform vec2 uShadowSize;
const vec2 DISK[12] = vec2[](vec2(-.326,-.406),vec2(-.84,-.074),vec2(-.696,.457),vec2(-.203,.621),
  vec2(.962,-.195),vec2(.473,-.48),vec2(.519,.767),vec2(.185,-.893),vec2(.507,.064),vec2(.896,.412),
  vec2(-.322,-.933),vec2(-.792,-.598));
float shadowTap(int c, vec3 q) {
  // Three maps side by side in one texture.
  float inset = uShadowSize.x * 2.;
  q.x = (clamp(q.x, inset, 1. - inset) + float(c)) / 3.;
  return texture(uShadowMap, q);
}
float sunShadow(vec3 p, vec3 n, float dist, float grain, int taps) {
  if (dist > uShadowFar.z) return 1.;
  int c = dist < uShadowFar.x ? 0 : dist < uShadowFar.y ? 1 : 2;
  // Dither between maps so no line shows where one ends.
  float edge = c == 0 ? uShadowFar.x : c == 1 ? uShadowFar.y : uShadowFar.z;
  if (c < 2 && dist > edge * (.84 + .16 * grain)) c++;
  float texel = c == 0 ? uShadowTexel.x : c == 1 ? uShadowTexel.y : uShadowTexel.z;
  // Step off the surface by as much as the blur reaches, or it shades itself in dots.
  float reach = c == 0 ? .055 : c == 1 ? .13 : .3;
  vec3 at = p + n * (texel * 1.6 + reach * .75) + uSun * (texel + reach * .35);
  vec3 q = (uShadowMat[c] * vec4(at, 1.)).xyz;
  float r = reach / texel * uShadowSize.x;
  float a = grain * 6.2831853;
  mat2 turn = mat2(cos(a), sin(a), -sin(a), cos(a));
  float s = 0.;
  for (int i = 0; i < taps; i++) s += shadowTap(c, vec3(q.xy + turn * DISK[i] * r, q.z));
  s /= float(taps);
  return mix(s, 1., smoothstep(uShadowFar.z * .85, uShadowFar.z, dist));
}
`

/** One lighting model for the whole world. */
export const LIGHT = /* glsl */ `
uniform samplerCube uEnv;
uniform vec3 uLampPos, uLampDir;
uniform float uLamp;
struct Surf {
  vec3 albedo; vec3 n; float rough; float ao; float metal;
  /** Light passing through: how much, and its colour */
  float thin; vec3 through;
};
float ggx(vec3 n, vec3 v, vec3 l, float r) {
  vec3 h = normalize(v + l);
  float a = max(r * r, .003), nh = max(dot(n, h), 0.), nl = max(dot(n, l), 0.), nv = max(dot(n, v), 1e-3);
  float d = nh * nh * (a * a - 1.) + 1.;
  float k = a * .5;
  return min(a * a / (3.14159 * d * d) * .25 / ((nl * (1. - k) + k) * (nv * (1. - k) + k)), 60.) * nl;
}
vec3 envAt(vec3 r, float rough) { return textureLod(uEnv, r, sqrt(rough) * 6.5).rgb; }
float lampAt(vec3 p) {
  vec3 d = p - uLampPos;
  float l = length(d);
  float c = dot(d / l, uLampDir);
  float beam = smoothstep(.82, .985, c) * .8 + smoothstep(.955, .999, c) * 2.2;
  return uLamp * beam * smoothstep(.3, 2.5, l) / (1. + l * l * .0035);
}
vec3 shade(Surf s, vec3 p, vec3 v, float sun) {
  vec3 f0 = mix(vec3(.04), s.albedo, s.metal);
  vec3 diff = s.albedo * (1. - s.metal);
  float nl = dot(s.n, uSun), nv = max(dot(s.n, v), 0.);
  // Light bleeds a little way round soft things instead of stopping dead.
  float wrap = s.thin * .45;
  float day = max(nl + wrap, 0.) / (1. + wrap);
  vec3 h = normalize(v + uSun);
  vec3 fr = f0 + (1. - f0) * pow(1. - max(dot(h, v), 0.), 5.);
  vec3 c = uSunCol * sun * (diff * mix(vec3(day), day * mix(vec3(1), s.through, .35), s.thin) * .3183 * 3.14159
         + fr * ggx(s.n, v, uSun, s.rough));
  float back = pow(max(dot(-v, normalize(uSun + s.n * .35)), 0.), 3.);
  c += uSunCol * sun * diff * s.through * s.thin * (back * 1.1 + max(-nl, 0.) * .25);
  c += diff * skyLight(s.n) * s.ao;
  vec3 fe = f0 + (max(vec3(1. - s.rough), f0) - f0) * pow(1. - nv, 5.);
  float hide = clamp(pow(nv + s.ao, 2.) - 1. + s.ao, 0., 1.);
  c += envAt(reflect(-v, s.n), s.rough) * fe * hide;
  if (uLamp > 0.) {
    vec3 l = normalize(uLampPos - p);
    float a = lampAt(p);
    c += vec3(1., .86, .66) * a * (diff * mix(max(dot(s.n, l), 0.), 1., .16) + fr * ggx(s.n, v, l, max(s.rough, .15)));
  }
  return c;
}
`

export const FULLSCREEN = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`
