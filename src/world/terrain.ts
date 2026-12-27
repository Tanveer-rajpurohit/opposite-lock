import {
  BufferGeometry,
  Color,
  DataTexture,
  Float32BufferAttribute,
  FloatType,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NearestFilter,
  RedFormat,
  RGFormat,
  ShaderMaterial,
  SRGBColorSpace,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three'
import { LIGHT, NOISE, SHADOW, SKY } from '../render/glsl'
import { Pass } from '../render/pass'
import { type GroundMaps, makeGround } from '../render/surfaces'
import { U } from '../render/uniforms'
import { CELL, type Land, N, SIZE } from '../sim/land'
import type { Things } from '../sim/scatter'
import type { Look } from './looks'

/** Reads the shared height map, blended between its samples. */
export const HEIGHT = /* glsl */ `
uniform highp sampler2D uHeights;
const float SIZE = ${SIZE}., CELL = ${CELL}., COUNT = ${N}.;
float heightAt(vec2 p) {
  vec2 u = clamp((p + SIZE * .5) / CELL, vec2(0), vec2(COUNT - 1.001));
  ivec2 i = ivec2(u);
  vec2 f = fract(u);
  float a = texelFetch(uHeights, i, 0).r, b = texelFetch(uHeights, i + ivec2(1, 0), 0).r;
  float c = texelFetch(uHeights, i + ivec2(0, 1), 0).r, d = texelFetch(uHeights, i + ivec2(1, 1), 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
vec2 landUv(vec2 p) { return ((p + SIZE * .5) / CELL + .5) / COUNT; }
`
/** Hill shadow worked out once: how far above the ground the light starts. */
export const HILLSHADE = /* glsl */ `
uniform sampler2D uGround, uCover;
float hillLight(vec2 p, float above) {
  float s = texture2D(uGround, landUv(p)).b;
  return smoothstep(s - .6 - s * .12, s + .4 + s * .06, above + .35);
}
`
/** Ruts left by tyres: depth, thrown-up edge, wear. */
export const TRAIL = /* glsl */ `
uniform sampler2D uTrail;
uniform vec4 uTrailBox;
vec3 trailAt(vec2 p) {
  vec2 u = (p - uTrailBox.xy) / uTrailBox.z + .5;
  vec2 e = smoothstep(vec2(.5), vec2(.47), abs(u - .5));
  return texture2D(uTrail, u).rgb * e.x * e.y;
}
`

const VERT = /* glsl */ `
attribute vec3 grid;
uniform vec3 uCam;
uniform vec2 uPress;
uniform float uHalf;
${HEIGHT}
${TRAIL}
uniform sampler2D uGround;
varying vec3 vPos;
varying vec4 vBox;
varying float vDist;
void main() {
  float cell = .25 * exp2(grid.z);
  vec2 mid = floor(uCam.xz / (cell * 2.)) * cell * 2.;
  // Near its rim each ring slides onto the coarser grid outside it, so there are no gaps.
  vec2 g = grid.xy;
  vec2 far = abs(g) / 64.;
  float m = smoothstep(.78, .94, max(far.x, far.y));
  g -= fract(g * .5) * 2. * sign(g) * m;
  vec2 p = mid + g * cell;
  float inner = cell * .5;
  vec2 im = floor(uCam.xz / cell) * cell;
  vBox = vec4(im, inner * 64., grid.z);
  float h = heightAt(p);
  float d = distance(p, uCam.xz);
  if (d < 60.) {
    vec3 t = trailAt(p);
    float side = texture2D(uGround, landUv(p)).a;
    float press = mix(uPress.y, uPress.x, smoothstep(uHalf - .4, uHalf + 1.2, abs(side)));
    h += (t.g * .45 - t.r) * press * smoothstep(60., 40., d);
  }
  vPos = vec3(p.x, h, p.y);
  vDist = distance(vPos, uCam);
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.);
}`

const FRAG = /* glsl */ `
precision highp float;
precision highp sampler2DArray;
varying vec3 vPos;
varying vec4 vBox;
varying float vDist;
uniform vec3 uCam, uWorn, uSoftCol, uDeep, uShallow;
uniform float uRush;
uniform vec4 uTile, uClip;
uniform vec4 uCars[4];
uniform vec2 uPress, uTrailTexel;
uniform float uSoft, uGlints, uPuddles, uWet, uWaves, uHalf, uTime, uWater, uMirrorOn, uKind, uBanded, uSnowy;
uniform sampler2DArray uShape, uColour;
uniform sampler2D uMirror;
uniform mat4 uMirrorMat;
${NOISE}
${SKY}
${SHADOW}
${LIGHT}
${HEIGHT}
${HILLSHADE}
${TRAIL}
struct Layer { vec3 colour; float rough; vec3 n; float h; float ao; };
/** x and y: how fast u changes across one pixel, passed in so unused layers can be skipped */
Layer layerAt(vec2 u, vec2 x, vec2 y, float k) {
  // A second, larger and turned copy hides the repeat.
  vec4 s = textureGrad(uShape, vec3(u, k), x, y);
  vec4 c = textureGrad(uColour, vec3(u, k), x, y);
  mat2 turn = mat2(.8, .6, -.6, .8);
  vec2 w = turn * u * .23 + .37, wx = turn * x * .23, wy = turn * y * .23;
  vec4 s2 = textureGrad(uShape, vec3(w, k), wx, wy);
  vec4 c2 = textureGrad(uColour, vec3(w, k), wx, wy);
  Layer l;
  l.colour = c.rgb * mix(vec3(1.), c2.rgb / max(dot(c2.rgb, vec3(.333)), .02), .35) * (.82 + .36 * s2.b);
  l.rough = c.a;
  vec2 q = s.rg * 2. - 1.;
  vec2 q2 = mat2(.8, -.6, .6, .8) * (s2.rg * 2. - 1.);
  l.n = vec3(q + q2 * .8, 1.);
  l.h = s.b * .75 + s2.b * .25;
  l.ao = s.a * mix(1., s2.a, .6);
  return l;
}
Layer blend(Layer a, Layer b, float t) {
  a.colour = mix(a.colour, b.colour, t); a.rough = mix(a.rough, b.rough, t);
  a.n = mix(a.n, b.n, t); a.h = mix(a.h, b.h, t); a.ao = mix(a.ao, b.ao, t);
  return a;
}
/** Blend that lets the taller material poke through first */
float raise(float t, float low, float high) {
  return clamp((t * 1.6 - .3 + (high - low) * .7 - .0) , 0., 1.) * step(.001, t);
}
void main() {
  if (vBox.w > .5) {
    vec2 q = abs(vPos.xz - vBox.xy);
    if (max(q.x, q.y) < vBox.z - exp2(vBox.w) * .125) discard;
  }
  if (dot(vec4(vPos, 1.), uClip) < 0.) discard;
  vec2 p = vPos.xz;
  vec4 g = texture2D(uGround, landUv(p));
  vec2 cover = texture2D(uCover, landUv(p)).rg;
  vec3 up = normalize(vec3(g.x, 1., g.y));
  up = normalize(vec3(g.x, sqrt(max(.02, 1. - dot(g.xy, g.xy))), g.y));
  vec3 v = normalize(uCam - vPos);
  float grain = ign(gl_FragCoord.xy);
  float side = g.a;
  float broad = vnoise(p * .021) * .6 + vnoise(p * .09) * .4;
  float fine = mix(vnoise(p * .55), .5, smoothstep(140., 420., vDist));

  // --- Which material goes where ---
  float away = abs(side) + (1. - cover.g) * 50.;
  float edge = uHalf + (fine - .5) * 1.5 + (vnoise(p * 2.1) - .5) * .5;
  float road = 1. - smoothstep(edge - .35, edge + .45, away);
  vec3 gx = dFdx(vPos), gy = dFdy(vPos);
  Layer ground = layerAt(p / uTile.y, gx.xz / uTile.y, gy.xz / uTile.y, 1.);
  float other;
  if (uKind < .5) other = smoothstep(.66, .8, broad + (fine - .5) * .25) * .0;
  else if (uKind < 1.5) other = smoothstep(.42, .62, broad + (fine - .5) * .3) * .9;
  else if (uKind < 2.5) other = smoothstep(.5, .66, broad + (fine - .5) * .3) * .8;
  else other = smoothstep(.4, .55, broad + (fine - .5) * .35) * smoothstep(1.5, 5., vPos.y - uWater);
  Layer extra = ground;
  if (other > .001 || (uKind < .5 && (road > .001 || vDist < 90.))) extra = layerAt(p / uTile.w + .3, gx.xz / uTile.w, gy.xz / uTile.w, 3.);
  Layer l = ground;
  if (other > .001) l = blend(ground, extra, raise(other, ground.h, extra.h));
  float cliff = smoothstep(.8, .62, up.y + (broad - .5) * .12 + (l.h - .5) * .08);
  if (uKind < .5) cliff = smoothstep(.76, .6, up.y + (broad - .5) * .22 + (l.h - .5) * .1);
  if (uBanded > .5) cliff = max(cliff, smoothstep(.93, .82, up.y + (fine - .5) * .06));
  if (cliff > .01) {
    // Seen from the side, so steep faces are not stretched.
    vec3 w = pow(abs(up), vec3(4.)); w /= w.x + w.y + w.z;
    float lay = 2.;
    float face = w.z / (w.x + w.z + 1e-4);
    Layer c;
    if (face < .97) c = layerAt(vPos.zy / uTile.z, gx.zy / uTile.z, gy.zy / uTile.z, lay);
    if (face > .03) {
      Layer b = layerAt(vPos.xy / uTile.z, gx.xy / uTile.z, gy.xy / uTile.z, lay);
      if (face < .97) c = blend(c, b, face); else c = b;
    }
    if (uBanded < .5 && w.y > .2) c = blend(c, layerAt(p / uTile.z, gx.xz / uTile.z, gy.xz / uTile.z, lay), w.y);
    c.n.xy *= 1.3;
    if (uBanded > .5) {
      // Level bands of paler and darker stone, bent slightly by time.
      float y = vPos.y + (broad - .5) * 5. + (vnoise(p * .008) - .5) * 14.;
      float band = vnoise(vec2(y * .22, 3.)) * .55 + vnoise(vec2(y * .9, 7.)) * .3 + vnoise(vec2(y * 3.2, 11.)) * .15;
      c.colour *= mix(vec3(.62, .5, .46), vec3(1.25, 1.3, 1.32), smoothstep(.3, .7, band));
      c.n.y += (vnoise(vec2(y * 3.2, 11.)) - .5) * 1.2;
    }
    if (uSnowy > .5) {
      float dust = smoothstep(.45, .8, up.y + c.h * .3 + (fine - .5) * .3);
      c.colour = mix(c.colour, vec3(.86, .89, .94), dust); c.rough = mix(c.rough, .8, dust);
    }
    l = blend(l, c, raise(cliff, l.h, c.h));
  }
  float soft = uSoft * (1. - cliff);

  // --- Road ---
  float lane = 0.;
  if (road > .001) {
  Layer r = layerAt(p / uTile.x, gx.xz / uTile.x, gy.xz / uTile.x, 0.);
  if (uKind < .5) {
    // Two worn lines through packed snow down to dirt and ice, wandering a little.
    float wander = (vnoise(p * .013) - .5) * 1.9 + side;
    float two = min(abs(abs(wander) - .88), abs(abs(wander - .5) - 1.1) + .12);
    lane = smoothstep(.42, .1, two + (r.h - .5) * .34 + (fine - .5) * .2);
    lane *= smoothstep(.22, .5, broad + fine * .22);
  } else {
    float wander = (vnoise(p * .012) - .5) * 1.6 + side;
    lane = smoothstep(.6, .1, abs(abs(wander) - .95)) * .55;
  }
  Layer under = extra;
  if (uKind < .5) {
    // Tyres drag dirt into long streaks along the road
    float drag = vnoise(vec2(side * 13., vnoise(p * .3) * 5.)) * .6 + vnoise(vec2(side * 31., vnoise(p * .7) * 6.)) * .4;
    under.colour = mix(uWorn, extra.colour, .4) * (.55 + .9 * drag);
    under.colour = mix(under.colour, r.colour * .72, smoothstep(.5, .72, drag) * .75);
    under.n.xy *= .7;
    under.rough = mix(.3, .8, smoothstep(.3, .65, fine * .5 + drag * .5));
    r = blend(r, under, lane * .92);
  } else if (uKind > .5 && uKind < 1.5) {
    // Leaves gather along the edges and middle of the wet road.
    float heap = smoothstep(uHalf - 1.7, uHalf - .1, away + (fine - .5) * 1.6) + smoothstep(.55, .75, fine) * .28;
    float leaf = raise(clamp(heap, 0., 1.), r.h, ground.h) * step(.4, ground.h);
    r.colour *= mix(1., .62, lane);
    r = blend(r, ground, leaf * .95);
    // Faded centre line
    float dash = smoothstep(.075, .05, abs(side)) * step(.45, fract((p.x + p.y) * .0 + vnoise(p * .07) * 2.3 + p.y * .11));
    r.colour = mix(r.colour, vec3(.55, .53, .48), dash * smoothstep(.35, .55, r.h + .12) * .75 * (1. - leaf));
  } else {
    r.colour = mix(r.colour, uWorn, lane * .7);
    r.n.xy *= 1. - lane * .5;
    r.rough = mix(r.rough, .62, lane * .6);
  }
  l = blend(l, r, road);
  soft = mix(soft, uSoft * .45 * (1. - lane), road);
  }

  // --- Fresh ruts ---
  float rut = 0., heap = 0.;
  vec2 dig = vec2(0);
  if (vDist < 90.) {
    vec3 t = trailAt(p);
    float e = uTrailTexel.x * 1.2;
    vec3 tx = trailAt(p + vec2(e, 0)) - trailAt(p - vec2(e, 0));
    vec3 tz = trailAt(p + vec2(0, e)) - trailAt(p - vec2(0, e));
    float press = mix(uPress.x, max(uPress.y, .012) * 1.6, road);
    vec2 slope = vec2(tx.r - tx.g * .45, tz.r - tz.g * .45) * press / (2. * e);
    dig = clamp(slope, -1.2, 1.2) * smoothstep(90., 55., vDist);
    rut = t.r * smoothstep(90., 60., vDist); heap = t.g;
    float bare = t.b * smoothstep(.25, .8, t.b + (l.h - .5) * .5 + (fine - .5) * .3) * smoothstep(90., 60., vDist);
    vec3 pressed = uKind < .5 ? mix(l.colour * .8, mix(uWorn, extra.colour, .4), bare * mix(.35, .85, road)) : l.colour * mix(1., .62, rut);
    l.colour = mix(l.colour, pressed, clamp(rut * 1.2, 0., 1.));
    l.rough = mix(l.rough, uKind < .5 ? .5 : l.rough * .85, rut);
    l.ao *= 1. - rut * .32 * (1. - road * .5);
    l.n.xy *= 1. - rut * .5;
  }

  // --- Water on the ground ---
  float pool = 0., shore = 0.;
  if (uPuddles > 0.) {
    float dip = vnoise(p * .16) * .55 + vnoise(p * .47 + 9.) * .3 + (1. - l.h) * .28 + lane * .12;
    float flatness = smoothstep(.955, .995, up.y);
    pool = smoothstep(1.02 - uPuddles * .62, 1.1 - uPuddles * .62, dip) * road * flatness;
    float damp = uWet * mix(.55, 1., road);
    shore = smoothstep(2.4, .3, vPos.y - uWater);
    damp = max(damp, shore);
    if (uKind > 2.5) pool = max(pool, smoothstep(.55, .1, vPos.y - uWater) * .8);
    l.colour *= mix(1., .55, damp * smoothstep(.15, .9, l.rough));
    l.rough = mix(l.rough, l.rough * .42, damp * (.55 + .45 * (1. - l.h)));
    l.colour = mix(l.colour, l.colour * .45, pool);
    l.rough = mix(l.rough, .03, pool);
    l.n.xy *= 1. - pool * .985;
    l.ao = mix(l.ao, 1., pool);
    soft *= 1. - pool;
  }

  // --- Put the bumps on the land ---
  float calm = 1. / (1. + vDist * vDist * .00006);
  vec3 t1 = normalize(cross(up, vec3(0, 0, 1))), t2 = cross(t1, up);
  vec2 b = l.n.xy * mix(.45, 1., calm);
  // Mid-size lumps that the land itself is too coarse to hold
  if (uKind < .5) {
    vec2 q = p * .5;
    float a0 = fbm(q, 4), a1 = fbm(q + vec2(.1, 0), 4), a2 = fbm(q + vec2(0, .1), 4);
    b -= vec2(a1 - a0, a2 - a0) * 7. * (1. - road * .88) * (1. - cliff) * smoothstep(500., 90., vDist);
  }
  b -= -dig;
  vec3 n = normalize(up + t1 * -b.x * -1. + t2 * b.y);
  float forest = cover.r;
  l.ao *= mix(1., .62, forest * (1. - road));

  // --- Light ---
  float sun = hillLight(p, 0.);
  if (sun > 0.) sun *= sunShadow(vPos, up, vDist, grain, 12);
  // Past the shadow maps, trees still darken the ground between them.
  sun *= 1. - forest * .55 * smoothstep(uShadowFar.z * .7, uShadowFar.z, vDist);
  // Soft dark patch under each car
  float under4 = 1.;
  for (int i = 0; i < 4; i++) {
    vec2 d = p - uCars[i].xy;
    if (dot(d, d) > 30.) continue;
    float s = sin(uCars[i].z), c = cos(uCars[i].z);
    vec2 q = abs(vec2(d.x * c - d.y * s, d.x * s + d.y * c)) - vec2(.72, 1.85);
    float o = length(max(q, 0.)) + min(max(q.x, q.y), 0.);
    under4 *= 1. - (1. - smoothstep(-.35, .75, o)) * uCars[i].w * .88;
  }
  l.ao *= under4;
  sun *= mix(1., under4, .6);

  Surf s;
  s.albedo = l.colour * (uKind < .5 ? 1. : .92 + .3 * (broad - .5)); s.n = n; s.rough = clamp(l.rough, .03, 1.);
  s.ao = l.ao; s.metal = 0.; s.thin = soft; s.through = uSoftCol;
  vec3 c = shade(s, vPos, v, sun);
  if (uKind < .5) {
    // Snow holds light: shadows glow faintly blue instead of going grey.
    c += s.albedo * uSoftCol * vec3(.55, .8, 1.15) * skyLight(up) * .1 * soft * (1. - sun * .6);
  }
  if (uGlints > 0. && vDist < 70.) {
    // Each crystal is a tiny mirror at its own angle.
    float sz = vDist < 9. ? 90. : vDist < 24. ? 42. : 18.;
    vec2 q = p * sz, id = floor(q);
    vec3 rnd = hash33(vec3(id, sz));
    vec3 facet = normalize(up + (rnd - .5) * 1.5);
    float hit = smoothstep(.9965, .9995, dot(reflect(-v, facet), uSun));
    float dot_ = smoothstep(.45, .1, length(fract(q) - .5));
    c += uSunCol * hit * dot_ * step(.55, rnd.z) * sun * uGlints * (1. - cliff) * (1. - lane * road) * 9. * (1. - uRush) * smoothstep(70., 30., vDist);
  }
  if (uMirrorOn > .5 && uWet > 0. && vDist < 420.) {
    float gloss = max(pool, (1. - smoothstep(.12, .5, l.rough)) * .5 * road);
    if (gloss > .01) {
      vec4 q = uMirrorMat * vec4(vPos + vec3(n.x, 0., n.z) * (1. + vDist * .04) * .9, 1.);
      vec3 m = textureLod(uMirror, q.xy / q.w, mix(4.5, 0., pool)).rgb;
      float f = .03 + .97 * pow(1. - max(dot(mix(n, up, .7), v), 0.), 5.);
      // Swap the plain sky reflection for the real one.
      vec3 plain = envAt(reflect(-v, n), s.rough) * f;
      c = mix(c, c - plain * .9 + m * f, gloss);
    }
  }
  gl_FragColor = vec4(max(c, 0.), 1.);
}`

/** Lakes and sea: one flat sheet with moving ripples. */
const WATER_VERT = /* glsl */ `
uniform vec3 uCam;
uniform float uWater;
varying vec3 vPos;
void main() {
  vPos = vec3(position.x + uCam.x, uWater, position.z + uCam.z);
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.);
}`
const WATER_FRAG = /* glsl */ `
precision highp float;
varying vec3 vPos;
uniform vec3 uCam, uDeep, uShallow;
uniform vec4 uClip;
uniform float uTime, uWaves, uMirrorOn, uMirrorY, uWater;
uniform sampler2D uMirror;
uniform mat4 uMirrorMat;
${NOISE}
${SKY}
${SHADOW}
${LIGHT}
${HEIGHT}
${HILLSHADE}
void main() {
  if (dot(vec4(vPos, 1.), uClip) < -.5) discard;
  vec2 p = vPos.xz;
  float d = distance(vPos, uCam);
  float deep = uWater - heightAt(p);
  if (deep < 0.) discard;
  vec3 v = normalize(uCam - vPos);
  vec2 g = vec2(0);
  float a = .05 * (.35 + uWaves), f = .28;
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    vec2 dir = vec2(cos(fi * 1.7 + 2.4), sin(fi * 1.7 + 2.4));
    vec2 q = p * f + dir * uTime * (.5 + fi * .16);
    float e = .15, h = vnoise(q);
    g += vec2(vnoise(q + vec2(e, 0)) - h, vnoise(q + vec2(0, e)) - h) / e * a;
    f *= 2.1; a *= .8;
  }
  g *= 1. / (1. + d * .004);
  vec3 n = normalize(vec3(-g.x, 1., -g.y));
  float fr = .02 + .98 * pow(1. - max(dot(n, v), 0.), 5.);
  vec3 r = reflect(-v, n); r.y = abs(r.y);
  vec3 sky = envAt(r, .02);
  if (uMirrorOn > .5) {
    // The picture was taken at road height. Follow the reflected ray up to that level first.
    vec3 at = vPos + r * clamp((uMirrorY - uWater) / max(r.y, .02), 0., 400.);
    vec4 q = uMirrorMat * vec4(at + vec3(n.x, 0., n.z) * (2. + d * .1), 1.);
    vec2 u = q.xy / q.w;
    float ok = step(0., u.x) * step(u.x, 1.) * step(0., u.y) * step(u.y, 1.);
    sky = mix(sky, texture2D(uMirror, u).rgb, ok * .85);
  }
  float sun = hillLight(p, 0.5) * sunShadow(vPos, vec3(0, 1, 0), d, .5, 4);
  vec3 body = mix(uShallow, uDeep, 1. - exp(-deep * .55)) * (uSunCol * sun * max(uSun.y, 0.) + skyLight(vec3(0, 1, 0)));
  vec3 c = mix(body, sky, fr) + uSunCol * sun * ggx(n, v, uSun, .09) * fr * 1.6;
  // Foam where waves meet the beach
  float roll = sin(deep * 4.2 - uTime * 1.1 + vnoise(p * .12) * 6.) * .5 + .5;
  float foam = smoothstep(1.7, .05, deep) * smoothstep(.55, .95, roll * .7 + vnoise(p * 1.7 + uTime * .2) * .5) * uWaves;
  foam += smoothstep(.12, .0, deep) * .4;
  c = mix(c, vec3(.75) * (uSunCol * sun * .4 + skyLight(vec3(0, 1, 0))), clamp(foam, 0., 1.) * .8);
  gl_FragColor = vec4(c, 1.);
}`

/** Works out slopes and hill shadows once per map, on the graphics card. */
const BAKE = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform highp sampler2D uSide;
uniform vec3 uSunDir;
${HEIGHT}
float cell(ivec2 i) { return texelFetch(uHeights, clamp(i, ivec2(0), ivec2(int(COUNT) - 1)), 0).r; }
void main() {
  ivec2 i = ivec2(gl_FragCoord.xy);
  float h = cell(i);
  vec3 n = normalize(vec3(cell(i - ivec2(1, 0)) - cell(i + ivec2(1, 0)), 2. * CELL, cell(i - ivec2(0, 1)) - cell(i + ivec2(0, 1))));
  vec2 p = vec2(i) * CELL - SIZE * .5;
  vec2 dir = normalize(uSunDir.xz);
  float rise = uSunDir.y / length(uSunDir.xz), over = 0., t = 3.;
  for (int k = 0; k < 110; k++) {
    vec2 q = p + dir * t;
    if (max(abs(q.x), abs(q.y)) > SIZE * .5 - 4.) break;
    over = max(over, heightAt(q) - h - rise * t);
    t *= 1.055; t += .8;
  }
  gl_FragColor = vec4(n.x, n.z, min(over, 400.), texelFetch(uSide, i, 0).r);
}`

export const bakeShader = () => new Pass({}, BAKE)

const linear = (c: string | number): [number, number, number] => {
  const k = new Color().setStyle(String(c), SRGBColorSpace)
  return [k.r, k.g, k.b]
}

export class Terrain {
  readonly mesh: Mesh
  readonly water: Mesh | null = null
  private readonly ground: GroundMaps
  private readonly bake: WebGLRenderTarget
  private readonly heights: DataTexture
  private readonly cover: DataTexture
  readonly uniforms: ShaderMaterial['uniforms']

  constructor(
    renderer: WebGLRenderer,
    land: Land,
    things: Things,
    look: Look,
    kind: number,
    detail: number,
  ) {
    const heights = new DataTexture(land.heights, N, N, RedFormat, FloatType)
    heights.minFilter = heights.magFilter = NearestFilter
    heights.needsUpdate = true
    this.heights = heights
    U.uHeights.value = heights
    U.uWater.value = land.water

    const side = new DataTexture(land.side, N, N, RedFormat, FloatType)
    side.minFilter = side.magFilter = NearestFilter
    side.needsUpdate = true
    this.bake = new WebGLRenderTarget(N, N, {
      type: HalfFloatType,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      depthBuffer: false,
    })
    const pass = new Pass(
      { uHeights: U.uHeights, uSide: { value: side }, uSunDir: { value: U.uSun.value } },
      BAKE,
    )
    pass.run(renderer, this.bake)
    pass.dispose()
    side.dispose()
    U.uGround.value = this.bake.texture

    this.cover = coverMap(land, things, look.tree.kind)
    U.uCover.value = this.cover
    this.ground = makeGround(renderer, look.layers, linear, detail)

    const vec = (c: readonly number[]) => new Vector3(...(c as [number, number, number]))
    this.uniforms = {
      ...U,
      uShape: { value: this.ground.shape },
      uColour: { value: this.ground.colour },
      uTile: { value: new Vector4(...look.tile) },
      uWorn: { value: vec(look.worn) },
      uSoft: { value: look.soft.amount },
      uSoftCol: { value: vec(look.soft.colour) },
      uGlints: { value: look.glints },
      uPuddles: { value: look.puddles },
      uWet: { value: look.wet },
      uPress: { value: new Vector2(...look.press) },
      uTrailTexel: { value: new Vector2(0.08, 0) },
      uHalf: { value: land.routes[0].half },
      uKind: { value: kind },
      uBanded: { value: look.layers[2].kind === 'strata' ? 1 : 0 },
      uSnowy: { value: look.dirt.snow },
      uRush: U.uRush,
      uDeep: { value: vec(look.water?.deep ?? [0, 0, 0]) },
      uShallow: { value: vec(look.water?.shallow ?? [0, 0, 0]) },
      uWaves: { value: look.water?.waves ?? 0 },
    }
    this.mesh = new Mesh(
      rings(),
      new ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG }),
    )
    this.mesh.frustumCulled = false
    if (look.water) {
      const sheet = new BufferGeometry()
      const s = 6000
      sheet.setAttribute(
        'position',
        new Float32BufferAttribute([-s, 0, -s, -s, 0, s, s, 0, s, s, 0, -s], 3),
      )
      sheet.setIndex([0, 1, 2, 0, 2, 3])
      this.water = new Mesh(
        sheet,
        new ShaderMaterial({
          uniforms: this.uniforms,
          vertexShader: WATER_VERT,
          fragmentShader: WATER_FRAG,
        }),
      )
      this.water.frustumCulled = false
    }
  }

  dispose() {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as ShaderMaterial).dispose()
    this.water?.geometry.dispose()
    ;(this.water?.material as ShaderMaterial | undefined)?.dispose()
    this.ground.dispose()
    this.bake.dispose()
    this.heights.dispose()
    this.cover.dispose()
  }
}

/** Square rings of ground around the camera, each twice as coarse as the one inside it. */
function rings() {
  const grid: number[] = []
  const index: number[] = []
  const M = 64
  for (let level = 0; level < 10; level++) {
    const base = grid.length / 3
    for (let j = -M; j <= M; j++) for (let i = -M; i <= M; i++) grid.push(i, j, level)
    const w = 2 * M + 1
    for (let j = -M; j < M; j++) {
      for (let i = -M; i < M; i++) {
        // The middle belongs to the finer ring; its last cells are trimmed in the shader.
        const hole = M / 2 - 2
        if (level && i >= -hole && i < hole && j >= -hole && j < hole) continue
        const a = base + (j + M) * w + i + M
        // Flip every other diagonal so slopes have no grain.
        if ((i + j) & 1) index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1)
        else index.push(a, a + w, a + w + 1, a, a + w + 1, a + 1)
      }
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('grid', new Float32BufferAttribute(grid, 3))
  g.setAttribute('position', new Float32BufferAttribute(new Float32Array(grid.length), 3))
  g.setIndex(index)
  return g
}

/** Tree cover for soft shade under forests, and where the road distance can be trusted. */
function coverMap(land: Land, things: Things, kind: Look['tree']['kind']) {
  const S = 1024
  const m = SIZE / S
  const data = new Uint8Array(S * S * 2)
  const sum = new Float32Array(S * S)
  if (kind !== 'basalt') {
    const spread = kind === 'shrub' ? 1 : 2
    for (let k = 0; k < things.tree.count; k++) {
      const cx = (things.tree.x[k] + SIZE / 2) / m
      const cz = (things.tree.z[k] + SIZE / 2) / m
      for (let j = Math.floor(cz - spread); j <= cz + spread; j++) {
        for (let i = Math.floor(cx - spread); i <= cx + spread; i++) {
          if (i < 0 || j < 0 || i >= S || j >= S) continue
          const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cz) / spread
          if (d < 1) sum[j * S + i] += (1 - d) * 0.75
        }
      }
    }
  }
  const step = N / S
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const k = j * S + i
      data[k * 2] = Math.min(1, sum[k]) * 255
      const away = Math.abs(land.side[j * step * N + i * step])
      data[k * 2 + 1] = Math.max(0, Math.min(1, (28 - away) / 8)) * 255
    }
  }
  const t = new DataTexture(data, S, S, RGFormat, UnsignedByteType)
  t.minFilter = t.magFilter = LinearFilter
  t.needsUpdate = true
  return t
}
