CREATE TABLE IF NOT EXISTS poi (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  display_name TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  subcategory TEXT NOT NULL DEFAULT '',
  label TEXT NOT NULL DEFAULT '',
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  opening_hours TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'OpenStreetMap',
  verified INTEGER NOT NULL DEFAULT 1,
  osm_type TEXT NOT NULL DEFAULT '',
  osm_id TEXT NOT NULL DEFAULT '',
  campus INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS poi_category ON poi(category);
CREATE INDEX IF NOT EXISTS poi_latlon ON poi(lat, lon);
CREATE TABLE IF NOT EXISTS unit (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  level TEXT NOT NULL,
  parent TEXT,
  source_url TEXT NOT NULL DEFAULT '',
  lat REAL, lon REAL,
  description TEXT NOT NULL DEFAULT '',
  verified INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS submission (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  contact TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS footpath (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT 'Footpath',
  highway TEXT NOT NULL DEFAULT 'footway',
  surface TEXT NOT NULL DEFAULT 'unpaved',
  source TEXT NOT NULL DEFAULT 'user-drawn',
  coordinates TEXT NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS footpath_deleted ON footpath(deleted);
