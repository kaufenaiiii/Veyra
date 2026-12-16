vec4 effect(vec2 uv) {
  vec4 c = getColor(uv);
  vec2 p = (uv - 0.5) * uResolution / (spacing * uScale);
  p = mat2(0.866, 0.5, -0.5, 0.866) * p;
  float d = length(fract(p) - 0.5);
  float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
  float aa = max(fwidth(d), 0.01);
  float ink = smoothstep(d-aa, d+aa, 0.68 * (1.0-l));
  return vec4(mix(c.rgb, mix(c.rgb * 0.8 + 0.22, vec3(0.04), ink), amount * 0.01), c.a);
}
