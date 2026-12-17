import { useState } from "react";
import { CATEGORIES } from "../categories";

export interface AddPlaceDialogProps {
  lat: number;
  lon: number;
  name: string;
  onClose: () => void;
  onSubmit: (payload: { name: string; category: string; lat: number; lon: number; note: string }) => Promise<{ ok: boolean; error?: string; id?: string }>;
}

export default function AddPlaceDialog(p: AddPlaceDialogProps) {
  const [name, setName] = useState(p.name);
  const [category, setCategory] = useState("Services");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [ok, setOk] = useState(false);

  const submit = async () => {
    if (!name.trim()) { setMsg("Give the place a name."); return; }
    setBusy(true); setMsg("");
    const res = await p.onSubmit({ name: name.trim(), category, lat: p.lat, lon: p.lon, note: note.trim() });
    setBusy(false);
    if (res.ok) { setOk(true); setMsg("Thank you - the location was sent for verification."); }
    else setMsg(res.error || "Could not send the report.");
  };

  return (
    <div className="modal-backdrop" onClick={p.onClose}>
      <div className="modal" onClick={e => e.stopPropagation()} data-testid="add-place-dialog">
        <div className="modal-head">
          <h3>Add a missing place</h3>
          <button className="icon-btn" onClick={p.onClose} aria-label="Close">×</button>
        </div>
        <p className="modal-note">
          The position was taken from the map. Records are stored in the app database and published
          once a human confirms them, so nothing is invented.
        </p>
        <label className="field">
          <span>Name</span>
          <input value={name} onChange={e => setName(e.target.value)} data-testid="add-name" placeholder="e.g. Kisumu Hostel" />
        </label>
        <label className="field">
          <span>Category</span>
          <select value={category} onChange={e => setCategory(e.target.value)} data-testid="add-category">
            {CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Note (optional)</span>
          <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} placeholder="Anything that helps identify it" />
        </label>
        <div className="modal-coords">Latitude {p.lat.toFixed(6)} · Longitude {p.lon.toFixed(6)}</div>
        {msg && <div className={"modal-msg" + (ok ? " ok" : "")}>{msg}</div>}
        <div className="modal-actions">
          <button onClick={p.onClose}>Cancel</button>
          <button className="primary" onClick={submit} disabled={busy || ok} data-testid="add-submit">
            {busy ? "Sending…" : ok ? "Sent" : "Send report"}
          </button>
        </div>
      </div>
    </div>
  );
}
