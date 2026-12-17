#!/usr/bin/env python3
"""Sync the official University of Eldoret academic unit list.

The official university website publishes the authoritative names of every
School and Department. Those names are useful in the map, but the website
publishes **no coordinates**, so this script must never attach a position to
them.

What it produces:

  public/data/campus-units.json
      The authoritative unit list with `"location": null` and
      `"verified": false` for every entry. The web app lists these in the
      sidebar as "location pending survey" and they are searchable, but they
      carry no map marker because no surveyed position exists for them.

  public/data/survey-worksheet.csv
      The building rows written by sync_campus_data.py, plus one blank row per
      official unit so a field surveyor can attach the real name, the OSM
      building id and the entrance coordinates in one pass.

Usage:
    python3 scripts/sync_campus_units.py
"""

from __future__ import annotations

import csv
import json
import os
import re
import urllib.request
from datetime import date

SITE = "https://www.uoeld.ac.ke"
SCHOOLS_URL = f"{SITE}/schools"
UA = "UoECampusMaps/1.0 (campus units sync; https://github.com/Braddock20/uoe-campus-maps)"

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DATA = os.path.join(ROOT, "public", "data")


def slug(text):
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return s.replace("-and-", "-and-")


def humanise(path):
    """'/school/school-of-engineering/department-of-civil-engineering'
       -> 'Department of Civil Engineering' (fallback when no link text)"""
    last = path.rstrip("/").split("/")[-1]
    words = [w for w in last.split("-") if w]
    if not words:
        return path
    text = " ".join(words)
    text = re.sub(r"\b\w", lambda m: m.group(0).upper(), text)
    # keep the conventional connective lowercase
    for conj in (" Of ", " And ", " The ", " For ", " In ", " To ", " At "):
        text = text.replace(conj, conj.lower())
    return text


def link_texts(html):
    """Map href -> visible anchor text, so official names keep their commas.

    The URL slug drops punctuation ('school-of-business-economics-...'), so the
    anchor text is the authoritative display name published by the university.
    """
    import html as html_mod

    out = {}
    for m in re.finditer(r"<a\b[^>]*href=\"([^\"]*/(?:school|faculty|institute)/[^\"]*)\"[^>]*>(.*?)</a>",
                         html, re.S | re.I):
        href = m.group(1)
        txt = html_mod.unescape(re.sub(r"<[^>]+>", " ", m.group(2)))
        txt = re.sub(r"\s+", " ", txt).strip()
        if txt and len(txt) < 120:
            out.setdefault(href, txt)
    return out


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=90) as r:
        return r.read().decode("utf-8", "replace")


def main():
    html = fetch(SCHOOLS_URL)

    school_paths = sorted(set(re.findall(r'href="(/school/[^"/]+)"', html)))
    dept_paths = sorted(set(re.findall(r'href="(/school/[^"]+/department-[^"]+)"', html)))
    texts = link_texts(html)

    def display(path, fallback):
        t = texts.get(path, "")
        # ignore generic nav labels
        if not t or t.lower() in ("schools", "read more", "view more", "home", "menu"):
            return fallback
        return t

    units = []
    seen = set()

    for path in school_paths:
        name = display(path, humanise(path))
        key = slug(name)
        if key in seen:
            continue
        seen.add(key)
        units.append(
            {
                "id": key,
                "name": name,
                "level": "school",
                "parent": None,
                "source_url": f"{SITE}{path}",
                "osm_way": "",
                "location": None,
                "verified": False,
            }
        )

    for path in dept_paths:
        name = display(path, humanise(path))
        key = slug(name)
        if key in seen:
            continue
        seen.add(key)
        parent_path = path.rsplit("/department-", 1)[0]
        units.append(
            {
                "id": key,
                "name": name,
                "level": "department",
                "parent": slug(humanise(parent_path)),
                "source_url": f"{SITE}{path}",
                "osm_way": "",
                "location": None,
                "verified": False,
            }
        )

    doc = {
        "source": SCHOOLS_URL,
        "retrieved": date.today().isoformat(),
        "notice": (
            "Official School and Department names published by the University of "
            "Eldoret. No coordinates are attached because the university does not "
            "publish surveyed positions for these units and none were invented. "
            "Fill in the survey worksheet and add the units to campus-places.json "
            "once their real position has been recorded on the ground."
        ),
        "units": units,
    }

    os.makedirs(DATA, exist_ok=True)
    out = os.path.join(DATA, "campus-units.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(doc, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print(f"wrote {out} ({len(units)} units)")

    # ---- merge unit rows into the survey worksheet -------------------------
    sheet = os.path.join(DATA, "survey-worksheet.csv")
    fields = [
        "record_id",
        "osm_type",
        "osm_id",
        "kind",
        "map_label",
        "map_lat",
        "map_lon",
        "official_name",
        "entrance_lat",
        "entrance_lon",
        "entrance_note",
    ]
    rows = []
    if os.path.exists(sheet):
        with open(sheet, newline="", encoding="utf-8") as f:
            for r in csv.DictReader(f):
                # drop rows previously appended by this script, so re-running is safe
                if not (r.get("kind") or "").startswith("official-"):
                    rows.append({k: r.get(k, "") for k in fields})

    for u in units:
        rows.append(
            {
                "record_id": u["id"],
                "osm_type": "",
                "osm_id": "",
                "kind": "official-" + u["level"],
                "map_label": u["name"],
                "map_lat": "",
                "map_lon": "",
                "official_name": u["name"],
                "entrance_lat": "",
                "entrance_lon": "",
                "entrance_note": "",
            }
        )

    with open(sheet, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(rows)
    print(f"wrote {sheet} ({len(rows)} rows total)")


if __name__ == "__main__":
    main()
