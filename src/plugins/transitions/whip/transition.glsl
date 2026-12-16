vec4 transition(vec2 uv) {
  float t = smoothstep(0.0,1.0,progress);
  float blur = amount*0.0016*t*(1.0-t)*4.0;
  vec4 sum = vec4(0.0);
  for(int i=-4;i<=4;i++) {
    float x = uv.x+t+blur*float(i)*0.25;
    vec2 p = vec2(clamp(x<1.0?x:x-1.0,0.0,1.0),uv.y);
    sum += x<1.0 ? getFromColor(p) : getToColor(p);
  }
  return sum/9.0;
}
