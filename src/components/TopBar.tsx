export interface TopBarProps {
  query: string;
  onQuery: (q: string) => void;
  onSearch: () => void;
  busy: boolean;
  onLocate: () => void;
  gpsActive: boolean;
  basemapId: string;
  onBasemap: (id: string) => void;
  basemaps: { id: string; label: string; note?: string }[];
  apiOnline: boolean | null;
  fullscreen: boolean;
  onToggleFullscreen: () => void;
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
        <button
          type="button"
          className={"fab-fullscreen" + (p.fullscreen ? " active" : "")}
          onClick={p.onToggleFullscreen}
          data-testid="fullscreen-button"
          title={p.fullscreen ? "Exit full screen" : "Full screen"}
          aria-label={p.fullscreen ? "Exit full screen" : "Full screen"}
        >
          {p.fullscreen ? (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
            </svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
            </svg>
          )}
        </button>
        <span className={"api-dot" + (p.apiOnline ? " on" : "")} title={p.apiOnline === null ? "Offline dataset" : "Live location database connected"} />
      </div>
    </header>
  );
}
