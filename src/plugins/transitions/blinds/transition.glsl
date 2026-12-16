// Jalousie: in jedem Streifen läuft eine Kante (waagrecht: von oben nach unten, senkrecht: von links nach rechts).
vec4 transition(vec2 uv) {
  bool vertical = direction == 1;
  float pos = vertical ? uv.x : 1.0 - uv.y;
  float px = vertical ? uResolution.x : uResolution.y;
  float local = fract(pos * stripes);
  float w = clamp(1.5 * stripes / px, 0.001, 0.5);
  float t = progress * (1.0 + w);
  float m = 1.0 - smoothstep(t - w, t, local);
  return mix(getFromColor(uv), getToColor(uv), m);
}
