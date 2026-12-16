// Leuchten in zwei Durchläufen: 0 = helle Stellen herausfiltern + waagrecht weichzeichnen,
// 1 = senkrecht weichzeichnen und auf das Originalbild addieren.
vec4 effect(vec2 uv) {
  float r = max(1.0, radius * uScale);
  vec2 dir = (uPass == 0 ? vec2(1.0, 0.0) : vec2(0.0, 1.0)) / uResolution;
  float th = threshold / 100.0;
  vec3 sum = vec3(0.0);
  float wsum = 0.0;
  for (int i = -16; i <= 16; i++) {
    float x = float(i) / 16.0;
    float w = exp(-x * x * 4.5);
    vec2 p = uv + dir * x * r;
    vec3 c;
    if (uPass == 0) {
      vec4 o = getColor(p);
      float l = dot(o.rgb, vec3(0.2126, 0.7152, 0.0722));
      c = o.rgb * smoothstep(th - 0.1, th + 0.1, l) * o.a;
    } else {
      c = texture(uTex, p).rgb;
    }
    sum += c * w;
    wsum += w;
  }
  vec3 glow = sum / wsum;
  if (uPass == 0) return vec4(glow, 1.0);
  vec4 o = getOriginal(uv);
  return vec4(o.rgb + glow * color * amount / 100.0, o.a);
}
