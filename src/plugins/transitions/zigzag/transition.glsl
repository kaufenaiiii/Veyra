vec4 transition(vec2 uv) {
  float tooth = abs(2.0*fract(uv.y*count)-1.0);
  float pos = (uv.x+0.15*tooth)/1.15;
  float s = 0.0001 + softness*0.01;
  float m = smoothstep(pos-s,pos+s,progress*(1.0+2.0*s)-s);
  return mix(getFromColor(uv),getToColor(uv),m);
}
