// Uhr: Winkel um die Mitte, 0 = oben (12 Uhr), im Uhrzeigersinn bis 1.
vec4 transition(vec2 uv) {
  vec2 p = uv - 0.5;
  p.x *= ratio;
  float a = atan(p.x, p.y) / 6.28318530718;
  if (direction == 1) a = -a;
  a = fract(a + 1.0);
  float w = 0.004;
  float t = progress * (1.0 + w);
  float m = 1.0 - smoothstep(t - w, t, a);
  return mix(getFromColor(uv), getToColor(uv), m);
}
