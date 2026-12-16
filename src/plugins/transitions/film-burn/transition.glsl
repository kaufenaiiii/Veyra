vec4 transition(vec2 uv) {
  float d = uv.x+0.17*uv.y + 0.045*sin(uv.y*7.0) - (progress*2.3-0.55);
  vec4 c = mix(getFromColor(uv),getToColor(uv),1.0-smoothstep(-0.15,0.15,d));
  float k = 1.0-smoothstep(0.0,0.5,abs(d));
  c.rgb += (1.0-c.rgb)*mix(tint,vec3(1.0),pow(k,9.0))*k*amount*0.01;
  return c;
}
