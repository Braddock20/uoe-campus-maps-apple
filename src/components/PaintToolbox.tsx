import { PAINT_BRUSHES, type PaintKind, type PaintBrush } from "../paintTools";

export interface PaintToolboxProps {
  open: boolean;
  collapsed: boolean;
  onCollapsed: (v: boolean) => void;
  brushId: PaintKind;
  onBrush: (id: PaintKind) => void;
  onClose: () => void;
  floors: number;
  onFloors: (n: number) => void;
  guide: boolean;
  onGuide: (v: boolean) => void;
  points: number;
  onUndo: () => void;
  onCancel: () => void;
  onSave: () => void;
  canSave: boolean;
  status?: string;
  freehand: boolean;
  onFreehand: (v: boolean) => void;
  size: number;
  onSize: (n: number) => void;
}

export default function PaintToolbox(p: PaintToolboxProps) {
  if (!p.open) return null;

  if (p.collapsed) {
    return (
      <button
        type="button"
        className="paint-fab"
        onClick={() => p.onCollapsed(false)}
        title="Show paint tools"
        aria-label="Show paint tools"
      >
        ✎
      </button>
    );
  }

  const brush = PAINT_BRUSHES.find(b => b.id === p.brushId) as PaintBrush;
  const groups: { key: string; title: string }[] = [
    { key: "path", title: "Paths" },
    { key: "road", title: "Roads" },
    { key: "barrier", title: "Walls" },
    { key: "building", title: "Build" },
  ];

  return (
    <div className="paint-dock" role="dialog" aria-label="Paint tools">
      <div className="paint-dock-top">
        <span className="paint-dock-title">Trace</span>
        <div className="paint-dock-top-actions">
          <button type="button" className="paint-icon-btn" onClick={() => p.onCollapsed(true)} title="Hide tools — full map">
            ▯
          </button>
          <button type="button" className="paint-icon-btn" onClick={p.onClose} title="Exit paint">
            ×
          </button>
        </div>
      </div>

      <div className="paint-mode-row">
        <button
          type="button"
          className={"paint-mode" + (p.freehand ? " on" : "")}
          onClick={() => p.onFreehand(true)}
        >
          Brush
        </button>
        <button
          type="button"
          className={"paint-mode" + (!p.freehand ? " on" : "")}
          onClick={() => p.onFreehand(false)}
        >
          Points
        </button>
        <label className="paint-guide-mini">
          <input type="checkbox" checked={p.guide} onChange={e => p.onGuide(e.target.checked)} />
          Guide
        </label>
      </div>

      <div className="paint-size-row">
        <span>Thickness</span>
        <button type="button" className="paint-size-btn" onClick={() => p.onSize(Math.max(0.8, +(p.size - 1).toFixed(1)))}>−</button>
        <input
          type="range"
          min={0.8}
          max={24}
          step={0.5}
          value={p.size}
          onChange={e => p.onSize(Number(e.target.value))}
        />
        <button type="button" className="paint-size-btn" onClick={() => p.onSize(Math.min(24, +(p.size + 1).toFixed(1)))}>+</button>
        <b>{p.size.toFixed(1)}</b>
      </div>

      <div className="paint-scroll">
        {groups.map(g => (
          <div key={g.key} className="paint-row">
            {PAINT_BRUSHES.filter(b => b.group === g.key).map(b => (
              <button
                key={b.id}
                type="button"
                className={"paint-chip" + (p.brushId === b.id ? " on" : "")}
                onClick={() => p.onBrush(b.id)}
                title={b.label}
              >
                <i style={{ background: b.color, boxShadow: b.color === "#ffffff" ? "inset 0 0 0 1px #ccc" : undefined }} />
                {b.label}
              </button>
            ))}
          </div>
        ))}
      </div>

      {brush.geometry === "polygon" && (
        <label className="paint-floors-row">
          Floors
          <input
            type="number"
            min={1}
            max={20}
            value={p.floors}
            onChange={e => p.onFloors(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
          />
        </label>
      )}

      <p className="paint-tip">
        {brush.geometry === "polygon"
          ? "Tap corners · Save when the shape is closed"
          : p.freehand
            ? "Drag to trace · lift finger to pause · Save when done"
            : "Tap points · Save when done"}
        {p.points > 0 ? ` · ${p.points}` : ""}
      </p>
      {p.status && <p className="paint-status">{p.status}</p>}

      <div className="paint-dock-actions">
        <button type="button" onClick={p.onUndo} disabled={p.points < 1}>Undo</button>
        <button type="button" onClick={p.onCancel}>Clear</button>
        <button type="button" className="primary" onClick={p.onSave} disabled={!p.canSave}>Save</button>
      </div>
    </div>
  );
}
