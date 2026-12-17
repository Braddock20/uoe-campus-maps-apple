import { CATEGORIES } from "../categories";

export interface TopBarProps {
  query: string;
  onQuery: (q: string) => void;
  onSearch: () => void;
  busy: boolean;
  basemapId: string;
  basemaps: { id: string; label: string; note: string }[];
  onBasemap: (id: string) => void;
  onLocate: () => void;
  gpsActive: boolean;
  apiOnline: boolean | null;
}

export default function TopBar(p: TopBarProps) {
  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark">U</div>
        <div className="brand-text">
          <strong>UoE Maps</strong>
          <small>University of Eldoret · campus &amp; surroundings</small>
        </div>
      </div>

      <form className="searchbar" onSubmit={e => { e.preventDefault(); p.onSearch(); }}>
        <span className="search-icon" aria-hidden="true" />
        <input
          data-testid="search-input"
          value={p.query}
          onChange={e => p.onQuery(e.target.value)}
          placeholder="Search campus, hostels, shops, clinics…"
          aria-label="Search places"
        />
        <button type="submit" data-testid="search-submit" disabled={p.busy}>
          {p.busy ? "Searching" : "Search"}
        </button>
      </form>

      <div className="top-actions">
        <button
          className={"fab-locate" + (p.gpsActive ? " active" : "")}
          onClick={p.onLocate}
          data-testid="locate-button"
          title="Find my location"
          aria-label="Find my location"
        >
          <span className="target-icon" />
        </button>
        <label className="basemap-select">
          <span className="sr-only">Basemap</span>
          <select
            value={p.basemapId}
            onChange={e => p.onBasemap(e.target.value)}
            data-testid="basemap-select"
          >
            {p.basemaps.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}
          </select>
        </label>
        <span className={"api-dot" + (p.apiOnline ? " on" : "")} title={p.apiOnline === null ? "Offline dataset" : "Live location database connected"} />
      </div>
    </header>
  );
}
