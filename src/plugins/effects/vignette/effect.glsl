// Vignette: Abstand zur Bildmitte (0 = Mitte, 1 = Ecke) → weicher Übergang zur Randfarbe.
vec4 effect(vec2 uv) {
  vec4 c = getColor(uv);
  float r = length((uv - 0.5) * 2.0) / 1.41421356;
  float start = 1.0 - size / 100.0 * 0.85;
  float soft = 0.02 + softness / 100.0 * 0.8;
  float v = smoothstep(start - soft * 0.5, start + soft * 0.5, r);
  return vec4(mix(c.rgb, color, v * amount / 100.0), c.a);
}
