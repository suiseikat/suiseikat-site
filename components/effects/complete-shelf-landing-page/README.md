# Complete Shelf integration

The user supplied the complete Working Volumes HTML and React frame source. The canonical document is preserved at `/landing-pages/complete-shelf-v2.html` without rebranding or shortening. Its SHA-256 is `28d75ab48722240c46363d412c6b03bf01a4307c218ec3287b16daa954187f58`.

The attachment advertises upstream SHA-256 `606f200fed8602c243f40a11c8c364f0e625c57f80e7c97dc76419da207f198e` and 900296 bytes, but the pasted export contains external image URLs instead of inline image payloads. It is 195388 bytes. We do not claim these different documents have the same hash.

`/api/novels/shelf` serves a derived same-origin full document. As requested in the October 22 revision, it retains the shelf layout, camera and room, but replaces inspection-ready models with lightweight closed-book meshes. No interior page textures, foil maps, deforming pages, or inspection transition are allocated for browsing. Three.js r165 and the original assets remain vendored with their hashes and MIT license. The canonical HTML stays unchanged and is not imported into the client JavaScript bundle.

The host maps sticky vertical scroll to `targetPosition`. Wheel/touch input inside the iframe is forwarded to the outer page. Selecting a book sends only its ID to the parent, which opens the very same `BookDialog` used by the third-screen catalog, including separate reading and download actions. It never enters the authored inspection or page-turn state. Only seven nearby models exist; ownership changes only when the nearest book changes. Pending cover loads are canceled on eviction. Rendering sleeps after settling, pauses off-screen/behind dialogs/in hidden tabs, and has a 2-million-pixel / 1.5-DPR ceiling. The iframe starts near the viewport; runtime errors or context loss unload it and expose accessible catalog buttons instead of repeatedly crashing. The wallpaper remains fixed, uses at most 24 distinct lazy optimized covers and pauses its animation while covered.

Only local website files are changed. No server deployment or GitHub push is part of this integration.

Verification: `node scripts/test-complete-shelf.mjs` plus isolated desktop/mobile browser QA.
