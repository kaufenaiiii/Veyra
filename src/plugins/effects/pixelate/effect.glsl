// Verpixeln: jeder Block nimmt die Farbe seiner Mitte; das Raster ist zur Bildmitte ausgerichtet.
vec4 effect(vec2 uv) {
  vec2 block = vec2(max(1.0, size * uScale)) / uResolution;
  vec2 p = (floor((uv - 0.5) / block) + 0.5) * block + 0.5;
  return getColor(clamp(p, 0.0, 1.0));
}
