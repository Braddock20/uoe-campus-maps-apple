export type EditMode = "navigate" | "draw-path" | "edit-path" | "delete-path" | "draw-sports" | "edit-building" | "paint";

export interface EditToolbarProps {
  mode: EditMode;
  onMode: (m: EditMode) => void;
  drawingPoints: number;
  onFinishPath: () => void;
  onCancelDraw: () => void;
  onUndoVertex: () => void;
  onExport: () => void;
  onClearUserPaths: () => void;
  userPathCount: number;
  status?: string;
}

export default function EditToolbar(p: EditToolbarProps) {
  return (
    <div className="edit-toolbar" role="toolbar" aria-label="Map editing tools">
      {p.status && <div className="edit-status">{p.status}</div>}

      <div className="edit-tools">
        <button
          type="button"
          className={"edit-btn" + (p.mode === "navigate" ? " active" : "")}
          title="Navigate (pan & zoom)"
          aria-pressed={p.mode === "navigate"}
          onClick={() => p.onMode("navigate")}
        >
          <span className="edit-icon" aria-hidden>✋</span>
          <span className="edit-label">Pan</span>
        </button>

        <button
          type="button"
          className={"edit-btn" + (p.mode === "draw-path" ? " active" : "")}
          title="Draw footpath — click map to add points"
          aria-pressed={p.mode === "draw-path"}
          onClick={() => p.onMode("draw-path")}
        >
          <span className="edit-icon" aria-hidden>✏️</span>
          <span className="edit-label">Draw path</span>
        </button>

        <button
          type="button"
          className={"edit-btn" + (p.mode === "delete-path" ? " active" : "")}
          title="Delete a path — click a path on the map"
          aria-pressed={p.mode === "delete-path"}
          onClick={() => p.onMode("delete-path")}
        >
          <span className="edit-icon" aria-hidden>🗑️</span>
          <span className="edit-label">Delete</span>
        </button>
      </div>

      {p.mode === "draw-path" && (
        <div className="edit-draw-actions">
          <span className="edit-hint">
            {p.drawingPoints === 0
              ? "Click map to start path"
              : `${p.drawingPoints} point${p.drawingPoints === 1 ? "" : "s"} — double-click or Finish`}
          </span>
          <div className="edit-draw-btns">
            <button type="button" className="edit-btn small" disabled={p.drawingPoints < 1} onClick={p.onUndoVertex}>
              Undo point
            </button>
            <button type="button" className="edit-btn small" onClick={p.onCancelDraw}>
              Cancel
            </button>
            <button
              type="button"
              className="edit-btn small primary"
              disabled={p.drawingPoints < 2}
              onClick={p.onFinishPath}
            >
              Finish path
            </button>
          </div>
        </div>
      )}

      {p.mode === "delete-path" && (
        <div className="edit-hint">Click a path to remove it. User paths delete permanently; base paths hide locally.</div>
      )}

      <div className="edit-persist">
        <button type="button" className="edit-btn small" onClick={p.onExport} title="Download all paths as GeoJSON">
          Export paths
        </button>
        {p.userPathCount > 0 && (
          <button
            type="button"
            className="edit-btn small danger"
            onClick={p.onClearUserPaths}
            title="Remove all user-drawn paths from this device"
          >
            Clear mine ({p.userPathCount})
          </button>
        )}
      </div>
    </div>
  );
}
