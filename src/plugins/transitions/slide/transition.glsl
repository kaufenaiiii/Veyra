// Bewegungsrichtung: 0 = nach links, 1 = nach rechts, 2 = nach oben, 3 = nach unten (uv: y zeigt nach oben)
vec2 moveDir() {
  if (direction == 0) return vec2(-1.0, 0.0);
  if (direction == 1) return vec2(1.0, 0.0);
  if (direction == 2) return vec2(0.0, 1.0);
  return vec2(0.0, -1.0);
}
float easeInOut(float t) {
  return t < 0.5 ? 4.0 * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 3.0) / 2.0;
}
// Darüberschieben: das neue Bild kommt von der Seite herein, das alte bleibt stehen und wird dunkler.
vec4 transition(vec2 uv) {
  vec2 d = moveDir();
  float e = easeInOut(progress);
  vec2 q = uv + d * (1.0 - e);
  if (q.x >= 0.0 && q.x <= 1.0 && q.y >= 0.0 && q.y <= 1.0) return getToColor(q);
  vec4 a = getFromColor(uv);
  return vec4(a.rgb * (1.0 - e * shade / 100.0), a.a);
}
