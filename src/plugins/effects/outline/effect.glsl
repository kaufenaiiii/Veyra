vec4 effect(vec2 uv) {
  vec2 d = widthPx * uScale / uResolution;
  vec4 c = getColor(uv);
  vec3 x = getColor(uv+vec2(d.x,0)).rgb - getColor(uv-vec2(d.x,0)).rgb;
  vec3 y = getColor(uv+vec2(0,d.y)).rgb - getColor(uv-vec2(0,d.y)).rgb;
  float edge = smoothstep(0.04, 0.58, length(abs(x)+abs(y)));
  return vec4(mix(c.rgb, c.rgb*0.12 + ink*edge, amount * 0.01), c.a);
}
