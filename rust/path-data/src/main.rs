use serde_json::{Map, Value, json};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

const WALKABLE_CLASSES: &[&str] = &[
    "bridleway",
    "cycleway",
    "footway",
    "path",
    "pedestrian",
    "steps",
    "track",
];

fn read_collection(root: &Path, relative: &str) -> Result<Value, String> {
    let path = root.join("public/data").join(relative);
    let bytes = fs::read(&path).map_err(|error| format!("{}: {error}", path.display()))?;
    let data: Value =
        serde_json::from_slice(&bytes).map_err(|error| format!("{}: {error}", path.display()))?;
    if data["type"] != "FeatureCollection" || !data["features"].is_array() {
        return Err(format!(
            "{} is not a GeoJSON FeatureCollection",
            path.display()
        ));
    }
    Ok(data)
}

fn is_walkable_path(feature: &Value) -> bool {
    let properties = &feature["properties"];
    let highway = properties["highway"]
        .as_str()
        .or_else(|| properties["class"].as_str())
        .unwrap_or_default();
    WALKABLE_CLASSES.contains(&highway)
}

fn canonical_geometry(geometry: &Value) -> Option<String> {
    if geometry["type"] != "LineString" {
        return None;
    }
    let coordinates = geometry["coordinates"].as_array()?;
    if coordinates.len() < 2
        || coordinates.iter().any(|point| {
            point
                .as_array()
                .is_none_or(|coordinates| coordinates.len() < 2)
        })
    {
        return None;
    }
    let forward = serde_json::to_string(coordinates).ok()?;
    let reversed: Vec<&Value> = coordinates.iter().rev().collect();
    let backward = serde_json::to_string(&reversed).ok()?;
    Some(forward.min(backward))
}

fn stable_id(geometry_key: &str) -> String {
    let hash = geometry_key
        .bytes()
        .fold(0xcbf29ce484222325_u64, |hash, byte| {
            (hash ^ u64::from(byte)).wrapping_mul(0x100000001b3)
        });
    format!("base-path-{hash:016x}")
}

fn add_features(
    source: &str,
    collection: &Value,
    only_walkable: bool,
    seen: &mut HashSet<String>,
    output: &mut Vec<Value>,
) -> usize {
    let mut added = 0;
    for mut feature in collection["features"]
        .as_array()
        .into_iter()
        .flatten()
        .cloned()
    {
        if only_walkable && !is_walkable_path(&feature) {
            continue;
        }
        let Some(geometry_key) = canonical_geometry(&feature["geometry"]) else {
            continue;
        };
        if !seen.insert(geometry_key.clone()) {
            continue;
        }
        let id = stable_id(&geometry_key);
        feature["id"] = json!(id);
        let Some(properties) = feature["properties"].as_object_mut() else {
            feature["properties"] = Value::Object(Map::new());
            feature["properties"]["source"] = json!(source);
            feature["properties"]["id"] = json!(id);
            output.push(feature);
            added += 1;
            continue;
        };
        properties.insert("id".into(), json!(id));
        properties.entry("source").or_insert_with(|| json!(source));
        output.push(feature);
        added += 1;
    }
    added
}

fn compile(root: &Path) -> Result<PathBuf, String> {
    let sources = [
        ("campus-paths.geojson", "campus-paths.geojson", false),
        ("stack/osm-paths.geojson", "stack/osm-paths.geojson", false),
        (
            "traced/footpaths-lines.geojson",
            "traced/footpaths-lines.geojson",
            false,
        ),
        ("stack/transport.geojson", "stack/transport.geojson", true),
        ("roads.geojson", "roads.geojson", true),
    ];
    let mut features = Vec::new();
    let mut seen = HashSet::new();
    let mut totals = Vec::new();
    for (relative, source, only_walkable) in sources {
        let collection = read_collection(root, relative)?;
        let added = add_features(source, &collection, only_walkable, &mut seen, &mut features);
        totals.push((relative, added));
    }

    let output_path = root.join("public/data/all-paths.geojson");
    let output = json!({ "type": "FeatureCollection", "features": features });
    let bytes = serde_json::to_vec(&output).map_err(|error| error.to_string())?;
    fs::write(&output_path, bytes)
        .map_err(|error| format!("{}: {error}", output_path.display()))?;
    for (source, count) in totals {
        println!("{source}: {count} unique paths");
    }
    println!(
        "Wrote {} total paths to {}",
        seen.len(),
        output_path.display()
    );
    Ok(output_path)
}

fn main() {
    let root = std::env::args_os()
        .nth(1)
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."));
    if let Err(error) = compile(&root) {
        eprintln!("path data build failed: {error}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn feature(highway: &str, coordinates: Value) -> Value {
        json!({
            "type": "Feature",
            "properties": { "highway": highway },
            "geometry": { "type": "LineString", "coordinates": coordinates }
        })
    }

    #[test]
    fn collects_all_walkable_classes_and_skips_roads() {
        let collection = json!({
            "type": "FeatureCollection",
            "features": [
                feature("footway", json!([[1, 1], [2, 2]])),
                feature("track", json!([[3, 3], [4, 4]])),
                feature("residential", json!([[5, 5], [6, 6]]))
            ]
        });
        let mut output = Vec::new();
        let mut seen = HashSet::new();
        assert_eq!(
            add_features("transport", &collection, true, &mut seen, &mut output),
            2
        );
    }

    #[test]
    fn deduplicates_reversed_geometry_with_stable_ids() {
        let forward = json!({
            "type": "FeatureCollection",
            "features": [feature("footway", json!([[1, 1], [2, 2], [3, 3]]))]
        });
        let reverse = json!({
            "type": "FeatureCollection",
            "features": [feature("path", json!([[3, 3], [2, 2], [1, 1]]))]
        });
        let mut output = Vec::new();
        let mut seen = HashSet::new();
        assert_eq!(
            add_features("campus", &forward, false, &mut seen, &mut output),
            1
        );
        assert_eq!(
            add_features("osm", &reverse, false, &mut seen, &mut output),
            0
        );
        assert_eq!(output[0]["properties"]["id"], output[0]["id"]);
    }
}
