float easeInOut(float t) {
  return t < 0.5 ? 4.0 * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 3.0) / 2.0;
}
// Kreis: Abstand zur Bildmitte (in Bildhöhen, damit es ein Kreis bleibt) gegen einen wachsenden Radius.
vec4 transition(vec2 uv) {
  vec2 p = uv - 0.5;
  p.x *= ratio;
  float d = length(p);
  float maxR = length(vec2(0.5 * ratio, 0.5));
  float s = max(softness / 100.0 * 0.25, 1.5 / uResolution.y);
  float e = easeInOut(progress);
  float m;
  if (direction == 0) {
    float r = e * (maxR + s);
    m = 1.0 - smoothstep(r - s, r, d);
  } else {
    float r = (1.0 - e) * (maxR + s);
    m = smoothstep(r - s, r, d);
  }
  return mix(getFromColor(uv), getToColor(uv), m);
}
