// Welle: jede Bildzeile wird waagrecht verschoben (Sinus über die Höhe, läuft mit der Zeit).
// Leicht vergrößert, damit an den Seiten kein Rand entsteht.
vec4 effect(vec2 uv) {
  float a = amount * uScale / uResolution.x;
  float ph = (uv.y * count + uTime * speed) * 6.2831853;
  vec2 p = (uv - 0.5) / (1.0 + 2.0 * a) + 0.5;
  p.x += sin(ph) * a;
  return getColor(p);
}
