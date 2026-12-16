// Schwarzblende: erste Hälfte vom alten Bild zur Farbe, zweite Hälfte von der Farbe zum neuen Bild.
// Die Farbe deckt nur, wo eins der Bilder ist (bei einer verkleinerten Facecam nicht das ganze Bild).
vec4 transition(vec2 uv) {
  vec4 a = getFromColor(uv);
  vec4 b = getToColor(uv);
  vec4 c = vec4(color, max(a.a, b.a));
  return progress < 0.5 ? mix(a, c, progress * 2.0) : mix(c, b, progress * 2.0 - 1.0);
}
