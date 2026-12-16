vec4 effect(vec2 uv) {
  vec4 c = getColor(uv);
  float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  vec3 tint = mix(darkTone, lightTone, smoothstep(0.0, 1.0, l));
  return vec4(mix(c.rgb, tint, amount * 0.01), c.a);
}
