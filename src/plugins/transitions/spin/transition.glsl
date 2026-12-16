float easeInOut(float t) {
  return t < 0.5 ? 4.0 * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 3.0) / 2.0;
}
// Drehen: eine ganze Umdrehung über den Übergang; zur Mitte hin werden die Bilder kleiner.
vec2 turn(vec2 uv, float a, float s) {
  vec2 p = uv - 0.5;
  p.x *= ratio;
  float c = cos(a);
  float sn = sin(a);
  p = vec2(c * p.x - sn * p.y, sn * p.x + c * p.y) / s;
  p.x /= ratio;
  return p + 0.5;
}
vec4 sampleSide(bool useTo, vec2 p) {
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) return vec4(0.0);
  return useTo ? getToColor(p) : getFromColor(p);
}
vec4 transition(vec2 uv) {
  float dir = direction == 0 ? 1.0 : -1.0;
  float e = easeInOut(progress);
  float k = smoothstep(0.0, 1.0, 1.0 - abs(2.0 * progress - 1.0));
  float s = 1.0 - shrink / 100.0 * k;
  float m = smoothstep(0.45, 0.55, progress);
  vec4 a = sampleSide(false, turn(uv, dir * 6.28318530718 * e, s));
  vec4 b = sampleSide(true, turn(uv, dir * 6.28318530718 * (e - 1.0), s));
  return mix(a, b, m);
}
