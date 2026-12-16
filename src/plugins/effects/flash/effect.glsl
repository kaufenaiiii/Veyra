// Blitz: volle Stärke am Clip-Anfang, klingt dann ab. Im Takt: beginnt jeden Schlag neu.
vec4 effect(vec2 uv) {
  vec4 c = getColor(uv);
  float t = uProgress * uDuration;
  if (beat) t = mod(t, 60.0 / tempo);
  float k = exp(-t / max(fade, 0.01) * 3.0) * amount / 100.0;
  return vec4(mix(c.rgb, color, clamp(k, 0.0, 1.0)), c.a);
}
