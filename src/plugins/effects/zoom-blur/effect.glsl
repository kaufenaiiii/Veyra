// Zoom-Unschärfe: 32 Proben auf der Linie vom Punkt zur Mitte, vormultipliziert gemittelt.
// Ein kleiner Zufallsversatz je Pixel verhindert sichtbare Stufen.
vec4 effect(vec2 uv) {
  vec2 center = vec2(x / 100.0, 1.0 - y / 100.0);
  float s = amount / 100.0 * 0.3;
  float jitter = rand(vec3(uv * uResolution, 0.0)) / 32.0;
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 32; i++) {
    float f = float(i) / 32.0 + jitter;
    sum += texture(uTex, uv + (center - uv) * s * f);
  }
  vec4 c = sum / 32.0;
  return c.a > 0.0 ? vec4(c.rgb / c.a, c.a) : vec4(0.0);
}
