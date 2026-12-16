// Filmkorn: neues Rauschen für jedes Bild (24 pro Sekunde), am stärksten in den Mitteltönen.
vec4 effect(vec2 uv) {
  vec4 c = getColor(uv);
  vec2 cell = uv * uResolution / max(1.0, size * uScale);
  float frame = floor(uTime * 24.0) * 3.0;
  vec3 n = colored
    ? vec3(rand(vec3(cell, frame)), rand(vec3(cell, frame + 1.0)), rand(vec3(cell, frame + 2.0)))
    : vec3(rand(vec3(cell, frame)));
  float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  float w = 1.0 - pow(abs(l - 0.5) * 2.0, 2.0) * 0.6;
  return vec4(c.rgb + (n - 0.5) * amount / 100.0 * 0.4 * w, c.a);
}
