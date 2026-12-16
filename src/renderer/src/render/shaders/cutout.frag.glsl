#version 300 es
// Hintergrund entfernen: Clip (schon mit seinen Effekten) mit der KI-Maske mischen.
// uFg und der Unschärfe-Hintergrund liegen als Zwischenbild "unten zuerst" vor (vUv wie im Bild),
// Maske und Hintergrund-Bild sind hochgeladene Bilder "oben zuerst" → y umdrehen.
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uFg;
uniform sampler2D uMask;
uniform sampler2D uBg;
uniform int uMode;        // 0 durchsichtig, 1 Farbe, 2 Unschärfe (uBg = Zwischenbild), 3 Bild (uBg = Bild)
uniform vec3 uColor;
uniform vec2 uEdge;       // Radius der weichen Kante in Bildkoordinaten (0 = Maske unverändert)
uniform vec4 uBgRect;     // Bild: Ausschnitt (Versatz xy, Größe zw), damit es den Clip füllt

float maskAt(vec2 uv) {
  return texture(uMask, vec2(uv.x, 1.0 - uv.y)).r;
}

float alphaAt(vec2 uv) {
  if (uEdge.x <= 0.0) return maskAt(uv);
  // weiche Kante: Maske über eine Kreisscheibe gemittelt (Gewicht zur Mitte hin stärker)
  float sum = 0.0;
  float wsum = 0.0;
  for (int y = -3; y <= 3; y++) {
    for (int x = -3; x <= 3; x++) {
      vec2 o = vec2(float(x), float(y)) / 3.0;
      float d = dot(o, o);
      if (d > 1.0) continue;
      float w = 1.0 - d * 0.8;
      sum += maskAt(uv + o * uEdge) * w;
      wsum += w;
    }
  }
  return sum / wsum;
}

void main() {
  vec4 fg = texture(uFg, vUv);
  // kleine Reste der Videokompression (fast schwarz / fast weiß) glatt ziehen
  float a = smoothstep(0.02, 0.98, alphaAt(vUv));
  vec4 bg = vec4(0.0);
  if (uMode == 1) bg = vec4(uColor, 1.0) * fg.a;
  else if (uMode == 2) bg = texture(uBg, vUv);
  else if (uMode == 3) bg = texture(uBg, uBgRect.xy + vec2(vUv.x, 1.0 - vUv.y) * uBgRect.zw) * fg.a;
  outColor = fg * a + bg * (1.0 - a);
}
