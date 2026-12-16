vec4 transition(vec2 uv) {
  float k = 4.0*progress*(1.0-progress)*amount*0.01;
  float t = smoothstep(0.28,0.72,progress);
  vec2 p = (uv-0.5)/(1.0+0.38*k);
  vec2 a = 0.5+p*(1.0-0.09*k);
  vec2 b = 0.5+p*(1.0+0.09*k);
  vec4 c = mix(getFromColor(p+0.5),getToColor(p+0.5),t);
  c.r = mix(getFromColor(a).r,getToColor(a).r,t);
  c.b = mix(getFromColor(b).b,getToColor(b).b,t);
  return c;
}
