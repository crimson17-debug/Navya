# Navya Made · Portfolio (3D)

A scroll-driven 3D night drive through a LiDAR point-cloud world, built with
Three.js (loaded from jsDelivr, so an internet connection is needed for the 3D).

## Run it locally
Open a terminal inside this folder, then:

    python -m http.server 8000      # open http://localhost:8000
    # or
    npx serve .

Use a local server (not double-clicking index.html) so the particle portrait works.

## Controls
- Scroll: drive the car · hold on the hero: rev the engine
- A or N (or the Autopilot button): autonomous mode drives the whole route
- P: perception mode (3D detection boxes) · T: night / day · M: engine sound
- Ctrl/⌘ K: command palette

## Add links (edit js/links.js only)
- GitHub: paste repo URLs; "View on GitHub" buttons appear automatically.
- Certificates: drop files into /certificates (names in certificates/README.md).

## Swap the photo
    python tools/crop_photo.py path/to/photo.jpg
