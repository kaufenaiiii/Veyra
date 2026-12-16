// Zoom: bis zur Mitte wird das alte Bild immer schneller vergrößert (mit Unschärfe zur Mitte hin),
// danach kommt das neue Bild aus derselben Vergrößerung zurück. Vergrößert → nie schwarze Ränder.
vec4 zoomed(bool useTo, vec2 uv, float s) {
  if (s <= 1.0001) return useTo ? getToColor(uv) : getFromColor(uv);
  float jitter = rand(vec3(gl_FragCoord.xy, 5.0));
  vec4 acc = vec4(0.0);
  for (int i = 0; i < 12; i++) {
    float f = 1.0 + (s - 1.0) * 0.4 * (float(i) + jitter) / 12.0;
    vec2 p = 0.5 + (uv - 0.5) / (s * f);
    acc += useTo ? getToColor(p) : getFromColor(p);
  }
  return acc / 12.0;
}
vec4 transition(vec2 uv) {
  float k = strength / 100.0 * 2.0;
  float x = clamp(progress * 2.0, 0.0, 1.0);
  float y = clamp(2.0 - progress * 2.0, 0.0, 1.0);
  float m = smoothstep(0.45, 0.55, progress);
  vec4 a = m < 1.0 ? zoomed(false, uv, 1.0 + k * x * x) : vec4(0.0);
  vec4 b = m > 0.0 ? zoomed(true, uv, 1.0 + k * y * y) : vec4(0.0);
  return mix(a, b, m);
}
