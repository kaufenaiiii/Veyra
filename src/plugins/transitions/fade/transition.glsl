// Überblenden: beide Bilder werden gleichmäßig gemischt.
vec4 transition(vec2 uv) {
  return mix(getFromColor(uv), getToColor(uv), progress);
}
