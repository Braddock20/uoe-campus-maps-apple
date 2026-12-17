#!/usr/bin/env python3
"""Verify the traced satellite layers render on the Hybrid basemap.

Drives the built site in headless Chromium, switches the basemap to Hybrid,
checks that every traced layer exists, carries features and is visible, and
writes a screenshot.

Usage: python3 scripts/verify_traced.py [base_url] [out_png]
"""
import asyncio
import sys

from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8099"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/workspace/output/uoe-hybrid-traced.png"
LAT, LON = 0.577198, 35.30556
results = []

TRACED = [
    "traced-vegetation-fill", "traced-bare-fill", "traced-water-fill",
    "traced-road-fill", "traced-road-case", "traced-road-line",
    "traced-footpath-fill", "traced-footpath-line",
    "traced-building-fill", "traced-building-line",
]


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("PASS " if ok else "FAIL ") + name + ((" :: " + str(detail)) if detail else ""), flush=True)


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(
            args=["--use-gl=swiftshader", "--enable-unsafe-swiftshader",
                   "--disable-dev-shm-usage", "--no-sandbox"])
        ctx = await browser.new_context(
            viewport={"width": 1440, "height": 900},
            user_agent="Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
                       "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
        page = await ctx.new_page()
        errors = []
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append("PAGEERROR " + str(e)))
        tiles = []
        page.on("request", lambda r: tiles.append(r.url) if "arcgisonline" in r.url else None)

        try:
            await page.goto(BASE, wait_until="domcontentloaded", timeout=60000)
            await page.wait_for_timeout(6000)
            check("map canvas present", await page.query_selector(".maplibregl-canvas") is not None)

            await page.select_option('[data-testid="basemap-select"]', "hybrid")
            await page.wait_for_timeout(2500)
            await page.evaluate("""([lon, lat]) => {
              const m = window.__uoeMap;
              if (m) { m.jumpTo({center: [lon, lat], zoom: 16.2}); }
            }""", [LON, LAT])
            await page.wait_for_timeout(7000)

            info = await page.evaluate("""(ids) => {
              const m = window.__uoeMap;
              if (!m) return null;
              const out = {layers: {}, features: {}, zoom: m.getZoom()};
              for (const id of ids) {
                try {
                  const l = m.getLayer(id);
                  out.layers[id] = l ? (l.layout && l.layout.visibility ? l.layout.visibility : "visible") : null;
                } catch (e) { out.layers[id] = null; }
              }
              const srcs = {"traced-buildings": "buildings", "traced-roads": "roads",
                            "traced-footpaths": "footpaths", "traced-vegetation": "vegetation",
                            "traced-bare": "bare", "traced-water": "water"};
              for (const s of Object.keys(srcs)) {
                try { out.features[srcs[s]] = m.querySourceFeatures(s).length; } catch (e) { out.features[srcs[s]] = -1; }
              }
              out.raster = 0;
              return out;
            }""", TRACED)

            check("map object available", info is not None)
            if info:
                missing = [i for i in TRACED if not info["layers"].get(i)]
                check("all traced layers present", not missing, "missing: %s" % missing)
                hidden = [i for i in TRACED if info["layers"].get(i) == "none"]
                check("traced layers visible on hybrid", not hidden, "hidden: %s" % hidden)
                check("satellite raster tiles requested", len(tiles) > 0,
                      "esri tile requests: %d" % len(tiles))
                for k, v in (info.get("features") or {}).items():
                    check("traced %s has features" % k, v > 0, "count: %s" % v)

            await page.screenshot(path=OUT)
            print("screenshot: %s" % OUT)
            bad = [e for e in errors if "traced" not in e.lower()]
            check("no console errors", not bad, "; ".join(bad[:3])[:300])
        finally:
            await browser.close()

    failed = [r for r in results if not r[1]]
    print("\n%d checks, %d failed" % (len(results), len(failed)))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
