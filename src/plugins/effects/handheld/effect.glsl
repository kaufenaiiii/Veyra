vec4 effect(vec2 uv) {
  float t = speed*uTime;
  float k = amount*0.01;
  vec2 offset = vec2(sin(1.2*t)+0.4*sin(3.1*t),cos(1.55*t)+0.3*sin(2.4*t));
  float a = k*0.018*sin(1.8*t);
  vec2 p = (uv-0.5)*uResolution;
  p = mat2(cos(a),sin(a),-sin(a),cos(a))*p;
  float aspect = max(uResolution.x,uResolution.y)/min(uResolution.x,uResolution.y);
  return getColor(0.5 + (p/uResolution + 0.014*k*offset)/(1.0+k*(0.05+0.022*aspect)));
}
