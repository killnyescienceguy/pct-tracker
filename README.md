# PCT tracker

A simple page that shows family where the hiker is on the Pacific Crest Trail, built from a Garmin inReach MapShare feed.

- `docs/` is the website (GitHub Pages serves this folder). `docs/data/track.json` is what the page shows.
- `pipeline/update.js` runs every 15 minutes (see `.github/workflows/update.yml`). It asks Garmin for new points, keeps every point in `data/points.json`, and rewrites `docs/data/track.json`.
- `pipeline/lib.js` does the work: reads Garmin's feed, matches each point to a trail mile, and adds up each day.
- `pipeline/simulate.js` makes the made-up demo hike. `pipeline/build_demo.js out.html` packs the page into one file.
- `pipeline/prepare.js` rebuilt the trail, town list and plan snapshot from the trip planner (run once; rerun if the plan changes).

## Going live

1. In `config.json`, set `mapshareName` to the name at the end of your MapShare address (share.garmin.com/NAME) and set `demo` to `false`.
2. If the MapShare page has a password, add it as a repository secret named `MAPSHARE_PASSWORD`.
3. `delayHours` in `config.json` hides the most recent hours of location from the page, if you want that.

Trail data: Halfmile Project (2015), free for personal use. Maps: OpenStreetMap contributors, OpenTopoMap.
