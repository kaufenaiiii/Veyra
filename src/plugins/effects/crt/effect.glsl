vec4 effect(vec2 uv) {
  vec2 p = uv * 2.0 - 1.0;
  p *= 1.0 + bend * 0.0016 * p.yx * p.yx;
  vec4 c = getColor(p * 0.5 + 0.5);
  float lines = 0.86 + 0.14*cos(uv.y * 6.2831853 * min(300.0,uResolution.y*0.4));
  float band = pow(0.5+0.5*cos(uv.y*6.2831853-uTime*speed*2.0), 16.0);
  float mask = 1.0 - smoothstep(0.99,1.0,max(abs(p.x),abs(p.y)));
  return vec4(mask * c.rgb * mix(1.0, lines + 0.13*band, amount*0.01), c.a);
}
