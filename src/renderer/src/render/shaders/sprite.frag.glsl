#version 300 es
// Textur mit Deckkraft (vormultipliertes Alpha → sauberes Überblenden ohne dunkle Ränder).
// uSplit > 0: Rot- und Blaukanal seitlich versetzt (Glitch-Effekt).
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform float uOpacity;
uniform float uSplit; // Versatz in Texturkoordinaten
vec4 tap(vec2 uv) {
  // außerhalb des Textbilds durchsichtig (nicht den Rand verschmieren)
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec4(0.0);
  return texture(uTex, uv);
}
void main() {
  vec4 c = tap(vUv);
  if (uSplit > 0.0) {
    vec4 r = tap(vUv - vec2(uSplit, 0.0));
    vec4 b = tap(vUv + vec2(uSplit, 0.0));
    c = vec4(r.r, c.g, b.b, max(c.a, max(r.a, b.a)));
  }
  outColor = c * uOpacity;
}
