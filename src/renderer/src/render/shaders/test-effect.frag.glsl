#version 300 es
// Test-Effekt aus Phase 0: RGB-Split + Vignette. uStrength = 0 → Original.
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform float uStrength;

void main() {
  // außerhalb des Bildes (Ränder bei anderem Seitenverhältnis) → nichts zeichnen,
  // damit darunterliegende Ebenen sichtbar bleiben
  if (any(lessThan(vUv, vec2(0.0))) || any(greaterThan(vUv, vec2(1.0)))) discard;
  vec2 off = vec2(0.006 * uStrength, 0.0);
  float r = texture(uTex, vUv + off).r;
  float g = texture(uTex, vUv).g;
  float b = texture(uTex, vUv - off).b;
  vec3 c = vec3(r, g, b);
  float d = distance(vUv, vec2(0.5));
  c *= mix(1.0, smoothstep(0.85, 0.35, d), uStrength);
  outColor = vec4(c, 1.0);
}
