#version 300 es
// Fertiges Bild aus dem Zwischenspeicher unverändert auf den Bildschirm kopieren.
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
void main() {
  outColor = texture(uTex, vUv);
}
