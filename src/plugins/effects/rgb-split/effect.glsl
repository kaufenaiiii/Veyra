// RGB-Split: Rot in die eine, Blau in die andere Richtung versetzt; Grün bleibt.
vec4 effect(vec2 uv) {
  float d = amount * uScale;
  if (jitter) d *= 0.3 + 1.4 * rand(vec3(floor(uTime * 12.0), 0.0, 0.0));
  float a = radians(angle);
  vec2 off = vec2(cos(a), sin(a)) * d / uResolution;
  vec4 r = getColor(uv + off);
  vec4 g = getColor(uv);
  vec4 b = getColor(uv - off);
  return vec4(r.r, g.g, b.b, max(max(r.a, g.a), b.a));
}
