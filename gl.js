// WebGL2 sprite-stacking renderer for 기체섬 대모험 v2 (data comes from the Rust/WASM core)
// High-resolution: objects are stacked voxel slices with true depth, terrain is a heightmap raymarch,
// the frame is anti-aliased (FXAA) and scaled smoothly to the screen.
// Layout appended after the original 64 floats in engine/src/render.rs.
export const CAMERA_UNIFORMS = 87;
const VP_OFFSET = 64;
const EYE_OFFSET = VP_OFFSET + 16;
const PERSP_OFFSET = EYE_OFFSET + 3;
const FAR_OFFSET = PERSP_OFFSET + 1;
const SOLID_OFFSET = FAR_OFFSET + 1;

const CAMERA = `
uniform mat4 u_vp;
uniform vec3 u_eye;
uniform float u_persp;
uniform float u_far;
uniform float u_island;
vec3 skyColor(float elevation){
  if(u_island < 0.5) return vec3(0.0);
  return mix(vec3(0.55, 0.74, 0.86), vec3(0.22, 0.49, 0.73),
    smoothstep(0.0, 0.65, elevation));
}
float fogAmount(float distanceToEye){
  if(u_persp < 0.5) return 0.0;
  return smoothstep(420.0, u_far, distanceToEye);
}
vec3 fog(vec3 color, vec3 world){
  if(u_persp < 0.5) return color;
  vec3 delta = world - u_eye;
  float dist = length(delta);
  return mix(color, skyColor(delta.z / max(dist, 1.0)), fogAmount(dist));
}
`;

