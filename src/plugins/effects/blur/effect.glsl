// Gauß-Weichzeichner in zwei Durchläufen: erst waagrecht (uPass 0), dann senkrecht (uPass 1).
// Gemittelt wird mit vormultiplizierten Farben (texture statt getColor) → keine dunklen Ränder.
vec4 effect(vec2 uv) {
  float r = radius * uScale; // Pixel in diesem Bild
  if (r < 0.5) return getColor(uv);
  vec2 dir = (uPass == 0 ? vec2(1.0, 0.0) : vec2(0.0, 1.0)) / uResolution;
  vec4 sum = vec4(0.0);
  float wsum = 0.0;
  for (int i = -16; i <= 16; i++) {
    float x = float(i) / 16.0;
    float w = exp(-x * x * 4.5);
    sum += texture(uTex, uv + dir * x * r) * w;
    wsum += w;
  }
  vec4 c = sum / wsum;
  return c.a > 0.0 ? vec4(c.rgb / c.a, c.a) : vec4(0.0);
}
