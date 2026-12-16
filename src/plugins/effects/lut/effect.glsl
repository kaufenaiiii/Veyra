// LUT: jede Farbe in der 3D-Tabelle nachschlagen. Die Koordinaten treffen die Mitte der äußeren Einträge,
// damit 0 und 1 genau den ersten und letzten Wert der Tabelle liefern.
vec4 effect(vec2 uv) {
  vec4 c = getColor(uv);
  vec3 p = clamp(c.rgb, 0.0, 1.0) * (lutSize - 1.0) / lutSize + 0.5 / lutSize;
  vec3 graded = texture(lut, p).rgb;
  return vec4(mix(c.rgb, graded, amount / 100.0), c.a);
}
