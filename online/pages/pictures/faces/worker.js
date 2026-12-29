// Finds where faces are, in the background, so the page never stops. It gets 512 x 512 points at a
// time and answers with frames. Only the model that finds faces is here. It cannot tell whose they are.
const None = class {};
const ready = (async () => {
  importScripts("face-api.js");
  const F = self.faceapi,
    tf = F.tf;
  F.env.setEnv({
    Canvas: self.OffscreenCanvas || None,
    CanvasRenderingContext2D: self.OffscreenCanvasRenderingContext2D || None,
    Image: None,
    Video: None,
    ImageData: self.ImageData,
    createCanvasElement: () => new OffscreenCanvas(1, 1),
    createImageElement: () => new None(),
    createVideoElement: () => new None(),
    fetch: (...a) => fetch(...a),
    readFile: () => Promise.reject(Error("missing")),
  });
  if (!(await tf.setBackend("webgl").catch(() => false))) await tf.setBackend("cpu");
  await tf.ready();
  await F.nets.ssdMobilenetv1.loadFromUri("/pictures/faces");
  return F;
})();
ready.then(
  () => postMessage({ ready: true }),
  () => postMessage({ failed: true }),
);
onmessage = async ({ data: { id, points } }) => {
  try {
    const F = await ready,
      t = F.tf.browser.fromPixels({ data: new Uint8Array(points), width: 512, height: 512 });
    try {
      const found = await F.detectAllFaces(t, new F.SsdMobilenetv1Options({ minConfidence: 0.6, maxResults: 100 }));
      postMessage({ id, faces: found.map((d) => ({ sure: d.score, x: d.box.x, y: d.box.y, w: d.box.width, h: d.box.height })) });
    } finally {
      t.dispose();
    }
  } catch {
    postMessage({ id });
  }
};
