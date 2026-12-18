import type { EditMode } from "./EditToolbar";

export interface MenuDrawerProps {
  open: boolean;
  onClose: () => void;
  query: string;
  onQuery: (q: string) => void;
  onSearch: () => void;
  busy: boolean;
  basemapId: string;
  onBasemap: (id: string) => void;
  basemaps: { id: string; label: string }[];
  editMode: EditMode;
  onEditMode: (m: EditMode) => void;
  onLocate: () => void;
  onToggleFullscreen: () => void;
  fullscreen: boolean;
  onExport: () => void;
  status?: string;
  editStatus?: string;
  gpsActive: boolean;
  apiOnline: boolean | null;
}

export default function MenuDrawer(p: MenuDrawerProps) {
  if (!p.open) return null;
  return (
    <>
      <div className="menu-backdrop" onClick={p.onClose} aria-hidden />
      <aside className="menu-drawer" role="dialog" aria-label="Map menu">
        <div className="menu-head">
          <strong>UoE Maps</strong>
          <button type="button" className="menu-close" onClick={p.onClose} aria-label="Close menu">×</button>
        </div>

        <form className="menu-search" onSubmit={e => { e.preventDefault(); p.onSearch(); }}>
          <input
            value={p.query}
            onChange={e => p.onQuery(e.target.value)}
            placeholder="Search campus…"
            aria-label="Search"
          />
          <button type="submit" disabled={p.busy}>{p.busy ? "…" : "Go"}</button>
        </form>

        <div className="menu-section">
          <div className="menu-label">Map type</div>
          <div className="menu-chips">
            {p.basemaps.map(b => (
              <button
                key={b.id}
                type="button"
                className={"menu-chip" + (p.basemapId === b.id ? " on" : "")}
                onClick={() => p.onBasemap(b.id)}
              >
                {b.label}
              </button>
            ))}
          </div>
        </div>

        <div className="menu-section">
          <div className="menu-label">Edit paths</div>
          <div className="menu-chips">
            {(
              [
                ["navigate", "Pan"],
                ["draw-path", "Draw path"],
                ["edit-path", "Move path"],
                ["delete-path", "Delete path"],
                ["draw-sports", "Sports area"],
                ["edit-building", "Name building"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={"menu-chip" + (p.editMode === id ? " on" : "")}
                onClick={() => p.onEditMode(id)}
              >
                {label}
              </button>
            ))}
          </div>
          {p.editStatus && <p className="menu-note">{p.editStatus}</p>}
        </div>

        <div className="menu-section menu-actions">
          <button type="button" className="menu-row" onClick={p.onLocate}>
            {p.gpsActive ? "GPS on" : "My location"}
          </button>
          <button type="button" className="menu-row" onClick={p.onToggleFullscreen}>
            {p.fullscreen ? "Exit full screen" : "Full screen"}
          </button>
          <button type="button" className="menu-row" onClick={p.onExport}>
            Export paths
          </button>
        </div>

        <div className="menu-foot">
          <span className={"api-dot" + (p.apiOnline ? " on" : "")} />
          {p.apiOnline ? "Backend connected" : "Offline / static data"}
          {p.status && <div className="menu-note">{p.status}</div>}
        </div>
      </aside>
    </>
  );
}
