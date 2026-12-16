// Farbfilter: Überlagern (Overlay) mit der gewählten Farbe – Lichter und Schatten bleiben erhalten.
vec3 overlay(vec3 base, vec3 tone) {
  return mix(2.0 * base * tone, 1.0 - 2.0 * (1.0 - base) * (1.0 - tone), step(0.5, base));
}
vec4 effect(vec2 uv) {
  vec4 c = getColor(uv);
  return vec4(mix(c.rgb, overlay(c.rgb, color), amount / 100.0), c.a);
}
