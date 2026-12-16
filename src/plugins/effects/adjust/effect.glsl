// Farbe anpassen. Helligkeit über eine Gammakurve (Schwarz und Weiß bleiben), Kontrast um Mittelgrau,
// Sättigung zur Graustufe hin/weg, Temperatur warm (+) / kalt (−), Tönung magenta (+) / grün (−).
vec4 effect(vec2 uv) {
  vec4 c = getColor(uv);
  vec3 rgb = c.rgb;
  float t = temperature / 100.0;
  float g = tint / 100.0;
  rgb *= vec3(1.0 + 0.2 * t + 0.08 * g, 1.0 - 0.16 * g, 1.0 - 0.2 * t + 0.08 * g);
  rgb = pow(max(rgb, 0.0), vec3(exp(-brightness / 100.0 * 0.7)));
  float k = contrast / 100.0;
  rgb = (rgb - 0.5) * (k >= 0.0 ? 1.0 + 1.5 * k : 1.0 + k) + 0.5;
  float l = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
  rgb = mix(vec3(l), rgb, 1.0 + saturation / 100.0);
  return vec4(rgb, c.a);
}
