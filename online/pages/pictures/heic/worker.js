// Reads one HEIC picture in the background, for browsers that cannot. Nothing is sent anywhere.
// The page ends this worker after each picture, which gives the memory back.
import buildLibheif from "./libheif.js";

// iPhones write colours in Display P3. Read as ordinary colours they would look pale.
function wide(bytes) {
  const name = [..."Display P3"].flatMap((c) => [0, c.charCodeAt(0)]),
    end = Math.min(bytes.length, 300_000) - name.length;
  for (let i = bytes.indexOf(0); i >= 0 && i < end; i = bytes.indexOf(0, i + 1))
    if (name.every((b, k) => bytes[i + k] === b)) return true;
  return false;
}
onmessage = async ({ data: { buffer, most } }) => {
  try {
    const bytes = new Uint8Array(buffer),
      lib = buildLibheif(),
      found = new lib.HeifDecoder().decode(buffer),
      image = found.find((x) => x.is_primary()) || found[0];
    if (!image) throw Error("empty");
    // The size after turning, so the picture arrives upright.
    const width = image.get_width(),
      height = image.get_height();
    if (width * height > most) return postMessage({ error: "pixels" });
    const points = await new Promise((done) =>
      image.display(new ImageData(width, height, { colorSpace: wide(bytes) ? "display-p3" : "srgb" }), done),
    );
    if (!points) throw Error("unreadable");
    const picture = await createImageBitmap(points);
    postMessage({ picture }, [picture]);
  } catch {
    postMessage({ error: "heic" });
  }
};
