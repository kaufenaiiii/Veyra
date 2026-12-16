// Wirbel: Drehung um die Mitte, innen stärker als außen; am stärksten in der Mitte des Übergangs.
vec4 transition(vec2 uv) {
  float k = smoothstep(0.0, 1.0, 1.0 - abs(2.0 * progress - 1.0));
  vec2 p = uv - 0.5;
  p.x *= ratio;
  float R = 0.6 * max(ratio, 1.0);
  float amt = strength / 100.0 * 9.0 * k * pow(max(0.0, 1.0 - length(p) / R), 2.0);
  float c = cos(amt);
  float s = sin(amt);
  p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  p.x /= ratio;
  p = clamp(p + 0.5, 0.0, 1.0);
  return mix(getFromColor(p), getToColor(p), smoothstep(0.35, 0.65, progress));
}
