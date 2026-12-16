// Schwarz-Weiß: Helligkeit nach Rec. 709, mit der Stärke zur Originalfarbe gemischt.
vec4 effect(vec2 uv) {
  vec4 c = getColor(uv);
  float g = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  return vec4(mix(c.rgb, vec3(g), amount / 100.0), c.a);
}
