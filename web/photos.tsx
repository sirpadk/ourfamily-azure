// Local addition: add a photo to a person or a wedding, straight into the archive folder.
import { useState } from "react";
import { ImagePlus } from "lucide-react";
import { ui } from "./language";

async function send(path: string, body: BodyInit, type?: string) {
  const r = await fetch("/api/" + path, {
    method: "POST",
    headers: { "X-Family": "1", ...(type && { "Content-Type": type }) },
    body,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(data.error || "Please try again.");
  location.reload();
}

export function AddPhoto({
  people,
  event,
  onOpen,
}: {
  people: string[];
  event?: string;
  onOpen?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const show = (value: boolean) => {
    setOpen(value);
    onOpen?.(value);
  };
  if (!open)
    return (
      <button type="button" className="soft addPhoto" onClick={() => show(true)}>
        <ImagePlus />
        {ui("Add a photo")}
      </button>
    );
  return (
    <form
      className="addPhotoForm"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        const form = new FormData(e.currentTarget);
        form.set("people", people.join(","));
        if (event) form.set("event", event);
        try {
          await send("media", form);
        } catch (e: any) {
          setError(e.message);
          setBusy(false);
        }
      }}
    >
      <label>
        {ui("Photo or scan")}
        <input
          type="file"
          name="file"
          accept="image/jpeg,image/png,image/webp"
          required
        />
      </label>
      <label>
        {ui("Description")}
        <input name="caption" dir="auto" maxLength={450} required />
      </label>
      <label>
        {ui("Type")}
        <select name="kind" defaultValue="photo">
          {people.length === 1 && !event && (
            <option value="portrait">{ui("Portrait shown in the tree")}</option>
          )}
          <option value="photo">{ui("Photo")}</option>
          <option value="document">{ui("Document")}</option>
        </select>
      </label>
      {error && <small role="alert">{ui(error)}</small>}
      <div className="actions">
        <button className="solid" disabled={busy}>
          {ui("Save")}
        </button>
        <button type="button" disabled={busy} onClick={() => show(false)}>
          {ui("Cancel")}
        </button>
      </div>
    </form>
  );
}

export function UsePortrait({ id }: { id: string }) {
  const [error, setError] = useState("");
  return (
    <button
      type="button"
      className="soft"
      onClick={() =>
        send("portrait", JSON.stringify({ id }), "application/json").catch(
          (e) => setError(e.message),
        )
      }
    >
      <ImagePlus />
      {ui(error || "Show in the tree")}
    </button>
  );
}
