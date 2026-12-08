# Sakura Breeze v1

Source illustration: `/site-background-v2.webp`, unchanged.

An offline-authored cinemagraph, not a new AI-rendered scene or a Live2D model.
Smooth, finite-support deformation fields gently move hair ends, ribbons and
outer clothing edges. Central faces are pinned. Background landmarks and the
composition are retained. Each field uses integer-period sine harmonics, so
the motion repeats every eight seconds. The player has no audio track.

- Desktop: `sakura-breeze-v1.webm`, VP9, 1280 × 720, 24 fps, 8 seconds.
- Narrow screens: `sakura-breeze-v1-mobile.webm`, VP9, 768 × 432, 24 fps.
- `sakura-breeze-v1.json` records source/media hashes and measured file sizes.

The site retains the original full-resolution still image underneath the
video. It delays video loading until after initial paint, pauses behind modal
navigation and when the document is hidden, and releases the source when
disabled or unmounted. Reduced-motion and data-saving preferences use the
still image without downloading the movie. Unsupported/blocked playback also
falls back to the still image. Mouse parallax is bounded to 8 px horizontally,
5 px vertically and less than 0.2 degrees; there is no continuous JS render loop.

Integration: homepage and `/bookshelf` only. The novel cover wall, section-card
artwork and users' custom profile backgrounds are unchanged.

Narrow portrait screens center the LEFT heroine's face/upper body, using the
same responsive focal point for the still image and movie. The cover-crop
position is recalculated from actual viewport dimensions instead of assuming
that the midpoint of the full two-person illustration is the subject.
