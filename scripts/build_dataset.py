#!/usr/bin/env python3
"""Turn the raw OSM harvest into the app's datasets.

Outputs (public/data/):
  campus-boundary.geojson  - the University of Eldoret campus boundary
  campus-buildings.geojson  - every building footprint with its OSM tags
  campus-paths.geojson     - footways, paths, steps and pedestrian ways
  roads.geojson            - every road in the 8km area (for routing + labels)
  pois.json                - every point of interest, categorised Google-style
  areas.json               - suburbs, parks, landuse, campus boundary
"""
import xml.etree.ElementTree as ET, glob, json, math, collections, os, sys

CAMPUS_LAT, CAMPUS_LON = 0.574191, 35.306707

def load(pattern):
    nodes, ways = {}, {}
    for f in sorted(glob.glob(pattern)):
        root = ET.parse(f).getroot()
        for n in root.findall("node"):
            nodes[n.get("id")] = (float(n.get("lat")), float(n.get("lon")),
                                  {c.get("k"): c.get("v") for c in n.findall("tag")})
        for w in root.findall("way"):
            ways[w.get("id")] = ({c.get("k"): c.get("v") for c in w.findall("tag")},
                                 [nd.get("ref") for nd in w.findall("nd")])
    return nodes, ways

def centroid(nodes, refs):
    pts = [nodes[r][:2] for r in refs if r in nodes]
    if not pts: return None
    return (sum(p[0] for p in pts)/len(pts), sum(p[1] for p in pts)/len(pts))

def geom_line(nodes, refs):
    return [[round(nodes[r][1], 5), round(nodes[r][0], 5)] for r in refs if r in nodes]

def geom_poly(nodes, refs):
    return [[[round(nodes[r][1], 5), round(nodes[r][0], 5)] for r in refs if r in nodes]]

# ---------------------------------------------------------------- categories
# Google-Maps style buckets. Order matters: first match wins.
CATEGORY_RULES = [
    ("Food",        ["amenity:restaurant","amenity:fast_food","amenity:food_court","amenity:cafe",
                     "amenity:bar","amenity:pub","amenity:ice_cream","amenity:bbq",
                     "shop:supermarket","shop:convenience","shop:grocery","shop:bakery",
                     "shop:butcher","shop:greengrocer","shop:deli","shop:confectionery"]),
    ("Drinks",      ["amenity:bar","amenity:pub","amenity:cafe","amenity:nightclub",
                     "amenity:music_venue","shop:wine","shop:alcohol","shop:brewery"]),
    ("Nightlife",   ["amenity:nightclub","amenity:music_venue","amenity:bar","amenity:pub",
                     "amenity:dance","amenity:casino"]),
    ("Accommodation",["tourism:hotel","tourism:hostel","tourism:guest_house","tourism:motel",
                     "tourism:apartment","tourism:chalet","tourism:camping_site","tourism:hut"]),
    ("Attraction",  ["tourism:attraction","tourism:museum","tourism:artwork","tourism:viewpoint",
                     "tourism:gallery","tourism:theme_park","historic:memorial","historic:monument",
                     "historic:ruins","man_made:tower","man_made:water_tower"]),
    ("Nature",      ["natural:tree","natural:wood","natural:peak","natural:spring","natural:water",
                     "leisure:park","leisure:garden","leisure:nature_reserve","leisure:pitch",
                     "leisure:playground","leisure:stadium","leisure:track","leisure:golf_course",
                     "amenity:park"]),
    ("Shopping",    ["shop:*"]),
    ("Healthcare",  ["amenity:hospital","amenity:clinic","amenity:pharmacy","amenity:doctors",
                     "amenity:dentist","healthcare:*"]),
    ("Education",   ["amenity:university","amenity:school","amenity:college","amenity:kindergarten",
                     "amenity:library","amenity:research_institute"]),
    ("Transport",   ["highway:bus_stop","highway:bus_station","highway:taxi_stand",
                     "railway:station","railway:halt","railway:stop","amenity:ferry_terminal",
                     "aeroway:aerodrome","amenity:parking","amenity:car_wash","amenity:fuel"]),
    ("Services",    ["amenity:bank","amenity:atm","amenity:post_office","amenity:police",
                     "amenity:fire_station","amenity:townhall","amenity:government","amenity:place_of_worship",
                     "amenity:toilets","amenity:drinking_water","amenity:fuel","amenity:charging_station",
                     "amenity:internet_cafe","amenity:telephone"]),
]
def classify(tags):
    for cat, rules in CATEGORY_RULES:
        for rule in rules:
            k, _, v = rule.partition(":")
            want = v if v else None
            if k in tags:
                if want is None or tags[k] == want:
                    return cat, tags.get(k)
    return None, None

