vec4 transition(vec2 uv) {
  vec2 cells = vec2(max(1.0,round(count*ratio)),count);
  vec2 p = min(uv,vec2(0.99999))*cells;
  vec2 d = abs(fract(p)-0.5);
  float pos = dot((floor(p)+0.5)/cells,vec2(0.31)) + 0.76*max(d.x,d.y);
  float s = 0.0001 + softness*0.01;
  float m = smoothstep(pos-s,pos+s,progress*(1.0+2.0*s)-s);
  return mix(getFromColor(uv),getToColor(uv),m);
}
