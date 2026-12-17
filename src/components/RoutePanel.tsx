import type { Route } from "../types";
import { formatDistance, formatDuration } from "../geo";

export interface RoutePanelProps {
  route: Route | null;
  destination: string;
  onClose: () => void;
  onStepClick: (lon: number, lat: number) => void;
}

export default function RoutePanel(p: RoutePanelProps) {
  if (!p.route) return null;
  const r = p.route;
  return (
    <div className="route-panel" data-testid="route-panel">
      <div className="route-head">
        <div>
          <div className="section-label">WALKING ROUTE</div>
          <div className="route-summary" data-testid="route-summary">
            {formatDistance(r.distance_m)} · about {formatDuration(r.duration_s)}
          </div>
          <div className="route-dest">to {p.destination}</div>
        </div>
        <button className="icon-btn" onClick={p.onClose} aria-label="Close route">×</button>
      </div>
      <ol className="route-steps">
        {r.steps.map((s, i) => (
          <li key={i}>
            <button onClick={() => p.onStepClick(s.lon, s.lat)}>
              <span className="step-index">{i + 1}</span>
              <span className="step-text">
                <b>{s.instruction || (s.street ? "Continue on " + s.street : "Continue")}</b>
                {s.street && s.instruction.includes(s.street) === false && <small>on {s.street}</small>}
                <small className="step-meta">{formatDistance(s.distance_m)}</small>
              </span>
            </button>
          </li>
        ))}
      </ol>
      <div className="route-src">Routing: {r.source}</div>
    </div>
  );
}
