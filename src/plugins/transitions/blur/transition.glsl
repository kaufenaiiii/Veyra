// Unschärfe: Weichzeichnen mit Proben in einer Scheibe (Sonnenblumen-Muster, je Pixel gedreht → Körnung statt Doppelbilder).
vec4 blurred(bool useTo, vec2 uv, float radius) {
  if (radius < 0.5) return useTo ? getToColor(uv) : getFromColor(uv);
  float turn0 = rand(vec3(gl_FragCoord.xy, 9.0)) * 6.28318530718;
  vec2 px = radius / uResolution;
  vec4 acc = vec4(0.0);
  for (int i = 0; i < 32; i++) {
    float fi = float(i) + 0.5;
    float r = sqrt(fi / 32.0);
    float a = fi * 2.39996323 + turn0;
    vec2 p = clamp(uv + vec2(cos(a), sin(a)) * r * px, 0.0, 1.0);
    acc += useTo ? getToColor(p) : getFromColor(p);
  }
  return acc / 32.0;
}
vec4 transition(vec2 uv) {
  float k = smoothstep(0.0, 1.0, 1.0 - abs(2.0 * progress - 1.0));
  float radius = amount * uScale * k;
  float m = smoothstep(0.3, 0.7, progress);
  vec4 a = m < 1.0 ? blurred(false, uv, radius) : vec4(0.0);
  vec4 b = m > 0.0 ? blurred(true, uv, radius) : vec4(0.0);
  return mix(a, b, m);
}