const COMMON = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 u_cam;
uniform vec2 u_rot;
uniform vec2 u_view;
uniform float u_zoom;
uniform float u_gy;
uniform float u_time;
` + CAMERA + `
vec2 rotv(vec2 w){
  vec2 d = w - u_cam;
  return vec2(d.x*u_rot.x - d.y*u_rot.y, d.x*u_rot.y + d.y*u_rot.x);
}
vec2 proj(vec3 p){
  vec2 r = rotv(p.xy);
  return vec2(r.x, r.y*u_gy - p.z) * u_zoom;
}
// depth: points further "toward the viewer" (south and up) win
float depthKey(vec3 p){ vec2 r = rotv(p.xy); return r.y + p.z*u_gy; }
vec4 clipAt(vec2 sp, float key){
  return vec4(sp.x/(u_view.x*0.5), -sp.y/(u_view.y*0.5), clamp(-key/4096.0, -1.0, 1.0), 1.0);
}
`;

const LIGHT = `
uniform vec3 u_amb;
uniform int u_nl;
uniform vec4 u_lp[24];
uniform vec4 u_lc[24];
vec3 lighting(vec3 wp){
  vec3 L = u_amb;
  for(int i=0;i<24;i++){
    if(i>=u_nl) break;
    vec3 d = wp - u_lp[i].xyz;
    d.z *= 1.4;
    float a = clamp(1.0 - length(d)/u_lp[i].w, 0.0, 1.0);
    L += u_lc[i].rgb * u_lc[i].a * a * a;
  }
  return L;
}
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float bayer4(vec2 p){
  ivec2 q = ivec2(mod(p, 4.0));
  int i = q.x + q.y*4;
  float m[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
  return (m[i] + 0.5) / 16.0;
}
`;

// ---------------- instanced slice (objects) ----------------
const SLICE_VS = COMMON + `
layout(location=0) in vec2 a_c;
layout(location=1) in vec4 i_pos;
layout(location=2) in vec4 i_dim;
layout(location=3) in vec3 i_uv;
layout(location=4) in vec4 i_col;
layout(location=5) in vec4 i_misc;
uniform vec2 u_atlas;
uniform float u_bias;
out vec2 v_uv; out vec4 v_col; out vec4 v_misc; out vec3 v_w;
void main(){
  vec2 l = a_c * i_dim.xy;
  float c = cos(i_dim.z), s = sin(i_dim.z);
  vec2 w = i_pos.xy + vec2(l.x*c - l.y*s, l.x*s + l.y*c);
  vec3 wp = vec3(w, i_pos.z);
  if(u_persp > 0.5){
    gl_Position = u_vp * vec4(wp, 1.0);
    gl_Position.z -= 2.0 * u_bias / max(gl_Position.w, 1.0);
  } else {
    gl_Position = clipAt(proj(wp), depthKey(wp) + u_bias);
  }
  v_uv = (vec2(i_dim.w, i_uv.x) + (a_c + 0.5) * i_uv.yz) / u_atlas;
  v_col = i_col; v_misc = i_misc; v_w = wp;
}`;
const SLICE_FS = `#version 300 es
precision highp float;
` + LIGHT + CAMERA + `
uniform sampler2D u_tex;
in vec2 v_uv; in vec4 v_col; in vec4 v_misc; in vec3 v_w;
out vec4 o;
void main(){
  vec4 t = texture(u_tex, v_uv);
  if(t.a < 0.5) discard;
  if(v_col.a < 0.99 && v_col.a < bayer4(gl_FragCoord.xy)) discard;
  vec3 c = t.rgb * v_col.rgb;
  bool emis = t.a < 0.9;
  vec3 lit = emis ? c * 1.08 : c * lighting(v_w);
  lit = mix(lit, c, v_misc.x);
  lit = mix(lit, vec3(1.0), v_misc.y);
  o = vec4(fog(lit, v_w), 1.0);
}`;

// Render the atlas mask as a solid voxel layer when planar copies exceed
// the sub-layer budget. A box supplies coverage; the fragment finds the first
// occupied column and uses that point for depth, lighting and fog.
const SOLID_VARYINGS = (direction) => `
flat ${direction} vec4 v_col, v_misc;
flat ${direction} vec3 v_center, v_half;
flat ${direction} vec2 v_rot;
flat ${direction} ivec2 v_texel, v_size;
${direction} vec3 v_world;
${direction} float v_depth;
`;

const SOLID_SPACE = `
vec2 rotateLocal(vec2 p, vec2 r){
  return vec2(p.x*r.x + p.y*r.y, -p.x*r.y + p.y*r.x);
}
vec2 rotateWorld(vec2 p, vec2 r){
  return vec2(p.x*r.x - p.y*r.y, p.x*r.y + p.y*r.x);
}
`;

const SOLID_VS = COMMON + SOLID_SPACE + SOLID_VARYINGS('out') + `
layout(location=1) in vec4 i_pos;
layout(location=2) in vec4 i_dim;
layout(location=3) in vec3 i_uv;
layout(location=4) in vec4 i_col;
layout(location=5) in vec4 i_misc;
const vec2 corners[6] = vec2[6](
  vec2(-1,-1), vec2(1,-1), vec2(-1,1),
  vec2(-1,1), vec2(1,-1), vec2(1,1)
);
void main(){
  float dz = round(i_misc.w * 255.0) / 64.0;
  v_rot = vec2(cos(i_dim.z), sin(i_dim.z));
  v_half = vec3(i_dim.xy, dz) * 0.5;
  v_center = i_pos.xyz + vec3(0.0, 0.0, v_half.z);
  v_texel = ivec2(i_dim.w, i_uv.x);
  v_size = ivec2(i_uv.yz);
  v_col = i_col;
  v_misc = i_misc;
  int face = gl_VertexID / 6;
  int axis = face / 2;
  float sign = face % 2 == 0 ? -1.0 : 1.0;
  vec2 corner = corners[gl_VertexID % 6];
  vec3 local = axis == 0 ? vec3(sign, corner) :
    (axis == 1 ? vec3(corner.x, sign, corner.y) : vec3(corner, sign));
  vec3 delta = u_eye - v_center;
  vec3 eye = vec3(rotateLocal(delta.xy, v_rot), delta.z);
  vec3 forward = vec3(u_vp[0][3], u_vp[1][3], u_vp[2][3]);
  vec3 localForward = vec3(rotateLocal(forward.xy, v_rot), forward.z);
  float nearest = -dot(delta, forward) - dot(abs(localForward), v_half);
  // Draw only entry faces unless clipping can erase part of an entry face.
  if(nearest >= 1.0 && sign * eye[axis] < v_half[axis]){
    gl_Position = vec4(3.0, 3.0, 3.0, 1.0);
    return;
  }
  local *= v_half;
  v_world = v_center + vec3(rotateWorld(local.xy, v_rot), local.z);
  gl_Position = u_vp * vec4(v_world, 1.0);
  v_depth = gl_Position.w;
}`;

const SOLID_FS = `#version 300 es
precision highp float;
precision highp int;
` + CAMERA + LIGHT + SOLID_SPACE + SOLID_VARYINGS('in') + `
uniform sampler2D u_tex;
out vec4 o;
void main(){
  if(v_col.a < 0.99 && v_col.a < bayer4(gl_FragCoord.xy)) discard;
  vec3 rel = u_eye - v_center;
  vec3 eye = vec3(rotateLocal(rel.xy, v_rot), rel.z);
  vec3 worldRay = v_world - u_eye;
  vec3 ray = vec3(rotateLocal(worldRay.xy, v_rot), worldRay.z);
  vec3 safeRay = mix(ray, vec3(1e-8), lessThan(abs(ray), vec3(1e-8)));
  vec3 t0 = (-v_half - eye) / safeRay, t1 = (v_half - eye) / safeRay;
  vec3 enter = min(t0, t1), exit = max(t0, t1);
  float t = max(1.0 / v_depth, max(max(enter.x, enter.y), enter.z));
  float end = min(min(exit.x, exit.y), exit.z);
  if(t > end) discard;

  vec2 texelScale = vec2(v_size) / (2.0 * v_half.xy);
  vec2 origin = (eye.xy + v_half.xy) * texelScale;
  vec2 vel = ray.xy * texelScale;
  ivec2 stepDir = ivec2(mix(vec2(-1.0), vec2(1.0), greaterThan(vel, vec2(0.0))));
  vec2 pos = clamp(origin + t * vel + vec2(stepDir) * 0.0001,
    vec2(0.0), vec2(v_size) - 0.0001);
  ivec2 cell = ivec2(floor(pos));
  vec2 invVel = 1.0 / max(abs(vel), vec2(1e-12));
  vec2 boundary = vec2(cell) + max(vec2(stepDir), vec2(0.0));
  vec2 next = max(vec2(t), (boundary - origin) * vec2(stepDir) * invVel);
  next = mix(next, vec2(1e20), lessThan(abs(vel), vec2(1e-8)));
  for(int i = 0; i < 768; i++){
    if(t > end || any(lessThan(cell, ivec2(0))) || any(greaterThanEqual(cell, v_size))) break;
    vec4 texel = texelFetch(u_tex, v_texel + cell, 0);
    if(texel.a >= 0.5){
      vec3 world = u_eye + worldRay * t;
      vec3 c = texel.rgb * v_col.rgb;
      vec3 lit = texel.a < 0.9 ? c * 1.08 : c * lighting(world);
      lit = mix(mix(lit, c, v_misc.x), vec3(1.0), v_misc.y);
      o = vec4(fog(lit, world), 1.0);
      vec4 clip = u_vp * vec4(world, 1.0);
      gl_FragDepth = clamp(0.5 + 0.5 * clip.z / clip.w, 0.0, 1.0);
      return;
    }
    t = min(next.x, next.y);
    bvec2 advance = lessThanEqual(next, vec2(t));
    cell += ivec2(advance) * stepDir;
    next += vec2(advance) * invVel;
  }
  discard;
}`;

// ---------------- shadow projection (screen space, stores caster base height) ----------------
const SHADOW_VS = COMMON + `
layout(location=0) in vec2 a_c;
layout(location=1) in vec4 i_pos;
layout(location=2) in vec4 i_dim;
layout(location=3) in vec3 i_uv;
layout(location=4) in vec4 i_col;
layout(location=5) in vec4 i_misc;
uniform vec2 u_atlas;
uniform vec2 u_sun;
out vec2 v_uv; out float v_base;
void main(){
  if(i_misc.z < 0.5){ gl_Position = vec4(3.0,3.0,3.0,1.0); v_uv = vec2(0.0); v_base = 0.0; return; }
  vec2 l = a_c * i_dim.xy;
  float c = cos(i_dim.z), s = sin(i_dim.z);
  vec2 w = i_pos.xy + vec2(l.x*c - l.y*s, l.x*s + l.y*c);
  float h = max(i_pos.z - i_pos.w, 0.0);
  w += u_sun * h;
  vec3 wp = vec3(w, i_pos.w - 1.0);
  if(u_persp > 0.5){
    gl_Position = u_vp * vec4(wp, 1.0);
  } else {
    vec2 sp = proj(wp);
    gl_Position = vec4(sp / (u_view*0.5) * vec2(1.0,-1.0), 0.0, 1.0);
  }
  v_uv = (vec2(i_dim.w, i_uv.x) + (a_c + 0.5) * i_uv.yz) / u_atlas;
  v_base = i_pos.w;
}`;
const SHADOW_FS = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
in vec2 v_uv; in float v_base;
out vec4 o;
void main(){
  vec4 t = texture(u_tex, v_uv);
  if(t.a < 0.5) discard;
  o = vec4((v_base + 1.0) / 255.0, 0.0, 0.0, 1.0);
}`;

// ---------------- decals (ground aligned, blended) ----------------
const DECAL_FS = `#version 300 es
precision highp float;
` + CAMERA + `
uniform sampler2D u_tex;
in vec2 v_uv; in vec4 v_col; in vec4 v_misc; in vec3 v_w;
out vec4 o;
void main(){
  vec4 t = texture(u_tex, v_uv);
  float a = t.a * v_col.a;
  if(u_persp > 0.5) a *= 1.0 - fogAmount(distance(v_w, u_eye));
  if(a < 0.01) discard;
  o = vec4(v_col.rgb, a);
}`;

// ---------------- particles (billboards) ----------------
const PART_VS = COMMON + `
layout(location=0) in vec2 a_c;
layout(location=1) in vec4 i_pos;
layout(location=2) in vec4 i_dim;
layout(location=3) in vec3 i_uv;
layout(location=4) in vec4 i_col;
layout(location=5) in vec4 i_misc;
uniform vec2 u_atlas;
out vec2 v_uv; out vec4 v_col; out vec4 v_misc; out vec3 v_w;
void main(){
  if(u_persp > 0.5){
    gl_Position = u_vp * vec4(i_pos.xyz, 1.0);
    vec2 scale = vec2(length(vec3(u_vp[0][0], u_vp[1][0], u_vp[2][0])),
                      length(vec3(u_vp[0][1], u_vp[1][1], u_vp[2][1])));
    gl_Position.xy += a_c * max(i_dim.x, 1.0) * scale;
  } else {
    vec2 sp = proj(i_pos.xyz) + a_c * max(i_dim.x, 1.0) * u_zoom;
    gl_Position = clipAt(sp, depthKey(i_pos.xyz) + 2.0);
  }
  v_uv = (vec2(i_dim.w, i_uv.x) + (a_c + 0.5) * i_uv.yz) / u_atlas;
  v_col = i_col; v_misc = i_misc; v_w = i_pos.xyz;
}`;
const PART_FS = `#version 300 es
precision highp float;
` + LIGHT + CAMERA + `
uniform sampler2D u_tex;
in vec2 v_uv; in vec4 v_col; in vec4 v_misc; in vec3 v_w;
out vec4 o;
void main(){
  vec4 t = texture(u_tex, v_uv);
  float a = t.a * v_col.a;
  if(u_persp > 0.5) a *= 1.0 - fogAmount(distance(v_w, u_eye));
  if(a < 0.02) discard;
  vec3 c = t.rgb * v_col.rgb;
  float e = v_misc.x;
  if(e < 0.5) c *= lighting(v_w);
  o = vec4(c * a, a * (1.0 - e * 0.65));
}`;

// ---------------- terrain + water: per-pixel heightmap raymarch ----------------
const FULL_VS = `#version 300 es
layout(location=0) in vec2 a_c;
void main(){ gl_Position = vec4(a_c*2.0, 0.0, 1.0); }`;
const TERR_FS = COMMON + LIGHT + `
uniform sampler2D u_ground;
uniform sampler2D u_hm;
uniform sampler2D u_hmax;
uniform sampler2D u_shadow;
uniform vec2 u_map;
uniform float u_ztop;
uniform float u_mapTop;
uniform float u_wl;
uniform float u_water;
uniform float u_ocean;
uniform float u_dark;
uniform float u_shadowStr;
out vec4 o;
vec3 side(float mat, float k, float h, vec2 p){
  float dt = h - 1.0 - k;
  float n = hash12(floor(p * 0.5) + vec2(k * 0.37, k * 1.3));
  float n2 = hash12(floor(p / 3.0) + vec2(floor(k / 3.0) * 7.1));
  float shade = 0.72 + 0.28 * clamp(k / max(h, 1.0), 0.0, 1.0);
  if(mat < 0.5){
    if(dt < 1.5) return vec3(0.39, 0.66, 0.29) * (0.92 + 0.1 * n);
    if(dt < 3.0 && n2 > 0.45) return vec3(0.31, 0.56, 0.24) * (0.9 + 0.1 * n);
    vec3 a = vec3(0.66, 0.57, 0.47);
    vec3 b = vec3(0.56, 0.48, 0.40);
    vec3 r = mix(a, b, step(0.5, fract((k + floor(n2 * 2.0)) / 5.0)));
    r *= 0.86 + 0.18 * n;
    return r * shade;
  } else if(mat < 1.5){
    vec3 s = vec3(0.86, 0.75, 0.53) * (0.9 + 0.12 * n);
    return s * (0.8 + 0.2 * clamp(dt / 3.0, 0.0, 1.0));
  } else if(mat < 2.5){
    float plank = step(0.75, fract((p.x + p.y) / 4.0));
    vec3 w = mix(vec3(0.62, 0.42, 0.24), vec3(0.45, 0.29, 0.16), plank);
    if(dt < 1.5) w = vec3(0.70, 0.50, 0.30);
    return w * (0.9 + 0.1 * n) * shade;
  } else if(mat < 3.5){
    if(dt < 1.5) return vec3(0.42, 0.33, 0.26);
    if(k < 9.0) {
      float plank = step(0.8, fract((p.x + p.y) / 5.0));
      return mix(vec3(0.66, 0.47, 0.30), vec3(0.52, 0.36, 0.22), plank);
    }
    if(k < 10.0) return vec3(0.52, 0.38, 0.26);
    return vec3(0.95, 0.91, 0.84) * (0.95 + 0.05 * n);
  } else if(mat < 4.5){
    vec3 c = mix(vec3(0.30, 0.28, 0.35), vec3(0.40, 0.37, 0.46), n2);
    if(dt < 1.5) c = vec3(0.24, 0.22, 0.28);
    return c * (0.85 + 0.15 * n) * shade;
  } else if(mat < 5.5){
    // snow cliffs
    vec3 c = mix(vec3(0.82, 0.86, 0.92), vec3(0.70, 0.76, 0.86), step(0.5, fract((k + floor(n2*2.0)) / 6.0)));
    if(dt < 1.5) c = vec3(0.95, 0.97, 1.0);
    return c * (0.9 + 0.1 * n) * shade;
  }
  // red desert rock
  vec3 c = mix(vec3(0.80, 0.52, 0.36), vec3(0.68, 0.42, 0.30), step(0.5, fract((k + floor(n2 * 2.0)) / 4.0)));
  if(dt < 1.5) c = vec3(0.86, 0.66, 0.44);
  return c * (0.86 + 0.16 * n) * shade;
}
float vnoise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
  float a = hash12(i), b = hash12(i+vec2(1,0)), c = hash12(i+vec2(0,1)), d = hash12(i+vec2(1,1));
  return mix(mix(a,b,f.x), mix(c,d,f.x), f.y); }
float boxExit(vec2 p, vec2 d, vec2 lo, vec2 hi){
  float tx = d.x > 0.0 ? (hi.x - p.x)/d.x : (lo.x - p.x)/d.x;
  float ty = d.y > 0.0 ? (hi.y - p.y)/d.y : (lo.y - p.y)/d.y;
  return max(min(tx, ty), 0.0);
}
float boxEntry(vec2 p, vec2 d, vec2 lo, vec2 hi){
  vec2 t0 = (lo - p) / d, t1 = (hi - p) / d;
  vec2 tn = min(t0, t1), tf = max(t0, t1);
  float a = max(tn.x, tn.y), b = min(tf.x, tf.y);
  if(b < max(a, 0.0)) return -1.0;
  return max(a, 0.0);
}
vec3 waterColor(vec2 p, bool inside, vec4 hm, vec3 bed){
  float d = inside ? hm.b * 255.0 : 60.0;
  float t = u_time;
  vec2 q = floor(p);
  float dt = clamp(d / 16.0, 0.0, 1.0);
  vec3 shallow = vec3(0.33, 0.84, 0.85);
  vec3 deep = vec3(0.12, 0.47, 0.80);
  if(u_dark > 0.5){ shallow = vec3(0.12, 0.30, 0.40); deep = vec3(0.04, 0.12, 0.22); }
  vec3 col = mix(mix(bed, shallow, 0.62), deep, smoothstep(0.0, 1.0, dt));
  float w = sin(p.x*0.11 + p.y*0.07 + t*1.2) + sin(p.x*0.06 - p.y*0.13 - t*0.9) + vnoise(p*0.12 + vec2(t*0.35, t*0.2))*1.4;
  col = mix(col, vec3(0.80, 0.95, 1.0), smoothstep(1.95, 2.25, w) * (0.25 + 0.25*dt));
  float foam = 1.0 - smoothstep(0.0, 0.6, d - (1.4 + 0.9*sin(t*1.8 + p.x*0.21 + p.y*0.17)));
  float foam2 = (1.0 - smoothstep(0.25, 0.6, abs(d - (3.5 + 1.5*sin(t*1.1 + p.x*0.05))))) * 0.6;
  col = mix(col, vec3(1.0), clamp(max(foam, foam2), 0.0, 1.0) * 0.85);
  float s = hash12(floor(q*0.5) + floor(t*3.0));
  if(s > 0.996 && dt > 0.3) col = vec3(1.0);
  return col;
}
int marchTop(vec2 fc, out vec2 p, out float z, out float H, out vec4 hm, out ivec2 cell){
  vec2 s = vec2(fc.x - u_view.x*0.5, u_view.y*0.5 - fc.y) / u_zoom;
  float zw = u_wl - 1.0;
  z = u_ztop;
  vec2 r0 = vec2(s.x, (s.y + z) / u_gy);
  p = u_cam + vec2(r0.x*u_rot.x + r0.y*u_rot.y, -r0.x*u_rot.y + r0.y*u_rot.x);
  vec2 dz = -vec2(u_rot.y, u_rot.x) / u_gy;
  if(abs(dz.x) < 1e-4) dz.x = 1e-4;
  if(abs(dz.y) < 1e-4) dz.y = 1e-4;
  int kind = 0;
  H = -1.0;
  hm = vec4(0.0);
  cell = ivec2(0);
  ivec2 mapi = ivec2(u_map);
  for(int i = 0; i < 220; i++){
    if(z <= zw){ kind = 3; break; }
    cell = ivec2(floor(p));
    if(cell.x < 0 || cell.y < 0 || cell.x >= mapi.x || cell.y >= mapi.y){
      float te = boxEntry(p, dz, vec2(0.0), u_map);
      if(te < 0.0 || z - te <= zw){ p += dz * (z - zw); z = zw; kind = 3; break; }
      p += dz * (te + 0.002); z -= te + 0.002;
      continue;
    }
    ivec2 blk = cell / 8;
    float bm = texelFetch(u_hmax, blk, 0).r * 255.0 - 1.0;
    if(bm < z - 0.001){
      // nothing in this 8x8 block reaches z: skip to the block exit, or down to the block's top
      float te = boxExit(p, dz, vec2(blk * 8), vec2(blk * 8 + 8));
      float zExit = z - te - 0.002;
      if(zExit > bm){ zExit = max(zExit, zw); p += dz * (z - zExit); z = zExit; continue; }
      float zn = max(bm + 0.0005, zw);
      if(zn < z){ p += dz * (z - zn); z = zn; }
      if(z <= zw) continue;
      cell = ivec2(floor(p));
    }
    hm = texelFetch(u_hm, cell, 0);
    H = floor(hm.r * 255.0 + 0.5) - 1.0;
    if(z <= H){ kind = 2; break; }
    float te = boxExit(p, dz, vec2(cell), vec2(cell) + 1.0);
    if(z - te <= H){ p += dz * (z - H); z = H; kind = 1; break; }
    p += dz * (te + 0.0015); z -= te + 0.0015;
  }
  return kind;
}
vec3 pixelRay(vec2 fc){
  vec2 ndc = fc / u_view * 2.0 - 1.0;
  // The first two VP rows are the scaled right and up vectors, and the
  // fourth is the forward vector. Undo their projection scales.
  vec3 right = vec3(u_vp[0][0], u_vp[1][0], u_vp[2][0]);
  vec3 up = vec3(u_vp[0][1], u_vp[1][1], u_vp[2][1]);
  vec3 forward = vec3(u_vp[0][3], u_vp[1][3], u_vp[2][3]);
  return normalize(forward + ndc.x * right / dot(right, right)
    + ndc.y * up / dot(up, up));
}
int marchPerspective(vec3 ray, out vec2 p, out float z, out float H, out vec4 hm, out ivec2 cell){
  H = -1.0;
  hm = vec4(0.0);
  cell = ivec2(0);
  float start = 1.0 / dot(ray, vec3(u_vp[0][3], u_vp[1][3], u_vp[2][3]));
  float end = u_far;
  float water = u_far + 1.0;
  float zw = u_wl - 1.0;
  if(u_water > 0.5 && ray.z < 0.0){
    float t = (zw - u_eye.z) / ray.z;
    vec2 wp = u_eye.xy + ray.xy * t;
    bool inMap = all(greaterThanEqual(wp, vec2(0.0))) && all(lessThan(wp, u_map));
    if(t >= start && t <= end && (u_ocean > 0.5 || inMap)){
      water = t;
      end = t;
    }
  }
  // Only march the finite part of the ray that could touch a heightmap column.
  vec2 direction = ray.xy;
  if(abs(direction.x) < 1e-6) direction.x = 1e-6;
  if(abs(direction.y) < 1e-6) direction.y = 1e-6;
  float entry = boxEntry(u_eye.xy, direction, vec2(0.0), u_map);
  if(entry >= 0.0){
    float mapExit = boxExit(u_eye.xy, direction, vec2(0.0), u_map);
    end = min(end, mapExit);
    float t = max(start, entry + 0.001);
    if(ray.z < 0.0){
      t = max(t, (u_mapTop - u_eye.z) / ray.z);
    } else if(u_eye.z + t * ray.z > u_mapTop){
      t = end + 1.0;
    }
    for(int i = 0; i < 1024; i++){
      if(t > end) break;
      vec3 point = u_eye + t * ray;
      p = point.xy;
      z = point.z;
      cell = ivec2(floor(p));
      if(any(lessThan(cell, ivec2(0))) || any(greaterThanEqual(cell, ivec2(u_map)))) break;
      ivec2 block = cell / 8;
      float maxZ = floor(texelFetch(u_hmax, block, 0).r * 255.0 + 0.5) - 1.0;
      if(z > maxZ){
        float exit = boxExit(p, direction, vec2(block * 8), vec2(block * 8 + 8)) + 0.001;
        if(ray.z < 0.0) exit = min(exit, (maxZ - z) / ray.z);
        // A ray exactly on a block's top must advance even after rounding.
        if(exit > 0.0005){
          t += exit;
          continue;
        }
      }
      hm = texelFetch(u_hm, cell, 0);
      H = floor(hm.r * 255.0 + 0.5) - 1.0;
      if(z <= H) return H - z < 0.002 ? 1 : 2;
      float exit = boxExit(p, direction, vec2(cell), vec2(cell) + 1.0);
      if(ray.z < 0.0){
        float hit = (H - z) / ray.z;
        if(hit <= exit && t + hit <= end){
          p += ray.xy * hit;
          z = H;
          return 1;
        }
      }
      t += exit + 0.001;
    }
  }
  if(water <= u_far){
    p = u_eye.xy + water * ray.xy;
    z = zw;
    return 3;
  }
  p = vec2(0.0);
  z = 0.0;
  return 0;
}
void main(){
  vec2 fc = gl_FragCoord.xy;
  float zw = u_wl - 1.0;
  ivec2 mapi = ivec2(u_map);
  vec2 p;
  float z, H;
  vec4 hm;
  ivec2 cell;
  int kind;
  if(u_persp > 0.5){
    vec3 ray = pixelRay(fc);
    kind = marchPerspective(ray, p, z, H, hm, cell);
    if(kind == 0){
      o = vec4(skyColor(ray.z), 1.0);
      gl_FragDepth = 1.0;
      return;
    }
  } else {
    kind = marchTop(fc, p, z, H, hm, cell);
    if(kind == 0) discard;
  }
  vec3 col;
  float zh = z;
  if(kind == 3){
    bool inside = p.x >= 0.0 && p.y >= 0.0 && p.x < u_map.x && p.y < u_map.y;
    if(u_water < 0.5 || (!inside && u_ocean < 0.5)) discard;
    ivec2 ip = clamp(ivec2(floor(p)), ivec2(0), mapi - 1);
    vec4 wm = texelFetch(u_hm, ip, 0);
    if(inside && floor(wm.r * 255.0 + 0.5) - 1.0 >= zw) discard;
    vec3 bed = inside ? texelFetch(u_ground, ip, 0).rgb : vec3(0.8, 0.7, 0.5);
    col = waterColor(p, inside, wm, bed);
    vec4 sh = texelFetch(u_shadow, ivec2(fc * 0.5), 0);
    if(sh.r * 255.0 > 0.5) col *= (1.0 - u_shadowStr * 0.7);
    col *= lighting(vec3(p, zw));
    zh = zw;
  } else {
    float h = H + 1.0;
    float mat = floor(hm.g * 255.0 + 0.5);
    if(kind == 1){
      col = texelFetch(u_ground, cell, 0).rgb;
      vec4 sh = texelFetch(u_shadow, ivec2(fc * 0.5), 0);
      float sb = sh.r * 255.0;
      if(sb > 0.5 && abs(sb - 1.0 - h) < 4.5) col *= (1.0 - u_shadowStr);
      // soft rim light on ledge edges
      float ex = texelFetch(u_hm, clamp(cell + ivec2(0, 1), ivec2(0), mapi - 1), 0).r * 255.0;
      if(ex < h - 2.0) col *= 1.06;
    } else {
      col = side(mat, floor(z), h, p);
    }
    col *= lighting(vec3(p, z));
  }
  vec3 world = vec3(p, zh);
  o = vec4(fog(col, world), 1.0);
  if(u_persp > 0.5){
    vec4 clip = u_vp * vec4(world, 1.0);
    gl_FragDepth = clamp(0.5 + 0.5 * clip.z / clip.w, 0.0, 1.0);
  } else {
    vec2 rr = rotv(p);
    float key = rr.y + zh * u_gy;
    gl_FragDepth = clamp(0.5 - key / 8192.0, 0.0, 1.0);
  }
}`;

// ---------------- composite (FXAA + grade) ----------------
const POST_VS = `#version 300 es
layout(location=0) in vec2 a_c;
out vec2 v_uv;
void main(){ v_uv = a_c + 0.5; gl_Position = vec4(a_c*2.0, 0.0, 1.0); }`;
const POST_FS = `#version 300 es
precision highp float;
uniform sampler2D u_scene;
uniform vec2 u_low;
uniform vec2 u_screen;
uniform float u_fade;
uniform float u_wipe;
uniform vec2 u_wipeC;
uniform float u_flash;
uniform float u_lb;
uniform float u_aa;
in vec2 v_uv;
out vec4 o;
vec3 fxaa(vec2 uv){
  vec2 px = 1.0 / u_low;
  vec3 L = vec3(0.299, 0.587, 0.114);
  vec3 cNW = texture(u_scene, uv + vec2(-1.0, -1.0) * px).rgb;
  vec3 cNE = texture(u_scene, uv + vec2( 1.0, -1.0) * px).rgb;
  vec3 cSW = texture(u_scene, uv + vec2(-1.0,  1.0) * px).rgb;
  vec3 cSE = texture(u_scene, uv + vec2( 1.0,  1.0) * px).rgb;
  vec3 cM  = texture(u_scene, uv).rgb;
  float lNW = dot(cNW, L), lNE = dot(cNE, L), lSW = dot(cSW, L), lSE = dot(cSE, L), lM = dot(cM, L);
  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
  float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), ((lNW + lSW) - (lNE + lSE)));
  float red = max((lNW + lNE + lSW + lSE) * 0.03125, 1.0 / 128.0);
  float rcp = 1.0 / (min(abs(dir.x), abs(dir.y)) + red);
  dir = clamp(dir * rcp, vec2(-8.0), vec2(8.0)) * px;
  vec3 a = 0.5 * (texture(u_scene, uv + dir * (1.0/3.0 - 0.5)).rgb + texture(u_scene, uv + dir * (2.0/3.0 - 0.5)).rgb);
  vec3 b = a * 0.5 + 0.25 * (texture(u_scene, uv + dir * -0.5).rgb + texture(u_scene, uv + dir * 0.5).rgb);
  float lB = dot(b, L);
  return (lB < lMin || lB > lMax) ? a : b;
}
void main(){
  vec2 uv = gl_FragCoord.xy / u_screen;
  vec3 c = u_aa > 0.5 ? fxaa(uv) : texture(u_scene, uv).rgb;
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, 1.08);
  c = (c - 0.5) * 1.03 + 0.5;
  vec2 q = uv - 0.5;
  c *= 1.0 - dot(q, q) * 0.32;
  if(u_wipe > 0.001){
    vec2 asp = vec2(u_screen.x / u_screen.y, 1.0);
    float rr = (1.0 - u_wipe) * 1.25;
    float dd = length((uv - u_wipeC) * asp);
    c = mix(c, vec3(0.02, 0.02, 0.04), smoothstep(rr - 0.004, rr + 0.004, dd));
  }
  c = mix(c, vec3(0.0), u_fade);
  c = mix(c, vec3(1.0), u_flash);
  float lb = u_lb * 0.11;
  if(uv.y < lb || uv.y > 1.0 - lb) c = vec3(0.0);
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

function compile(gl, vs, fs, name) {
  const mk = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(s);
      console.error(name, log, src.split('\n').map((l, i) => (i + 1) + ': ' + l).join('\n'));
      throw new Error('shader ' + name + ': ' + log);
    }
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, mk(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link ' + name + ': ' + gl.getProgramInfoLog(p));
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    const nm = info.name.replace(/\[0\]$/, '');
    u[nm] = gl.getUniformLocation(p, info.name);
  }
  return { p, u };
}

export class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, premultipliedAlpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl) throw new Error('WebGL2를 지원하지 않는 브라우저예요.');
    this.gl = gl;
    this.canvas = canvas;
    this.prog = {
      slice: compile(gl, SLICE_VS, SLICE_FS, 'slice'),
      solid: compile(gl, SOLID_VS, SOLID_FS, 'solid'),
      shadow: compile(gl, SHADOW_VS, SHADOW_FS, 'shadow'),
      decal: compile(gl, SLICE_VS, DECAL_FS, 'decal'),
      part: compile(gl, PART_VS, PART_FS, 'part'),
      terr: compile(gl, FULL_VS, TERR_FS, 'terrain'),
      post: compile(gl, POST_VS, POST_FS, 'post'),
    };
    this.quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]), gl.STATIC_DRAW);
    this.vaos = {};
    for (const k of ['objs', 'decals', 'parts']) this.vaos[k] = this.makeInstVao();
    this.vaos.solid = this.makeInstVao(this.vaos.objs.buf);
    gl.bindVertexArray(this.vaos.solid.vao);
    gl.disableVertexAttribArray(0);
    this.fullVao = gl.createVertexArray();
    gl.bindVertexArray(this.fullVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.tex = { atlas: this.makeTex(), ground: this.makeTex(), hm: this.makeTex(), hmax: this.makeTex() };
    this.atlasVer = -1;
    this.mapVer = -1;
    this.low = { w: 0, h: 0 };
    this.lp = new Float32Array(24 * 4);
    this.lc = new Float32Array(24 * 4);
    this.aa = true;
  }
  makeTex() {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  makeInstVao(buf = this.gl.createBuffer()) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const inst = { vao, buf, n: 0 };
    this.instOffset(inst, 0);
    gl.bindVertexArray(null);
    return inst;
  }
  instOffset(inst, first) {
    const gl = this.gl;
    gl.bindVertexArray(inst.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, inst.buf);
    const S = 52;
    const at = (loc, n, type, norm, off) => {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, n, type, norm, S, off + first * S);
      gl.vertexAttribDivisor(loc, 1);
    };
    at(1, 4, gl.FLOAT, false, 0);
    at(2, 4, gl.FLOAT, false, 16);
    at(3, 3, gl.FLOAT, false, 32);
    at(4, 4, gl.UNSIGNED_BYTE, true, 44);
    at(5, 4, gl.UNSIGNED_BYTE, true, 48);
  }
  ensureLow(w, h) {
    if (this.low.w === w && this.low.h === h) return;
    const gl = this.gl;
    this.low = { w, h };
    const mk = () => {
      const t = this.makeTex();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      return t;
    };
    if (this.sceneTex) {
      gl.deleteTexture(this.sceneTex);
      gl.deleteTexture(this.shadowTex);
      gl.deleteRenderbuffer(this.depthRb);
      gl.deleteFramebuffer(this.sceneFb);
      gl.deleteFramebuffer(this.shadowFb);
    }
    this.sceneTex = mk();
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.sw = (w + 1) >> 1;
    this.sh = (h + 1) >> 1;
    this.shadowTex = this.makeTex();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, this.sw, this.sh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    this.depthRb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.depthRb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    this.sceneFb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.sceneTex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depthRb);
    this.shadowFb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.shadowTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  upload(name, w, h, bytes) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tex[name]);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
  }
  setInst(key, bytes, n) {
    const gl = this.gl;
    const v = this.vaos[key];
    gl.bindBuffer(gl.ARRAY_BUFFER, v.buf);
    gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.STREAM_DRAW);
    v.n = n;
  }
  common(pr, U) {
    const gl = this.gl;
    const u = pr.u;
    gl.useProgram(pr.p);
    if (u.u_cam) gl.uniform2f(u.u_cam, U[0], U[1]);
    if (u.u_rot) gl.uniform2f(u.u_rot, Math.cos(U[2]), Math.sin(U[2]));
    if (u.u_view) gl.uniform2f(u.u_view, this.low.w, this.low.h);
    if (u.u_zoom) gl.uniform1f(u.u_zoom, U[3]);
    if (u.u_gy) gl.uniform1f(u.u_gy, U[4]);
    if (u.u_time) gl.uniform1f(u.u_time, U[5]);
    if (u.u_vp && U[PERSP_OFFSET]) gl.uniformMatrix4fv(u.u_vp, false, U, VP_OFFSET, 16);
    if (u.u_eye && U[PERSP_OFFSET]) gl.uniform3fv(u.u_eye, U, EYE_OFFSET, 3);
    if (u.u_persp) gl.uniform1f(u.u_persp, U[PERSP_OFFSET] ?? 0);
    if (u.u_far && U[PERSP_OFFSET]) gl.uniform1f(u.u_far, U[FAR_OFFSET]);
    if (u.u_island) gl.uniform1f(u.u_island, this.island ? 1 : 0);
    if (u.u_atlas) gl.uniform2f(u.u_atlas, this.atlasW, this.atlasH);
    if (u.u_amb) gl.uniform3f(u.u_amb, U[6], U[7], U[8]);
    if (u.u_nl) gl.uniform1i(u.u_nl, this.nl);
    if (u.u_lp) gl.uniform4fv(u.u_lp, this.lp);
    if (u.u_lc) gl.uniform4fv(u.u_lc, this.lc);
    if (u.u_map) gl.uniform2f(u.u_map, U[11], U[12]);
    if (u.u_tex) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex.atlas); gl.uniform1i(u.u_tex, 0); }
    if (u.u_ground) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.tex.ground); gl.uniform1i(u.u_ground, 1); }
    if (u.u_hm) { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.tex.hm); gl.uniform1i(u.u_hm, 2); }
    if (u.u_shadow) { gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.shadowTex); gl.uniform1i(u.u_shadow, 3); }
    if (u.u_hmax) { gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, this.tex.hmax); gl.uniform1i(u.u_hmax, 4); }
    if (u.u_shadowStr) gl.uniform1f(u.u_shadowStr, U[22]);
    if (u.u_sun) gl.uniform2f(u.u_sun, U[20], U[21]);
    if (u.u_wl) gl.uniform1f(u.u_wl, U[10]);
    if (u.u_dark) gl.uniform1f(u.u_dark, U[29]);
    if (u.u_ztop) gl.uniform1f(u.u_ztop, U[23]);
    if (u.u_mapTop) gl.uniform1f(u.u_mapTop, U[19]);
  }
  draw(U, lights, nl, opts) {
    const gl = this.gl;
    const { w, h } = this.low;
    this.island = opts.ocean;
    this.nl = Math.min(nl, 24);
    this.lp.fill(0);
    this.lc.fill(0);
    for (let i = 0; i < this.nl; i++) {
      for (let k = 0; k < 4; k++) {
        this.lp[i * 4 + k] = lights[i * 8 + k];
        this.lc[i * 4 + k] = lights[i * 8 + 4 + k];
      }
    }
    // ---- shadow pass ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFb);
    gl.viewport(0, 0, this.sw, this.sh);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    if (U[22] > 0 && this.vaos.objs.n > 0) {
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.MAX);
      gl.blendFunc(gl.ONE, gl.ONE);
      this.common(this.prog.shadow, U);
      gl.bindVertexArray(this.vaos.objs.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.vaos.objs.n);
      gl.blendEquation(gl.FUNC_ADD);
    }
    gl.disable(gl.BLEND);
    // ---- scene ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFb);
    gl.viewport(0, 0, w, h);
    gl.clearColor(U[32], U[33], U[34], 1);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    // terrain + water (one full-screen raymarch, writes depth)
    const tp = this.prog.terr;
    this.common(tp, U);
    gl.uniform1f(tp.u.u_water, opts.water ? 1 : 0);
    gl.uniform1f(tp.u.u_ocean, opts.ocean ? 1 : 0);
    gl.bindVertexArray(this.fullVao);
    if (!opts.noterr) gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // decals
    if (this.vaos.decals.n > 0) {
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      gl.depthMask(false);
      this.common(this.prog.decal, U);
      gl.uniform1f(this.prog.decal.u.u_bias, 0.35);
      gl.bindVertexArray(this.vaos.decals.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.vaos.decals.n);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    // objects: the solid suffix uses the same uploaded instance buffer.
    const solid = Math.min(this.vaos.objs.n, U[SOLID_OFFSET] ?? 0);
    const flat = this.vaos.objs.n - solid;
    if (solid > 0) {
      this.common(this.prog.solid, U);
      this.instOffset(this.vaos.solid, flat);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, solid);
    }
    if (flat > 0) {
      this.common(this.prog.slice, U);
      gl.uniform1f(this.prog.slice.u.u_bias, 0.05);
      gl.bindVertexArray(this.vaos.objs.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, flat);
    }
    // particles
    if (this.vaos.parts.n > 0) {
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      gl.depthMask(false);
      this.common(this.prog.part, U);
      gl.bindVertexArray(this.vaos.parts.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.vaos.parts.n);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    gl.disable(gl.DEPTH_TEST);
    // ---- composite ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const cw = this.canvas.width, ch = this.canvas.height;
    gl.viewport(0, 0, cw, ch);
    const pr = this.prog.post;
    gl.useProgram(pr.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
    gl.uniform1i(pr.u.u_scene, 0);
    gl.uniform2f(pr.u.u_low, w, h);
    gl.uniform2f(pr.u.u_screen, cw, ch);
    gl.uniform1f(pr.u.u_fade, U[13]);
    gl.uniform1f(pr.u.u_wipe, U[14]);
    gl.uniform2f(pr.u.u_wipeC, 0.5 + U[15] / w, 0.5 - U[16] / h);
    gl.uniform1f(pr.u.u_flash, U[30]);
    gl.uniform1f(pr.u.u_lb, U[31]);
    gl.uniform1f(pr.u.u_aa, this.aa ? 1 : 0);
    gl.bindVertexArray(this.fullVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }
}
