import { PAINT_BRUSHES, type PaintKind, type PaintBrush } from "../paintTools";

export interface PaintToolboxProps {
  open: boolean;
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
}

export default function PaintToolbox(p: PaintToolboxProps) {
  if (!p.open) return null;
  const brush = PAINT_BRUSHES.find(b => b.id === p.brushId) as PaintBrush;
  const groups: { key: string; title: string }[] = [
    { key: "path", title: "Paths" },
    { key: "road", title: "Roads" },
    { key: "barrier", title: "Walls & fences" },
    { key: "building", title: "Buildings" },
  ];

  return (
    <div className="paint-toolbox" role="dialog" aria-label="Paint toolbox">
      <div className="paint-head">
        <strong>Paint map</strong>
        <button type="button" className="paint-x" onClick={p.onClose} aria-label="Close">×</button>
      </div>

      <label className="paint-guide">
        <input type="checkbox" checked={p.guide} onChange={e => p.onGuide(e.target.checked)} />
        Thin guide lines on satellite
      </label>

      <div className="paint-groups">
        {groups.map(g => (
          <div key={g.key} className="paint-group">
            <div className="paint-group-title">{g.title}</div>
            <div className="paint-brushes">
              {PAINT_BRUSHES.filter(b => b.group === g.key).map(b => (
                <button
                  key={b.id}
                  type="button"
                  className={"paint-brush" + (p.brushId === b.id ? " active" : "")}
                  onClick={() => p.onBrush(b.id)}
                  title={b.label}
                >
                  <span className="paint-swatch" style={{ background: b.color, borderColor: b.color === "#ffffff" ? "#ccc" : b.color }} />
                  <span>{b.label}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {brush.geometry === "polygon" && (
        <label className="paint-floors">
          Floors (height)
          <input
            type="number"
            min={1}
            max={20}
            value={p.floors}
            onChange={e => p.onFloors(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
          />
        </label>
      )}

      <div className="paint-hint">
        {brush.geometry === "line"
          ? `Tap to paint ${brush.label.toLowerCase()} · ${p.points} point(s)`
          : `Tap corners of the building · ${p.points} corner(s) · ${p.floors} floor(s)`}
      </div>

      {p.status && <div className="paint-status">{p.status}</div>}

      <div className="paint-actions">
        <button type="button" onClick={p.onUndo} disabled={p.points < 1}>Undo</button>
        <button type="button" onClick={p.onCancel}>Cancel</button>
        <button type="button" className="primary" onClick={p.onSave} disabled={!p.canSave}>Save</button>
      </div>
    </div>
  );
}
