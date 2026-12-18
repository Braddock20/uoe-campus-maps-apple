# Google Maps comparison — 2026-12-18

Comparison reference: [Google Maps main-campus view](https://www.google.com/maps/@0.5772,35.3056,16z)

Public Google Maps place references consulted:

- [Sogomo Market](https://www.google.com/maps/place/Sogomo+market/data=!4m7!3m6!1s0x1781058744c93af5:0x1fd19a905186bdf9!8m2!3d0.5853052!4d35.3084355)
- [Sogomo Supermarket](https://www.google.com/maps/place/Sogomo+Supermarket/data=!4m7!3m6!1s0x178105d4628d03c7:0x272776c6ea81d2f1!8m2!3d0.5857114!4d35.3073871)
- [Chemichemi Shopping Complex](https://www.google.com/maps/search/?api=1&query=Chemichemi+Shopping+Complex+Chepkoilel+Eldoret)
- [Gamers Lounge Chepkoilel](https://www.google.com/maps/search/?api=1&query=Gamers+Lounge+Chepkoilel+Eldoret)
- [Chepkoilel Hostels](https://www.google.com/maps/search/?api=1&query=Chepkoilel+Hostels+Eldoret)
- [Helena's Grocery](https://www.google.com/maps/search/?api=1&query=Helenas+Grocery+Chepkoilel+Eldoret)

The Google view visibly showed named campus and nearby features including University of Eldoret Main Campus, Chepkoilel University College, University Way, UoE Clinic/Dispensary, Students Center, Kerio Hall, Sports Pavilion, Fish Farm, Arboretum, Gate C, Sogomo Path, Sogomo Market, Chemichemi Shopping Complex, Gamers Lounge, Chepkoilel Hostels, and Helena's Grocery. The existing project already contained most campus names and 38 campus path features; the six missing nearby POIs were added to `public/data/pois.json`.

Important licensing note: Google Maps was used as a visual/public-place reference only. Google proprietary tiles, building polygons, screenshots, or copied geometry are not redistributed. New building/path geometry should come from the project's OSM and Esri World Imagery tracing workflow, with names marked as needing field verification where appropriate.

The refreshed OpenStreetMap harvest (36 official API chunks) was also checked for named transport/building/footway features. It supplied five named road geometries—Eldoret-Soy, Eldoret-Iten Road, Kitale-Cherangani Road, Barabara pili, and a duplicate Eldoret-Soy segment—which were merged into the existing road layer only when not already present. No additional named footway or named building geometry was present in the harvest, so no unsupported building names were invented.
