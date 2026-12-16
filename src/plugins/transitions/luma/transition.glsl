vec4 transition(vec2 uv) {
  float pos = 1.0-dot(getFromColor(uv).rgb, vec3(0.2126,0.7152,0.0722));
  float s = 0.0001 + softness*0.01;
  float m = smoothstep(pos-s,pos+s,progress*(1.0+2.0*s)-s);
  return mix(getFromColor(uv),getToColor(uv),m);
}