LABEL = {
 "amenity": {"restaurant":"Restaurant","fast_food":"Fast food","food_court":"Food court","cafe":"Cafe",
   "bar":"Bar","pub":"Pub","nightclub":"Nightclub","music_venue":"Music venue","ice_cream":"Ice cream",
   "bbq":"BBQ","bank":"Bank","atm":"ATM","pharmacy":"Pharmacy","hospital":"Hospital","clinic":"Clinic",
   "doctors":"Doctors","dentist":"Dentist","university":"University","school":"School","college":"College",
   "library":"Library","parking":"Parking","fuel":"Fuel station","bus_stop":"Bus stop","bus_station":"Bus station",
   "taxi_stand":"Taxi rank","place_of_worship":"Place of worship","post_office":"Post office",
   "police":"Police","fire_station":"Fire station","townhall":"Town hall","toilets":"Toilets",
   "drinking_water":"Drinking water","charging_station":"EV charging","internet_cafe":"Internet cafe",
   "kindergarten":"Pre-school","research_institute":"Research institute","ferry_terminal":"Ferry terminal",
   "marketplace":"Marketplace","courthouse":"Courthouse","community_centre":"Community centre"},
 "shop": {"supermarket":"Supermarket","convenience":"Convenience store","bakery":"Bakery","butcher":"Butcher",
   "greengrocer":"Greengrocer","grocery":"Grocery","deli":"Deli","confectionery":"Confectionery",
   "wine":"Wine shop","alcohol":"Off licence","brewery":"Brewery","mall":"Shopping mall",
   "clothes":"Clothing","hairdresser":"Hairdresser","car_repair":"Car repair","car":"Car dealer",
   "hardware":"Hardware","furniture":"Furniture","mobile_phone":"Phone shop","electronics":"Electronics",
   "books":"Bookshop","optician":"Optician","florist":"Florist","jewelry":"Jeweller","kiosk":"Kiosk",
   "sports":"Sports shop","tobacco":"Tobacco shop","chemist":"Chemist"},
 "tourism": {"hotel":"Hotel","hostel":"Hostel","guest_house":"Guest house","motel":"Motel",
   "apartment":"Apartment","attraction":"Attraction","museum":"Museum","artwork":"Artwork",
   "viewpoint":"Viewpoint","gallery":"Gallery","chalet":"Chalet","camping_site":"Camping site","hut":"Hut"},
 "leisure": {"park":"Park","garden":"Garden","nature_reserve":"Nature reserve","pitch":"Sports pitch",
   "playground":"Playground","stadium":"Stadium","track":"Athletics track","golf_course":"Golf course"},
 "natural": {"tree":"Tree","wood":"Wood","peak":"Peak","spring":"Spring","water":"Water"},
 "historic": {"memorial":"Memorial","monument":"Monument","ruins":"Ruins"},
 "man_made": {"tower":"Tower","water_tower":"Water tower"},
 "healthcare": {"doctor":"Doctor","clinic":"Clinic","hospital":"Hospital","pharmacy":"Pharmacy"},
 "railway": {"station":"Railway station","halt":"Railway halt","stop":"Railway stop"},
 "aeroway": {"aerodrome":"Airstrip","terminal":"Airport terminal"},
 "highway": {"bus_stop":"Bus stop","bus_station":"Bus station","taxi_stand":"Taxi rank"},
 "place": {"suburb":"Neighbourhood","neighbourhood":"Neighbourhood","town":"Town","village":"Village",
   "city":"City","hamlet":"Hamlet","quarter":"Quarter","locality":"Locality"},
 "landuse": {"residential":"Residential area","commercial":"Commercial area","industrial":"Industrial area",
   "retail":"Retail area","farmland":"Farmland","greenhouse_horticulture":"Greenhouse","forest":"Forest",
   "grass":"Grassland","cemetery":"Cemetery","construction":"Construction","military":"Military area"},
}

