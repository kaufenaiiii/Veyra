vec4 transition(vec2 uv) {
  vec2 p = (uv-0.5)*vec2(ratio,1.0);
  float r = 2.0*length(p)/length(vec2(ratio,1.0));
  float d = r - (progress*1.4-0.2);
  float wave = 1.0-smoothstep(0.0,0.19,abs(d));
  vec2 q = uv - (uv-0.5)*sin(45.0*d)*wave*amount*0.0015;
  return mix(getFromColor(q),getToColor(q),1.0-smoothstep(-0.09,0.09,d));
}
