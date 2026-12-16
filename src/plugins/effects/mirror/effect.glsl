// Spiegeln. Mit „Nur eine Hälfte“ bleibt die linke (bzw. obere) Hälfte und erscheint gespiegelt daneben.
vec4 effect(vec2 uv) {
  vec2 p = uv;
  if (symmetric) {
    if (flipX) p.x = 0.5 - abs(p.x - 0.5);
    if (flipY) p.y = 0.5 + abs(p.y - 0.5);
  } else {
    if (flipX) p.x = 1.0 - p.x;
    if (flipY) p.y = 1.0 - p.y;
  }
  return getColor(p);
}
