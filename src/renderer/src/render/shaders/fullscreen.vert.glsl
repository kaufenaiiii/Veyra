#version 300 es
// Bildschirmfüllendes Dreieck ohne Vertex-Buffer.
// uScale < 1 verkleinert das Bild (schwarze Ränder bei anderem Seitenverhältnis).
uniform vec2 uScale;
out vec2 vUv;
void main() {
  vec2 pos = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vec2 clip = pos * 2.0 - 1.0;
  // Videobilder liegen "oben zuerst" im Speicher → v umdrehen.
  vUv = vec2(clip.x / uScale.x, -clip.y / uScale.y) * 0.5 + 0.5;
  gl_Position = vec4(clip, 0.0, 1.0);
}
