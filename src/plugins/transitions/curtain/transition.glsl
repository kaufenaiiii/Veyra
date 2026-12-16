vec4 transition(vec2 uv) {
  float pos = abs(uv.x*2.0-1.0);
  float s = 0.0001 + softness*0.01;
  float m = smoothstep(pos-s,pos+s,progress*(1.0+2.0*s)-s);
  return mix(getFromColor(uv),getToColor(uv),m);
}
