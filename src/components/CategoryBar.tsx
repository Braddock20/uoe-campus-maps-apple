import { CATEGORIES } from "../categories";

export interface CategoryBarProps {
  active: string[];
  onToggle: (id: string) => void;
  counts: Record<string, number>;
}

export default function CategoryBar(p: CategoryBarProps) {
  return (
    <div className="category-bar" data-testid="category-bar">
      {CATEGORIES.filter(c => c.id !== "Campus").map(c => {
        const n = p.counts[c.id] ?? 0;
        const on = p.active.includes(c.id);
        return (
          <button
            key={c.id}
            className={"chip" + (on ? " on" : "") + (n === 0 ? " empty" : "")}
            onClick={() => p.onToggle(c.id)}
            data-testid={"chip-" + c.id}
            title={n === 0 ? "No mapped places of this type yet" : n + " mapped places"}
          >
            <span className="chip-dot" style={{ background: c.color }} />
            <span className="chip-label">{c.label}</span>
            {n > 0 && <span className="chip-count">{n}</span>}
          </button>
        );
      })}
    </div>
  );
}
