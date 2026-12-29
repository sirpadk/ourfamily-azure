// Frames around the faces in a picture, found on this device. Nothing is sent anywhere and nobody is
// recognized. The picture is read whole and in overlapping parts, so small faces in a group are found.
const loading = 120_000,
  searching = 25_000;
export function findFaces(img, signal) {
  const worker = new Worker("/pictures/faces/worker.js");
  let answer = () => {},
    fail = () => {};
  const stop = () => (worker.terminate(), fail(Error("stopped")));
  signal.addEventListener("abort", stop);
  const next = (ms) =>
    new Promise((ok, no) => {
      const clock = setTimeout(() => no(Error("time")), ms);
      answer = (d) => (clearTimeout(clock), d.failed ? no(Error("failed")) : ok(d));
      fail = (e) => (clearTimeout(clock), no(e));
    });
  worker.onmessage = (e) => answer(e.data);
  worker.onerror = () => fail(Error("failed"));
  const W = img.naturalWidth,
    H = img.naturalHeight,
    canvas = Object.assign(document.createElement("canvas"), { width: 512, height: 512 }),
    pen = canvas.getContext("2d", { willReadFrequently: true });
  const overlap = (a, b) => {
    const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x),
      h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return w <= 0 || h <= 0 ? 0 : (w * h) / Math.min(a.w * a.h, b.w * b.h);
  };
  return (async () => {
    const all = [];
    await next(loading);
    const end = performance.now() + searching,
      longest = Math.max(W, H);
    search: for (const n of longest < 500 ? [1] : longest < 900 ? [1, 2] : [1, 2, 3]) {
      const w = W / (n - 0.25 * (n - 1)),
        h = H / (n - 0.25 * (n - 1)),
        k = 512 / Math.max(w, h),
        edge = 4 / k;
      for (let row = 0; row < n; row++)
        for (let col = 0; col < n; col++) {
          const x = col * w * 0.75,
            y = row * h * 0.75;
          pen.fillStyle = "#000";
          pen.fillRect(0, 0, 512, 512);
          pen.drawImage(img, x, y, w, h, 0, 0, w * k, h * k);
          // A slow device shows what it found so far.
          const left = end - performance.now();
          if (left < 0) break search;
          const points = pen.getImageData(0, 0, 512, 512).data.buffer,
            reply = next(left + 5000);
          worker.postMessage({ id: 1, points }, [points]);
          const { faces } = await reply.catch((e) => {
            if (e.message === "time" && all.length) return {};
            throw e;
          });
          if (!faces) break search;
          for (const f of faces) {
            const a = { sure: f.sure, x: x + f.x / k, y: y + f.y / k, w: f.w / k, h: f.h / k };
            // Cut by the edge of this part. It is whole in the part beside it.
            if ((col && a.x < x + edge) || (row && a.y < y + edge) || (col < n - 1 && a.x + a.w > x + w - edge) || (row < n - 1 && a.y + a.h > y + h - edge)) continue;
            all.push(a);
          }
        }
    }
    const kept = [];
    for (const a of all.sort((a, b) => b.sure - a.sure)) if (!kept.some((b) => overlap(a, b) > 0.4)) kept.push(a);
    return kept
      .map((a) => frameAt(((a.x + a.w / 2) / W) * 100, ((a.y + a.h / 2) / H) * 100, ((a.w * 1.25) / W) * 100, ((a.h * 1.2) / H) * 100))
      .sort((a, b) => a.x - b.x);
  })().finally(() => {
    signal.removeEventListener("abort", stop);
    worker.terminate();
  });
}
// A frame around a middle point, in percentages, always inside the picture.
export function frameAt(cx, cy, w, h) {
  w = Math.min(100, Math.max(1, w));
  h = Math.min(100, Math.max(1, h));
  const at = (c, s) => Math.floor(Math.min(100 - s, Math.max(0, c - s / 2)) * 100) / 100;
  return { x: at(cx, w), y: at(cy, h), w: Math.floor(w * 100) / 100, h: Math.floor(h * 100) / 100 };
}
