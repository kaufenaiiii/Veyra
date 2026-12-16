// Auflösen: jeder Block bekommt eine feste Zufallszahl; ist der Fortschritt darüber, zeigt er das neue Bild.
vec4 transition(vec2 uv) {
  float px = max(1.0, grain * uScale);
  float n = rand(vec3(floor(uv * uResolution / px), 11.0));
  float s = 0.08;
  float t = progress * (1.0 + 2.0 * s) - s;
  return mix(getFromColor(uv), getToColor(uv), smoothstep(n - s, n + s, t));
}
