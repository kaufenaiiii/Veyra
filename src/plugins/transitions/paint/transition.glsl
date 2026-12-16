vec4 transition(vec2 uv) {
  float x = uv.x * count;
  float edge = sin(x*4.3)+0.55*sin(x*11.1)+0.24*sin(x*29.0)+0.12*sin(x*78.0);
  float pos = (uv.y + 0.1 + 0.05*edge)/1.2;
  float s = 0.0001 + softness*0.01;
  float m = smoothstep(pos-s,pos+s,progress*(1.0+2.0*s)-s);
  return mix(getFromColor(uv),getToColor(uv),m);
}
