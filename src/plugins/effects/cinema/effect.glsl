vec4 effect(vec2 uv) {
  vec4 c = getColor(uv);
  float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  vec3 splitTone = mix(vec3(-0.09, 0.04, 0.085), vec3(0.12, 0.025, -0.07), l);
  vec3 film = mix(c.rgb, smoothstep(vec3(0.0), vec3(1.0), c.rgb), 0.38);
  film += splitTone * 4.0 * l * (1.0 - l);
  return vec4(mix(c.rgb, film, amount * 0.01), c.a);
}
