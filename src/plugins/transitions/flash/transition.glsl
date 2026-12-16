// Blitz: Helligkeit steigt bis zur Mitte (dort ganz in der Farbe), dabei wechselt das Bild.
vec4 transition(vec2 uv) {
  vec4 a = getFromColor(uv);
  vec4 b = getToColor(uv);
  vec4 base = mix(a, b, smoothstep(0.4, 0.6, progress));
  float f = 1.0 - abs(2.0 * progress - 1.0);
  float k = pow(f, 1.5) * strength / 100.0;
  vec3 bright = base.rgb * (1.0 + 2.5 * k);
  return vec4(mix(bright, color, k * k), max(base.a, k * max(a.a, b.a)));
}
