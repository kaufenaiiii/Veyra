vec4 transition(vec2 uv) {
  vec2 p = uv*vec2(ratio,1.0)*count;
  float pos = 0.42*rand(vec3(floor(p),3.0)) + 0.81*length(fract(p)-0.5);
  float s = 0.0001 + softness*0.01;
  float m = smoothstep(pos-s,pos+s,progress*(1.0+2.0*s)-s);
  return mix(getFromColor(uv),getToColor(uv),m);
}
