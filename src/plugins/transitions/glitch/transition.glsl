// Glitch: Zeilenstreifen springen zur Seite, einzelne Blöcke zeigen schon/noch das andere Bild,
// Rot und Blau laufen auseinander. Alles am stärksten am Schnitt, an Anfang und Ende gar nicht.
vec4 side(bool useTo, vec2 p) {
  p = clamp(p, 0.0, 1.0);
  return useTo ? getToColor(p) : getFromColor(p);
}
vec4 transition(vec2 uv) {
  float k = (1.0 - abs(2.0 * progress - 1.0)) * strength / 100.0;
  float seed = floor(progress * 24.0);
  float row = floor(uv.y * 18.0);
  float shift = 0.0;
  if (rand(vec3(row, seed, 1.0)) < k * 0.8) shift = (rand(vec3(row, seed, 2.0)) - 0.5) * 0.25 * k;
  bool useTo = progress >= 0.5;
  if (rand(vec3(floor(uv * vec2(12.0, 8.0)), seed + 50.0)) < k * 0.35) useTo = !useTo;
  vec2 p = uv + vec2(shift, 0.0);
  float split = 0.015 * k;
  vec4 c = side(useTo, p);
  float r = side(useTo, p + vec2(split, 0.0)).r;
  float b = side(useTo, p - vec2(split, 0.0)).b;
  return vec4(r, c.g, b, c.a);
}
