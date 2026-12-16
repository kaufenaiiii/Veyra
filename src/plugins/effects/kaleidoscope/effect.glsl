vec4 effect(vec2 uv) {
  vec2 p = (uv-0.5)*uResolution;
  float arc = 6.2831853/segments;
  float angle = atan(p.y,p.x+0.00001) + radians(turn) + uTime*speed;
  float a = abs(mod(angle+0.5*arc,arc)-0.5*arc);
  vec2 q = 0.5 + length(p)*vec2(cos(a),sin(a))/uResolution;
  return getColor(1.0-abs(mod(q,2.0)-1.0));
}
