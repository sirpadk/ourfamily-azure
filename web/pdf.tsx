import { ui } from "./language";
import { useEffect, useRef, useState } from "react";
import type {
  PDFDocumentProxy,
  PDFDocumentLoadingTask,
  RenderTask,
} from "pdfjs-dist";
import { ChevronLeft, ChevronRight, Minus, Plus } from "lucide-react";

export function PdfReader({ src }: { src: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [doc, open] = useState<PDFDocumentProxy>(),
    [failed, fail] = useState(false),
    [page, go] = useState(1),
    [zoom, setZoom] = useState(1),
    [ready, show] = useState(false);
  useEffect(() => {
    let disposed = false,
      task: PDFDocumentLoadingTask | undefined;
    (async () => {
      const [pdf, worker, renderer] = await Promise.all([
        import("pdfjs-dist"),
        import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
        import("pdfjs-dist/build/pdf.renderer.min.mjs?url"),
      ]);
      if (disposed) return;
      pdf.GlobalWorkerOptions.workerSrc = worker.default;
      pdf.GlobalWorkerOptions.rendererSrc = renderer.default;
      task = pdf.getDocument({
        url: src,
        disableFontFace: true,
        useSystemFonts: true,
        useWasm: false,
        maxImageSize: 80000000,
      });
      const pdfDoc = await task.promise;
      if (!disposed) open(pdfDoc);
    })().catch(() => {
      if (!disposed) fail(true);
    });
    return () => {
      disposed = true;
      void task?.destroy();
    };
  }, [src]);
  useEffect(() => {
    if (!doc) return;
    let disposed = false,
      task: RenderTask | undefined;
    show(false);
    (async () => {
      const p = await doc.getPage(page);
      if (disposed || !canvas.current) return;
      const target = canvas.current,
        initial = p.getViewport({ scale: 1 });
      const scale = Math.min(
        (1650 * zoom) / initial.width,
        Math.sqrt(11500000 / (initial.width * initial.height)),
      );
      const viewport = p.getViewport({ scale });
      target.width = viewport.width;
      target.height = viewport.height;
      task = p.render({ canvas: target, viewport });
      await task.promise;
      if (!disposed) {
        target.parentElement?.scrollTo(0, 0);
        show(true);
      }
    })().catch(() => {
      if (!disposed) fail(true);
    });
    return () => {
      disposed = true;
      task?.cancel();
    };
  }, [doc, page, zoom]);
  if (failed)
    return (
      <p role="status">
        {ui(
          "This PDF couldn’t be displayed. Download the original to open it in a PDF reader.",
        )}
      </p>
    );
  return (
    <>
      <div className="actions pdfTools">
        <button
          aria-label={ui("Previous page")}
          disabled={page === 1}
          onClick={() => go(page - 1)}
        >
          <ChevronLeft />
        </button>
        <span aria-live="polite">
          {doc ? (
            <bdi dir="ltr">
              {page} / {doc.numPages}
            </bdi>
          ) : (
            ui("Opening PDF…")
          )}
        </span>
        <button
          aria-label={ui("Next page")}
          disabled={!doc || page === doc.numPages}
          onClick={() => go(page + 1)}
        >
          <ChevronRight />
        </button>
        <button
          aria-label={ui("Zoom out")}
          disabled={zoom === 1}
          onClick={() => setZoom(zoom - 0.5)}
        >
          <Minus />
        </button>
        <button
          aria-label={ui("Zoom in")}
          disabled={zoom === 4}
          onClick={() => setZoom(zoom + 0.5)}
        >
          <Plus />
        </button>
      </div>
      <div className="imageBox" aria-busy={!ready}>
        {!ready && <div className="pulse pdfPlaceholder" />}
        <canvas
          ref={canvas}
          aria-label={ui("PDF page") + " " + page}
          style={{ display: ready ? "block" : "none", width: zoom * 100 + "%" }}
        />
      </div>
    </>
  );
}
