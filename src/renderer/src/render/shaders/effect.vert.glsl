#version 300 es
// Bildschirmfüllendes Dreieck für Effekt-Durchläufe: uv (0,0) = links unten (GL-Richtung),
// so liegen Zwischenbilder in Framebuffern ohne Umdrehen hintereinander.
out vec2 vUv;
void main() {
  vec2 pos = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = pos;
  gl_Position = vec4(pos * 2.0 - 1.0, 0.0, 1.0);
}
