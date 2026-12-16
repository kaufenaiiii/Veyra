// Wackeln: weiche Bewegung aus mehreren Sinuswellen. Das Bild wird gerade so weit vergrößert,
// dass beim Verschieben und Drehen keine Ränder sichtbar werden.
vec4 effect(vec2 uv) {
  float t = uTime * speed;
  vec2 off = vec2(sin(t * 1.7) * 0.6 + sin(t * 3.1 + 1.3) * 0.4, sin(t * 1.3 + 2.1) * 0.6 + sin(t * 2.9 + 0.4) * 0.4);
  vec2 px = amount * uScale / uResolution;
  float maxRot = radians(rotate);
  float rot = maxRot * (sin(t * 1.1 + 0.7) * 0.7 + sin(t * 2.3) * 0.3);
  float aspect = max(uResolution.x / uResolution.y, uResolution.y / uResolution.x);
  float zoom = 1.0 + 2.0 * max(px.x, px.y) + maxRot * aspect;
  vec2 p = (uv - 0.5) * uResolution;
  p = mat2(cos(rot), sin(rot), -sin(rot), cos(rot)) * p / zoom;
  return getColor(p / uResolution + 0.5 + off * px);
}
