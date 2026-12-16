// Glitch: mehrmals pro Sekunde neue Zufallswerte. Grobe und feine Bänder verrutschen waagrecht,
// verrutschte Stellen bekommen stärkeren RGB-Versatz. Manche Momente sind heftiger als andere.
// Stärke 0 = gar keine Störung.
vec4 effect(vec2 uv) {
  float slot = floor(uTime * speed);
  float k = amount / 100.0 * (0.5 + 0.5 * rand(vec3(slot, 9.0, 0.0)));
  float coarse = floor(uv.y * 10.0 + rand(vec3(slot, 5.0, 0.0)) * 3.0);
  float fine = floor(uv.y * 60.0);
  float shift = 0.0;
  if (rand(vec3(coarse, slot, 1.0)) < 0.15 + 0.5 * k) shift += (rand(vec3(coarse, slot, 2.0)) - 0.5) * 0.3 * k;
  if (rand(vec3(fine, slot, 3.0)) < 0.1 + 0.3 * k) shift += (rand(vec3(fine, slot, 4.0)) - 0.5) * 0.1 * k;
  vec2 p = vec2(fract(uv.x + shift), uv.y);
  float split = (shift != 0.0 ? 20.0 : 6.0) * k * uScale / uResolution.x;
  vec4 c = getColor(p);
  vec4 r = getColor(vec2(fract(p.x + split), p.y));
  vec4 b = getColor(vec2(fract(p.x - split), p.y));
  return vec4(r.r, c.g, b.b, max(max(r.a, c.a), b.a));
}
