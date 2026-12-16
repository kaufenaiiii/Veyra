vec4 effect(vec2 uv) {
  vec4 c = getColor(uv);
  vec3 weights = vec3(0.2126, 0.7152, 0.0722);
  float l = dot(c.rgb, weights);
  vec3 a = c.rgb - l;
  vec3 b = targetColor - dot(targetColor, weights);
  float similarity = dot(a,b) / max(0.00001, length(a) * length(b));
  float keep = smoothstep(cos(radians(tolerance + 14.0)), cos(radians(tolerance)), similarity);
  return vec4(mix(c.rgb, vec3(l), amount * 0.01 * (1.0 - keep)), c.a);
}
