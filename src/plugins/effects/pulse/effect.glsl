// Pulsieren: auf jeden Schlag springt das Bild etwas größer und gleitet zurück.
vec4 effect(vec2 uv) {
  float beat = fract(uTime * tempo / 60.0);
  float z = 1.0 + amount / 100.0 * 0.15 * exp(-beat * 6.0);
  return getColor((uv - 0.5) / z + 0.5);
}
