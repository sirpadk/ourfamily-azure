// Reads a JPEG by its real structure and keeps only what draws the picture. Camera details, a place,
// comments and anything after the end of the picture are left out.
const frames = new Set([0xc0, 0xc1, 0xc2]);
export function cleanJpeg(b: Buffer) {
  const wrong = () => Error("format");
  if (b.length < 20 || b.readUInt16BE(0) !== 0xffd8) throw wrong();
  const kept = [b.subarray(0, 2)];
  let width = 0,
    height = 0,
    at = 2,
    drawn = false;
  while (at + 4 <= b.length) {
    if (b[at] !== 0xff) throw wrong();
    const kind = b[at + 1];
    if (kind === 0xff) {
      at++;
      continue;
    }
    if (kind === 0xd9) break;
    const size = b.readUInt16BE(at + 2);
    if (size < 2 || at + 2 + size > b.length) throw wrong();
    let end = at + 2 + size;
    if (frames.has(kind)) {
      if (width || size < 8) throw wrong();
      height = b.readUInt16BE(at + 5);
      width = b.readUInt16BE(at + 7);
    }
    if (kind === 0xda) {
      // The picture data runs until the next real marker.
      while (end + 1 < b.length && (b[end] !== 0xff || b[end + 1] === 0 || (b[end + 1] >= 0xd0 && b[end + 1] <= 0xd7))) end++;
      if (end + 1 >= b.length) throw wrong();
      drawn = true;
    }
    // E0 is the JFIF header, EE says how the colours are stored. Everything else of this kind goes.
    const extra = (kind >= 0xe1 && kind <= 0xef && kind !== 0xee) || kind === 0xfe;
    if (!extra) kept.push(b.subarray(at, end));
    at = end;
  }
  if (!width || !height || !drawn || b[at] !== 0xff || b[at + 1] !== 0xd9) throw wrong();
  return { bytes: Buffer.concat([...kept, Buffer.from([0xff, 0xd9])]), width, height };
}
