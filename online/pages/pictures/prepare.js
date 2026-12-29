// Makes a picture small, upright and free of camera details, here in the browser.
const failed = (key) => Object.assign(Error(key), { key });
// Most browsers cannot read the HEIC pictures of an iPhone. The reader is loaded only when one needs it.
async function convert(file) {
  const buffer = await file.arrayBuffer();
  let worker, clock;
  try {
    return await new Promise((done, fail) => {
      worker = new Worker("/pictures/heic/worker.js", { type: "module" });
      clock = setTimeout(() => fail(failed("heic")), 120_000);
      worker.onerror = () => fail(failed("heic"));
      worker.onmessage = ({ data }) => (data.picture ? done(data.picture) : fail(failed(data.error)));
      worker.postMessage({ buffer, most: 100_000_000 }, [buffer]);
    });
  } catch (e) {
    throw e.key ? e : failed("heic");
  } finally {
    clearTimeout(clock);
    worker?.terminate();
  }
}
async function read(file, converting) {
  try {
    // Turned upright by the direction that the camera wrote.
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    const head = String.fromCharCode(...new Uint8Array(await file.slice(4, 32).arrayBuffer().catch(() => new ArrayBuffer(0))));
    if (!/^ftyp(hei|hev|mif1|msf1)/.test(head)) throw failed(/\.hei[cf]$/i.test(file.name) ? "heic" : "format");
    converting();
    return convert(file);
  }
}
export function draw(source, width, height, part = [0, 0, source.width, source.height]) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext("2d");
  if (!pen) throw failed("other");
  // A see-through part of a PNG becomes white, as on paper, and not black.
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, width, height);
  pen.imageSmoothingQuality = "high";
  pen.drawImage(source, ...part, 0, 0, width, height);
  return canvas;
}
export async function jpeg(canvas, most) {
  // Drawing on a canvas keeps only the colours. A new file holds no place and no camera name.
  for (const quality of [0.9, 0.8, 0.65]) {
    const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", quality));
    if (!blob) throw failed("other");
    if (blob.size <= most) return blob;
  }
  throw failed("large");
}
export async function prepare(file, limits, converting = () => {}) {
  const picture = await read(file, converting);
  try {
    const sized = (side) => {
      const k = Math.min(1, side / Math.max(picture.width, picture.height));
      return draw(picture, Math.max(1, Math.round(picture.width * k)), Math.max(1, Math.round(picture.height * k)));
    };
    return { file: await jpeg(sized(limits.side), limits.fileBytes), thumb: await jpeg(sized(limits.thumbSide), 250_000) };
  } finally {
    picture.close();
  }
}
// fetch() cannot report how much was sent, so this is the older kind of request.
export function send(path, fields, progress = () => {}) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return new Promise((done, fail) => {
    const x = new XMLHttpRequest();
    x.open("POST", "/api/" + path);
    x.setRequestHeader("X-Family", "1");
    x.responseType = "json";
    x.timeout = 180_000;
    x.upload.onprogress = (e) => e.lengthComputable && progress(e.loaded / e.total);
    x.onload = () =>
      x.status === 200 && x.response
        ? done(x.response)
        : fail(Object.assign(failed(x.response?.error || "other"), { status: x.status }));
    x.onerror = x.ontimeout = x.onabort = () => fail(failed("other"));
    x.send(form);
  });
}
