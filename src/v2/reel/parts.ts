import { PlaneGeometry } from "three";

/** A piece of a cylinder round the origin, straight ahead (-Z), seen from inside. Its picture reads the right way round. */
export function arc(radius: number, width: number, height: number, parts = 48) {
  const g = new PlaneGeometry(width, height, parts, 1);
  const at = g.attributes.position;
  for (let i = 0; i < at.count; i++) {
    const a = at.getX(i) / radius;
    at.setXYZ(i, radius * Math.sin(a), at.getY(i), -radius * Math.cos(a));
  }
  return g;
}

// Films reach the screen in the colours they were graded in: read as sRGB, written as sRGB, nothing in between.
// three.js leaves decoding a video to the shader, and lets the graphics card do it for a picture.
export const LOOK_AT_FILM = /* glsl */ `
  uniform sampler2D uPoster, uFilm;
  uniform float uMix;
  vec3 filmAt(vec2 uv) {
    if (uMix <= 0.0) return texture2D(uPoster, uv).rgb;
    vec3 c = sRGBTransferEOTF(vec4(texture2D(uFilm, uv).rgb, 1.0)).rgb;
    return uMix < 1.0 ? mix(texture2D(uPoster, uv).rgb, c, uMix) : c;
  }`;
