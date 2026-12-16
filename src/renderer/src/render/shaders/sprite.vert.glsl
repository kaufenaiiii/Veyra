#version 300 es
// Rechteck (z. B. Text) an beliebiger Stelle: Mittelpunkt, Größe und Drehung in Ausgabe-Pixeln.
uniform vec2 uCanvas;
uniform vec2 uCenter;
uniform vec2 uSize;
uniform float uRot; // Bogenmaß, positiv = im Uhrzeigersinn
uniform float uPadX; // zusätzlicher Rand links/rechts in Pixeln (Platz für verschobene Farbkanäle)
uniform float uFlipY; // 1 = Quelle liegt "unten zuerst" (Zwischenbild aus einem Framebuffer)
out vec2 vUv;
void main() {
  vec2 corners[6] = vec2[](vec2(0.0, 0.0), vec2(1.0, 0.0), vec2(0.0, 1.0), vec2(0.0, 1.0), vec2(1.0, 0.0), vec2(1.0, 1.0));
  vec2 c = corners[gl_VertexID];
  vec2 size = uSize + vec2(2.0 * uPadX, 0.0);
  // Bild liegt "oben zuerst" im Speicher, y zeigt nach unten → passt ohne Umdrehen
  vUv = (c - 0.5) * size / uSize + 0.5;
  if (uFlipY > 0.5) vUv.y = 1.0 - vUv.y;
  vec2 p = (c - 0.5) * size;
  float s = sin(uRot);
  float co = cos(uRot);
  p = vec2(p.x * co - p.y * s, p.x * s + p.y * co) + uCenter;
  vec2 clip = p / uCanvas * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}
