/**
 * Terrarium elevation encoding (AWS Open Data Terrain Tiles):
 * height in metres = (R × 256 + G + B / 256) − 32768.
 */
export function decodeTerrarium(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

/** Decode RGBA pixel data (e.g. from a canvas ImageData) into heights, row-major. */
export function decodeTerrariumPixels(rgba: ArrayLike<number>, width: number, height: number): Float32Array {
  if (rgba.length < width * height * 4) throw new Error("pixel buffer is smaller than width × height × 4");
  const out = new Float32Array(width * height);
  for (let i = 0; i < out.length; i++) {
    const p = i * 4;
    out[i] = decodeTerrarium(rgba[p] ?? 0, rgba[p + 1] ?? 0, rgba[p + 2] ?? 0);
  }
  return out;
}
