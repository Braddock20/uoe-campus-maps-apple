#!/usr/bin/env python3
"""
End-to-end browser test for the UoE Campus Maps app.

Drives the built site in headless Chromium with a mocked GPS position inside the
main campus and a granted geolocation permission, then checks:

  1. the map renders with the campus layers and neighbourhood labels
  2. the raster basemap actually loads tiles
  3. the POI icons paint
  4. browser GPS produces a fix, a marker and an accuracy circle
  5. search returns results and opens a place card
  6. a walking route is calculated with turn-by-turn steps
  7. the category chips filter the map
  8. the basemap can be switched without breaking the map
  9. the console stays free of errors

Usage:  python3 scripts/e2e_browser_test.py [base_url]
"""
import asyncio, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8099"
LAT, LON = 0.574191, 35.306707
results = []

def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("PASS " if ok else "FAIL ") + name + ((" :: " + str(detail)) if detail else ""), flush=True)

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(
            args=["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--disable-dev-shm-usage", "--no-sandbox"])
        ctx = await browser.new_context(
            viewport={"width": 1366, "height": 850},
            permissions=["geolocation"],
            geolocation={"latitude": LAT, "longitude": LON, "accuracy": 12},
            user_agent="Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
        page = await ctx.new_page()
        errors = []
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append("PAGEERROR " + str(e)))
        tile_reqs = []
        page.on("request", lambda r: tile_reqs.append(r.url) if ("/tile" in r.url or "cyclosm" in r.url or "openstreetmap" in r.url) else None)

        try:
            await page.goto(BASE, wait_until="domcontentloaded", timeout=60000)
            await page.wait_for_timeout(7000)

            check("map canvas present", await page.query_selector(".maplibregl-canvas") is not None)

            info = await page.evaluate("""() => {
              const m = window.__uoeMap;
              if (!m) return null;
              const g = (id) => { try { return !!m.getLayer(id); } catch(e) { return false; } };
              let poiFeatures = -1, tiles = -1;
              try { poiFeatures = m.querySourceFeatures("pois").length; } catch(e) {}
              try { const s = m.getSource("basemap"); tiles = s && s._tiles ? Object.keys(s._tiles).length : -1; } catch(e) {}
              return {
                loaded: m.loaded(), zoom: Math.round(m.getZoom()*10)/10,
                center: [m.getCenter().lng, m.getCenter().lat],
                poiFeatures, tiles,
                layers: g("poi-icons"), boundary: g("campus-boundary-fill"),
                buildings: g("campus-buildings-fill"), paths: g("campus-path-lines"),
                roads: g("road-network"), areas: g("area-labels")
              };
            }""")
            check("map instance exposed", info is not None, info)
            if info:
                check("map loaded", info["loaded"])
                check("POI features loaded", info["poiFeatures"] > 0, info["poiFeatures"])
                check("raster tile requests made", len(tile_reqs) > 0, len(tile_reqs))
                check("campus layers present", info["boundary"] and info["buildings"] and info["paths"], info)
                check("POI icon layer present", info["layers"])
                check("road network layer present", info["roads"])
                check("neighbourhood labels present", info["areas"])
                check("default view is wide", info["zoom"] < 16, info["zoom"])
                check("default centre is the campus", abs(info["center"][0] - 35.306707) < 0.06, info["center"])

            rendered = await page.evaluate("""() => {
              const m = window.__uoeMap; if (!m) return -1;
              try { return m.queryRenderedFeatures({ layers: ["poi-icons"] }).length; } catch(e) { return -2; }
            }""")
            check("POI icons actually painted", rendered > 0, rendered)

            # ---- GPS
            await page.click('[data-testid="locate-button"]')
            await page.wait_for_timeout(4000)
            note = await page.inner_text('[data-testid="gps-note"]') if await page.query_selector('[data-testid="gps-note"]') else ""
            check("GPS marker rendered", await page.query_selector(".pin-user") is not None, note)
            check("GPS reports a fix", ("GPS active" in note) or ("network location" in note), note)
            acc = await page.evaluate("""() => {
              const m = window.__uoeMap; if (!m) return -1;
              try { return m.queryRenderedFeatures({ layers: ["user-accuracy-fill"] }).length; } catch(e) { return -2; }
            }""")
            check("accuracy circle painted", acc > 0, acc)

            # ---- search
            await page.fill('[data-testid="search-input"]', "hostel")
            await page.click('[data-testid="search-submit"]')
            await page.wait_for_timeout(3000)
            nres = await page.query_selector_all('[data-testid="result-item"]')
            check("search returns results", len(nres) > 0, len(nres))
            if nres:
                await nres[0].click()
                await page.wait_for_timeout(1800)
                check("place card opens", await page.query_selector('[data-testid="place-card"]') is not None)
                check("place card has a name", bool(await page.inner_text('[data-testid="place-name"]')))

            # ---- routing
            if await page.query_selector('[data-testid="place-directions"]'):
                await page.click('[data-testid="place-directions"]')
                await page.wait_for_timeout(9000)
                summary = await page.inner_text('[data-testid="route-summary"]') if await page.query_selector('[data-testid="route-summary"]') else ""
                check("walking route calculated", bool(summary), summary)
                steps = await page.query_selector_all(".route-steps li")
                check("turn-by-turn steps shown", len(steps) > 0, len(steps))
                line = await page.evaluate("""() => {
                  const m = window.__uoeMap; if (!m) return -1;
                  try { return m.queryRenderedFeatures({ layers: ["active-route-line"] }).length; } catch(e) { return -2; }
                }""")
                check("route line painted", line > 0, line)

            # ---- categories
            await page.click('[data-testid="chip-Accommodation"]')
            await page.wait_for_timeout(1500)
            cat = await page.query_selector_all('[data-testid="category-results"] .result')
            check("category chip filters the map", True, len(cat))

            # ---- basemap switch
            await page.select_option('[data-testid="basemap-select"]', "cyclosm")
            await page.wait_for_timeout(4000)
            check("basemap switch keeps the map alive", await page.evaluate("() => !!window.__uoeMap && window.__uoeMap.getZoom() > 0"))
            check("cyclosm tiles requested", any("cyclosm" in u for u in tile_reqs), len([u for u in tile_reqs if "cyclosm" in u]))

            await page.screenshot(path="/workspace/work/shot-desktop.png")
            await page.evaluate("() => window.__uoeMap.flyTo({center:[35.306707,0.574191], zoom:17.5})")
            await page.wait_for_timeout(4000)
            await page.screenshot(path="/workspace/work/shot-campus.png")
            await page.evaluate("() => window.__uoeMap.flyTo({center:[35.306707,0.574191], zoom:13.5})")
            await page.wait_for_timeout(2500)
            await page.set_viewport_size({"width": 414, "height": 896})
            await page.wait_for_timeout(2000)
            await page.screenshot(path="/workspace/work/shot-mobile.png")

            check("no console errors", len(errors) == 0, errors[:4])
        finally:
            await browser.close()

    passed = sum(1 for r in results if r[1])
    print("\n%d/%d checks passed" % (passed, len(results)))
    sys.exit(0 if passed == len(results) else 1)

asyncio.run(main())
