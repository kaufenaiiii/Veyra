vec4 transition(vec2 uv) {
  float t = smoothstep(0.0,1.0,progress);
  float side = uv.x<0.5 ? -1.0 : 1.0;
  vec2 p = uv-vec2(side*t*0.5,0.0);
  vec2 q = 0.5+(uv-0.5)/(1.0+(1.0-t)*amount*0.006);
  float edge = abs(uv.x-0.5)-t*0.5;
  float w = 0.00001 + t*(1.0-t)*0.07;
  float m = progress<=0.0 ? 0.0 : (progress>=1.0 ? 1.0 : 1.0-smoothstep(-w,w,edge));
  return mix(getFromColor(p),getToColor(q),m);
}
