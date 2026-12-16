// Wischen: eine Kante läuft in Richtung `angle` (0° = von links nach rechts, 90° = von unten nach oben)
// über das Bild; hinter der Kante ist das neue Bild. `softness` macht die Kante weich.
vec4 transition(vec2 uv) {
  float a = radians(angle);
  vec2 d = vec2(cos(a), sin(a));
  // Position entlang der Richtung: 0 = Startseite, 1 = Zielseite (auch für schräge Richtungen)
  float e = 0.5 * (abs(d.x) + abs(d.y));
  float pos = dot(uv - 0.5, d) / (2.0 * e) + 0.5;
  float s = softness / 100.0 * 0.5;
  float edge = progress * (1.0 + s);
  float m = 1.0 - smoothstep(edge - s - 1e-4, edge, pos);
  return mix(getFromColor(uv), getToColor(uv), m);
}
