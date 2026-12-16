// Schärfen (Unscharf maskieren): Unterschied zum Mittel der vier Nachbarn verstärken.
vec4 effect(vec2 uv) {
  vec4 c = getColor(uv);
  vec2 d = vec2(max(1.0, radius * uScale)) / uResolution;
  vec3 n = getColor(uv + vec2(d.x, 0.0)).rgb + getColor(uv - vec2(d.x, 0.0)).rgb
         + getColor(uv + vec2(0.0, d.y)).rgb + getColor(uv - vec2(0.0, d.y)).rgb;
  return vec4(c.rgb + (c.rgb - n * 0.25) * amount / 100.0 * 2.0, c.a);
}
