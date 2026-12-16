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
// Schieben: beide Bilder bewegen sich gemeinsam; das neue liegt direkt hinter dem alten.
vec4 transition(vec2 uv) {
  vec2 d = moveDir();
  vec2 p = uv - d * easeInOut(progress);
  if (p.x >= 0.0 && p.x <= 1.0 && p.y >= 0.0 && p.y <= 1.0) return getFromColor(p);
  return getToColor(p + d);
}