BUILDING_LABEL = {
    ("tourism", "hostel"): "Hostel", ("tourism", "hotel"): "Guest house",
    ("tourism", "guest_house"): "Guest house", ("amenity", "university"): "University building",
    ("amenity", "school"): "School building", ("amenity", "college"): "College building",
    ("amenity", "library"): "Library", ("amenity", "hospital"): "Hospital",
    ("amenity", "clinic"): "Health centre", ("amenity", "office"): "Office block",
    ("amenity", "government"): "Administration block", ("amenity", "place_of_worship"): "Chapel",
    ("amenity", "marketplace"): "Market", ("building", "greenhouse"): "Greenhouse",
    ("building", "garage"): "Garage", ("building", "roof"): "Roof structure",
    ("building", "shed"): "Shed", ("building", "hut"): "Hut", ("building", "bunker"): "Bunker",
}


def building_levels(tags):
    """Store the storey count as a number so the 3D extrusion can multiply it."""
    raw = str(tags.get("building:levels", "")).strip()
    try:
        return max(1, int(float(raw)))
    except (TypeError, ValueError):
        return 1


def building_label(tags):
    """Descriptive label for a building OSM leaves unnamed.

    This is a label, never a claim about the real name of the building.
    """
    for (k, v), text in BUILDING_LABEL.items():
        if tags.get(k) == v:
            return text
    return "Campus building"


def label_for(tags):
    for k in ("amenity","shop","tourism","leisure","natural","historic","man_made",
              "healthcare","railway","aeroway","highway","place","landuse"):
        if k in tags and tags[k] in LABEL.get(k, {}):
            return LABEL[k][tags[k]]
    return None

