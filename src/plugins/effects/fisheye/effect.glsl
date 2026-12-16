vec4 effect(vec2 uv) {
  vec2 p = uv-0.5;
  float d = length(p*uResolution) / min(uResolution.x,uResolution.y);
  float k = 1.0 - smoothstep(0.0,radius*0.01,d);
  return getColor(0.5 + p/(1.0 + k*amount*0.014));
}
