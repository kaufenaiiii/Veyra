// Verpixeln: Blockgröße wächst bis zur Mitte und schrumpft danach wieder; in der Mitte wechselt das Bild.
vec4 transition(vec2 uv) {
  float k = smoothstep(0.0, 1.0, 1.0 - abs(2.0 * progress - 1.0));
  float px = blockSize * uScale * k;
  if (px >= 1.0) {
    vec2 cell = vec2(px) / uResolution;
    uv = (floor((uv - 0.5) / cell) + 0.5) * cell + 0.5;
  }
  return mix(getFromColor(uv), getToColor(uv), smoothstep(0.4, 0.6, progress));
}
