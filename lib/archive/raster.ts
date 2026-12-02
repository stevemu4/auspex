/** Reject unsupported decoder families before invoking native image parsers.
 * The declared MIME type is untrusted. Sharp still validates the whole raster. */
export function assertSupportedRaster(bytes: Uint8Array) {
  const starts = (signature: number[]) => signature.every((v, i) => bytes[i] === v);
  const png = starts([137, 80, 78, 71, 13, 10, 26, 10]);
  const jpeg = starts([255, 216, 255]);
  const webp = starts([82, 73, 70, 70]) && [87, 69, 66, 80].every((v, i) => bytes[i + 8] === v);
  if (!png && !jpeg && !webp) throw Error("INVALID_IMAGE");
}
