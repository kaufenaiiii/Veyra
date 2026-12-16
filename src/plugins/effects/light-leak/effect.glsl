vec4 effect(vec2 uv) {
  vec4 c = getColor(uv);
  float t = uTime * speed;
  float x = uv.x + 0.18*uv.y - 0.14*sin(t);
  float glow = exp(-4.5*abs(x)) + 0.34*exp(-16.0*abs(x-0.18-0.1*cos(t*1.6)));
  vec3 light = tint * glow * (0.77+0.23*cos(t*2.1)) * amount*0.01;
  return vec4(c.rgb + (1.0-c.rgb)*light, c.a);
}
