import { ui } from "./language";
import { useState, type CSSProperties } from "react";
import { ImageOff } from "lucide-react";
export function Scan({
  src,
  alt = "",
  style,
  full = false,
}: {
  src: string;
  alt?: string;
  style?: CSSProperties;
  full?: boolean;
}) {
  const [loaded, show] = useState(""),
    [failed, fail] = useState("");
  if (failed === src)
    return (
      <span className="failedScan">
        <ImageOff /> {ui("Preview unavailable")}
      </span>
    );
  return (
    <img
      className={loaded === src ? "loadedScan" : "loadingScan pulse"}
      style={style}
      loading={full ? "eager" : "lazy"}
      decoding="async"
      alt={alt}
      src={src}
      onLoad={() => show(src)}
      onError={() => fail(src)}
    />
  );
}
export function Loading({
  view,
  header = false,
}: {
  view: string;
  header?: boolean;
}) {
  return (
    <div
      className="loadingPage"
      role="status"
      aria-label={ui("Loading archive")}
      aria-busy="true"
    >
      {header && (
        <div className="loadHead">
          <i className="pulse" />
          <i className="pulse" />
          <i className="pulse" />
        </div>
      )}
      <div className={"skeleton skeleton" + view} aria-hidden="true">
        {view === "Globe" ? (
          <>
            <div className="loadSphere">
              <i className="pulse" />
            </div>
            <aside>
              {[1, 2, 3, 4, 5].map((i) => (
                <i key={i} className="pulse" />
              ))}
            </aside>
          </>
        ) : view === "Tree" ? (
          [4, 2, 2, 2].map((n, j) => (
            <div key={j}>
              {Array.from({ length: n }, (_, i) => (
                <i key={i} className="pulse" />
              ))}
            </div>
          ))
        ) : view === "Sources" ? (
          <>
            <i className="pulse" />
            <aside className="shelfBar">
              <i className="pulse" />
              <i className="pulse" />
              <i className="pulse" />
              <i className="pulse" />
            </aside>
            <i className="pulse loadTabs" />
            <div>
              {Array.from({ length: 8 }, (_, i) => (
                <span key={i}>
                  <i className="pulse" />
                  <b className="pulse" />
                  <b className="pulse" />
                </span>
              ))}
            </div>
          </>
        ) : (
          <>
            <i className="pulse" />
            <i className="pulse loadTabs" />
            <div>
              {[1, 2, 3, 4].map((i) => (
                <section key={i}>
                  <i className="pulse" />
                  <aside>
                    <b className="pulse" />
                    <b className="pulse" />
                    <b className="pulse" />
                  </aside>
                </section>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
