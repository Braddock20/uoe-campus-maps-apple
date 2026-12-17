package com.uoe.campusmaps

import android.Manifest
import android.content.pm.PackageManager
import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.mapbox.mapboxsdk.Mapbox
import com.mapbox.mapboxsdk.camera.CameraPosition
import com.mapbox.mapboxsdk.geometry.LatLng
import com.mapbox.mapboxsdk.location.LocationComponentActivationOptions
import com.mapbox.mapboxsdk.location.modes.CameraMode
import com.mapbox.mapboxsdk.location.modes.RenderMode
import com.mapbox.mapboxsdk.maps.MapView
import com.mapbox.mapboxsdk.maps.MapboxMap
import com.mapbox.mapboxsdk.maps.Style
import com.mapbox.mapboxsdk.style.layers.FillLayer
import com.mapbox.mapboxsdk.style.layers.LineLayer
import com.mapbox.mapboxsdk.style.layers.PropertyFactory.*
import com.mapbox.mapboxsdk.style.layers.RasterLayer
import com.mapbox.mapboxsdk.style.sources.GeoJsonSource
import com.mapbox.mapboxsdk.style.sources.RasterSource
import com.mapbox.mapboxsdk.style.sources.TileSet
import com.mapbox.mapboxsdk.style.sources.VectorSource
import java.net.URI

/**
 * University of Eldoret high-precision campus map (MapLibre Native).
 *
 * Layers:
 *  - Basemap: OSM streets OR Esri World Imagery (satellite / hybrid)
 *  - Vector buildings from local/remote PMTiles or GeoJSON
 *  - Campus verified polygons (named facilities)
 *  - Footpaths
 *
 * Tile URLs: replace PMTILES_URL with your CDN / Cloudflare R2 / Pages asset
 * once `scripts/build_tiles.sh` has produced uoe.pmtiles.
 */
class MainActivity : AppCompatActivity() {

    private lateinit var mapView: MapView
    private var mapboxMap: MapboxMap? = null

    // Campus centre (Chepkoilel)
    private val campusCenter = LatLng(0.577198, 35.305560) // UoE Clinic anchor — 4km square centre

    // Hosted assets — point these at Cloudflare Pages / R2 after upload
    private val buildingsGeoJsonUrl =
        "https://uoe-campus-maps.pages.dev/data/campus-buildings.geojson"
    private val verifiedGeoJsonUrl =
        "https://uoe-campus-maps.pages.dev/data/campus-verified.geojson"
    private val pathsGeoJsonUrl =
        "https://uoe-campus-maps.pages.dev/data/campus-paths.geojson"
    // After tile build: "https://uoe-campus-maps.pages.dev/tiles/uoe.pmtiles"
    private val pmtilesUrl: String? = null

