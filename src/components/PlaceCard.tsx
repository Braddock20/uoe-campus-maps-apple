import type { Poi, SearchHit } from "../types";
import { categoryMeta } from "../categories";
import { formatDistance } from "../geo";

export interface PlaceCardProps {
  poi: Poi | null;
  hit: SearchHit | null;
  distanceM: number | null;
  onDirections: () => void;
  onClose: () => void;
  onReport: (lat: number, lon: number, name: string) => void;
  onSave?: () => void;
  saved?: boolean;
}

export default function PlaceCard(p: PlaceCardProps) {
  const hit = p.hit;
  const poi = p.poi;
  if (!hit && !poi) return null;
  const name = poi?.name || hit?.name || "";
  const category = poi?.category || hit?.category || "";
  const meta = categoryMeta(category);
  const lat = poi?.lat ?? hit?.lat ?? null;
  const lon = poi?.lon ?? hit?.lon ?? null;
  const address = poi?.address || hit?.address || "";
  const source = poi?.source || hit?.source || "";

  return (
    <div className="place-card" data-testid="place-card">
      <div className="place-head">
        <span className="place-badge" style={{ background: meta.color }}>{meta.label.charAt(0)}</span>
        <div className="place-title">
          <h3 data-testid="place-name">{name}</h3>
          <div className="place-sub">
            <span className="place-cat" style={{ color: meta.color }}>{meta.label}</span>
            {poi?.subcategory && <span className="place-cat">{poi.subcategory.replace(/_/g, " ")}</span>}
            {p.distanceM !== null && <span className="place-cat">· {formatDistance(p.distanceM)} away</span>}
          </div>
        </div>
        <button className="icon-btn" onClick={p.onClose} aria-label="Close">×</button>
      </div>

      {hit?.pending && (
        <div className="pending-note">
          This is an official University of Eldoret unit, but its building has not been surveyed yet,
          so no position is shown. The survey worksheet lists every unit waiting for a position.
        </div>
      )}

      {address && <div className="place-line" data-testid="place-address">{address}</div>}
      {poi?.phone && <div className="place-line">{poi.phone}</div>}
      {poi?.website && (
        <div className="place-line">
          <a href={poi.website} target="_blank" rel="noreferrer">{poi.website}</a>
        </div>
      )}
      {poi?.opening_hours && <div className="place-line hours">{poi.opening_hours}</div>}
      <div className="place-src">Source: {source || "OpenStreetMap"}</div>

      <div className="place-actions">
        {lat !== null && lon !== null && (
          <button className="primary" onClick={p.onDirections} data-testid="place-directions">Directions</button>
        )}
        <button onClick={() => { const c = lat ?? 35.306707, l = lon ?? 0.574191; p.onReport(c, l, name); }}>
          Report a correction
        </button>
      </div>
    </div>
  );
}