def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    default_in = os.path.join(root, "data-cache", "chunks", "c_*.osm")
    nodes, ways = load(sys.argv[1] if len(sys.argv) > 1 else default_in)
    # campus boundary way = the one tagged amenity=university
    campus_way = None
    for wid, (tags, refs) in ways.items():
        if tags.get("amenity") == "university" or tags.get("wikidata") == "Q7895375":
            campus_way = wid; break
    campus_refs = ways[campus_way][1] if campus_way else []
    campus_nodes = {r for r in campus_refs if r in nodes}
    def in_campus(lat, lon):
        return False
    # campus membership by way: any node inside the boundary polygon
    poly = [(nodes[r][1], nodes[r][0]) for r in campus_refs if r in nodes]  # (lon, lat)
    def point_in_poly(x, y, poly):
        n = len(poly); inside = False
        j = n - 1
        for i in range(n):
            xi, yi = poly[i]; xj, yj = poly[j]
            if ((yi > y) != (yj > y)) and (x < (xj-xi)*(y-yi)/(yj-yi+1e-12)+xi):
                inside = not inside
            j = i
        return inside
    def way_in_campus(refs):
        pts = [nodes[r][:2] for r in refs if r in nodes]
        if not pts: return False
        return any(point_in_poly(p[1], p[0], poly) for p in pts)

    out = {}
    # ---- campus boundary
    if campus_way:
        out["campus-boundary.geojson"] = {"type":"FeatureCollection","features":[{
            "type":"Feature","id":campus_way,
            "properties":{"name": ways[campus_way][0].get("name","University of Eldoret"),
                          "wikidata": ways[campus_way][0].get("wikidata",""),
                          "source":"OpenStreetMap"},
            "geometry":{"type":"Polygon","coordinates": geom_poly(nodes, campus_refs)}}]}

    # ---- buildings
    feats = []
    for wid, (tags, refs) in ways.items():
        if "building" not in tags: continue
        c = centroid(nodes, refs)
        if not c: continue
        feats.append({"type":"Feature","id":wid,"properties":{
            "osm_id":wid,"osm_type":"way","name":tags.get("name",""),
            "label": tags.get("name","") or building_label(tags),
            "building":tags["building"],"levels":building_levels(tags),
            "use":tags.get("building:use",""),"amenity":tags.get("amenity",""),
            "campus": 1 if way_in_campus(refs) else 0,
            "source":"OpenStreetMap"},
            "geometry":{"type":"Polygon","coordinates": geom_poly(nodes, refs)}})
    out["campus-buildings.geojson"] = {"type":"FeatureCollection","features":feats}

    # ---- paths / pedestrian ways
    pfeats = []
    for wid, (tags, refs) in ways.items():
        h = tags.get("highway","")
        if h in ("footway","path","steps","pedestrian","corridor","living_street","track","service"):
            c = centroid(nodes, refs)
            if not c: continue
            pfeats.append({"type":"Feature","id":wid,"properties":{
                "osm_id":wid,"highway":h,"name":tags.get("name",""),
                "surface":tags.get("surface",""),"campus": 1 if way_in_campus(refs) else 0,
                "source":"OpenStreetMap"},
                "geometry":{"type":"LineString","coordinates": geom_line(nodes, refs)}})
    out["campus-paths.geojson"] = {"type":"FeatureCollection","features":pfeats}

    # ---- roads
    rfeats = []
    for wid, (tags, refs) in ways.items():
        if "highway" not in tags: continue
        c = centroid(nodes, refs)
        if not c: continue
        rfeats.append({"type":"Feature","id":wid,"properties":{
            "osm_id":wid,"highway":tags["highway"],"name":tags.get("name",""),
            "ref":tags.get("ref",""),"campus": 1 if way_in_campus(refs) else 0,
            "source":"OpenStreetMap"},
            "geometry":{"type":"LineString","coordinates": geom_line(nodes, refs)}})
    out["roads.geojson"] = {"type":"FeatureCollection","features":rfeats}

    # ---- POIs
    pois = []
    def add_poi(oid, otype, name, lat, lon, tags):
        cat, sub = classify(tags)
        if not cat and not name: return
        if not cat: cat = "Services"
        # The university itself is the campus landmark and gets its own colour.
        if tags.get("amenity") == "university": cat = "Campus"
        label = label_for(tags) or sub or cat
        pois.append({"id": f"{otype}-{oid}", "osm_type": otype, "osm_id": oid,
            "name": name or "", "display_name": name or label,
            "category": cat, "subcategory": sub or "", "label": label,
            "lat": lat, "lon": lon,
            "address": tags.get("addr:street","") or tags.get("addr:full",""),
            "city": tags.get("addr:city","Eldoret"),
            "phone": tags.get("phone","") or tags.get("contact:phone",""),
            "website": tags.get("website","") or tags.get("contact:website",""),
            "opening_hours": tags.get("opening_hours",""),
            "campus": 0,
            "source": "OpenStreetMap"})
    for nid, (lat, lon, tags) in nodes.items():
        if not tags: continue
        if "name" in tags or any(k in tags for k in ("amenity","shop","tourism","leisure","historic","man_made","healthcare","railway","aeroway")):
            add_poi(nid, "node", tags.get("name",""), lat, lon, tags)
    for wid, (tags, refs) in ways.items():
        if not tags: continue
        if "name" in tags or any(k in tags for k in ("amenity","shop","tourism","leisure","historic","man_made","healthcare","railway","aeroway")):
            c = centroid(nodes, refs)
            if not c: continue
            add_poi(wid, "way", tags.get("name",""), c[0], c[1], tags)
    out["pois.json"] = {"generated": "scripts/build_dataset.py", "area": "8km x 8km around UoE main campus",
                        "count": len(pois), "pois": pois}

    # ---- areas
    areas = []
    for nid, (lat, lon, tags) in nodes.items():
        if tags.get("place") in ("suburb","neighbourhood","town","village","city","quarter","hamlet"):
            areas.append({"id":f"place-{nid}","name":tags.get("name",""),"kind":tags["place"],
                "lat":lat,"lon":lon,"source":"OpenStreetMap"})
    for wid, (tags, refs) in ways.items():
        if tags.get("landuse") or tags.get("leisure") in ("park","garden","stadium","pitch","track"):
            c = centroid(nodes, refs)
            if not c: continue
            areas.append({"id":f"area-{wid}","name":tags.get("name",""),
                "kind":tags.get("landuse") or tags.get("leisure"),
                "label":label_for(tags) or tags.get("landuse","") or tags.get("leisure",""),
                "lat":c[0],"lon":c[1],"source":"OpenStreetMap"})
    out["areas.json"] = {"count": len(areas), "areas": areas}

    outdir = sys.argv[2] if len(sys.argv) > 2 else os.path.join(
        os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public", "data")
    os.makedirs(outdir, exist_ok=True)
    for name, data in out.items():
        p = os.path.join(outdir, name)
        if name.endswith(".geojson"):
            json.dump(data, open(p,"w"))
        else:
            json.dump(data, open(p,"w"), indent=1)
        print(f"{name:28s} {os.path.getsize(p)/1024:8.1f} KB")

    print("\nPOI breakdown:")
    for k,v in collections.Counter(p["category"] for p in pois).most_common():
        print(f"   {k:16s}{v}")
    print("named POIs:", sum(1 for p in pois if p["name"]), "/", len(pois))
    print("campus buildings:", sum(1 for f in feats if f["properties"]["campus"]), "/", len(feats))
    print("paths:", len(pfeats), "roads:", len(rfeats), "areas:", len(areas))
main()