    private val esriImagery =
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
    private val osmTiles =
        "https://tile.openstreetmap.org/{z}/{x}/{y}.png"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Mapbox.getInstance(this)
        setContentView(R.layout.activity_main)
        mapView = findViewById(R.id.mapView)
        mapView.onCreate(savedInstanceState)
        mapView.getMapAsync { map ->
            mapboxMap = map
            map.setMinZoomPreference(12.5)
            map.setMaxZoomPreference(20.0)
            // 4 km × 4 km map territory (see public/data/map-grid-config.json)
            // Outer circle envelope (r=2300m around Clinic anchor)
            map.setLatLngBoundsForCameraTarget(
                com.mapbox.mapboxsdk.geometry.LatLngBounds.from(
                    0.597859251534749, 35.326222299988615,
                    0.5565367484652511, 35.284897700011385
                )
            )
            map.cameraPosition = CameraPosition.Builder()
                .target(campusCenter)
                .zoom(13.2)
                .build()
            applyStreetsStyle(map)
            setupUi(map)
            enableLocationIfPermitted(map)
        }
    }

    private fun setupUi(map: MapboxMap) {
        findViewById<com.google.android.material.chip.Chip>(R.id.chipStreets)
            .setOnClickListener { applyStreetsStyle(map) }
        findViewById<com.google.android.material.chip.Chip>(R.id.chipSatellite)
            .setOnClickListener { applySatelliteStyle(map, hybrid = false) }
        findViewById<com.google.android.material.chip.Chip>(R.id.chipHybrid)
            .setOnClickListener { applySatelliteStyle(map, hybrid = true) }
        findViewById<com.google.android.material.floatingactionbutton.FloatingActionButton>(R.id.fabLocate)
            .setOnClickListener { enableLocationIfPermitted(map) }
    }

    private fun baseStyleJson(rasterTiles: String, attribution: String): String {
        return """
        {
          "version": 8,
          "name": "UoE Base",
          "sources": {
            "basemap": {
              "type": "raster",
              "tiles": ["$rasterTiles"],
              "tileSize": 256,
              "attribution": "$attribution",
              "maxzoom": 19
            }
          },
          "layers": [
            {
              "id": "basemap",
              "type": "raster",
              "source": "basemap"
            }
          ]
        }
        """.trimIndent()
    }

    private fun applyStreetsStyle(map: MapboxMap) {
        val styleJson = baseStyleJson(
            osmTiles,
            "© OpenStreetMap contributors"
        )
        map.setStyle(Style.Builder().fromJson(styleJson)) { style ->
            addOverlayLayers(style)
        }
    }

    private fun applySatelliteStyle(map: MapboxMap, hybrid: Boolean) {
        val styleJson = baseStyleJson(
            esriImagery,
            "Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics"
        )
        map.setStyle(Style.Builder().fromJson(styleJson)) { style ->
            addOverlayLayers(style)
            // Hybrid: keep building outlines more visible on imagery
            if (hybrid) {
                style.getLayer("buildings-fill")?.setProperties(fillOpacity(0.25f))
            }
        }
    }

    private fun addOverlayLayers(style: Style) {
        // Prefer PMTiles vector source when published; fall back to GeoJSON
        if (pmtilesUrl != null) {
            try {
                val tileSet = TileSet("2.1.0", "pmtiles://$pmtilesUrl/{z}/{x}/{y}")
                style.addSource(VectorSource("uoe-tiles", tileSet))
                style.addLayer(
                    FillLayer("buildings-fill", "uoe-tiles").apply {
                        sourceLayer = "buildings"
                        setProperties(
                            fillColor("#d3e2f7"),
                            fillOpacity(0.75f),
                            fillOutlineColor("#1a73e8")
                        )
                        minZoom = 14f
                    }
                )
            } catch (e: Exception) {
                e.printStackTrace()
                addGeoJsonBuildings(style)
            }
        } else {
            addGeoJsonBuildings(style)
        }

        // Campus verified (named facilities)
        try {
            style.addSource(GeoJsonSource("campus-verified", URI(verifiedGeoJsonUrl)))
            style.addLayer(
                FillLayer("verified-fill", "campus-verified").apply {
                    setProperties(
                        fillColor("#fbbc04"),
                        fillOpacity(0.55f),
                        fillOutlineColor("#e37400")
                    )
                    minZoom = 15f
                }
            )
        } catch (e: Exception) {
            e.printStackTrace()
        }

        // Footpaths
        try {
            style.addSource(GeoJsonSource("campus-paths", URI(pathsGeoJsonUrl)))
            style.addLayer(
                LineLayer("paths-line", "campus-paths").apply {
                    setProperties(
                        lineColor("#15803d"),
                        lineWidth(2.5f),
                        lineOpacity(0.9f)
                    )
                    minZoom = 14f
                }
            )
        } catch (e: Exception) {
            e.printStackTrace()
        }
    }

    private fun addGeoJsonBuildings(style: Style) {
        try {
            style.addSource(GeoJsonSource("buildings", URI(buildingsGeoJsonUrl)))
            style.addLayer(
                FillLayer("buildings-fill", "buildings").apply {
                    setProperties(
                        fillColor("#d3e2f7"),
                        fillOpacity(0.8f),
                        fillOutlineColor("#5f6368")
                    )
                    minZoom = 14f
                }
            )
        } catch (e: Exception) {
            e.printStackTrace()
        }
    }

    private fun enableLocationIfPermitted(map: MapboxMap) {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION)
            != PackageManager.PERMISSION_GRANTED
        ) {
            ActivityCompat.requestPermissions(
                this,
                arrayOf(Manifest.permission.ACCESS_FINE_LOCATION),
                1001
            )
            return
        }
        val style = map.style ?: return
        val locationComponent = map.locationComponent
        locationComponent.activateLocationComponent(
            LocationComponentActivationOptions.builder(this, style).build()
        )
        locationComponent.isLocationComponentEnabled = true
        locationComponent.cameraMode = CameraMode.TRACKING
        locationComponent.renderMode = RenderMode.COMPASS
    }

    override fun onStart() { super.onStart(); mapView.onStart() }
    override fun onResume() { super.onResume(); mapView.onResume() }
    override fun onPause() { mapView.onPause(); super.onPause() }
    override fun onStop() { mapView.onStop(); super.onStop() }
    override fun onDestroy() { mapView.onDestroy(); super.onDestroy() }
    override fun onLowMemory() { super.onLowMemory(); mapView.onLowMemory() }
    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        mapView.onSaveInstanceState(outState)
    }
}
