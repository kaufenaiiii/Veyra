vec4 transition(vec2 uv) {
  vec2 p = abs(uv-0.5);
  float pos = 2.0*(p.x*ratio+p.y)/(ratio+1.0);
  float s = 0.0001 + softness*0.01;
  float m = smoothstep(pos-s,pos+s,progress*(1.0+2.0*s)-s);
  return mix(getFromColor(uv),getToColor(uv),m);
}
