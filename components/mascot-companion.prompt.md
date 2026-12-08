# Companion character asset

Created with the built-in image-generation tool (not the CLI), using `public/mascot-full-body.png` and `public/mascot-chibi.png` as identity/style references. Neither existing character asset was replaced.

Final web asset: `public/mascot-companion-v2.webp` (384 × 480, transparent alpha, about 67 KB). The generated original remains in the tool's generated-images directory. Only resizing/encoding was used for the web asset; alpha was preserved.

## Final prompt

Use case: stylized-concept. Asset type: transparent full-body Japanese chibi website companion sprite. Image 1 is the original character identity reference; image 2 is an earlier chibi style reference, NOT a target to overwrite. Create a new polished, very cute 2.5-head-tall Japanese SD chibi version of this exact original silver-haired cat-eared mascot. Preserve her silver long hair with side braid and ahoge, fluffy silver cat ears with pink interiors, black crossed hair clips, heterochromia (viewer-left eye golden yellow, viewer-right eye raspberry red), black gothic oversized sweater, black pleated skirt, crimson ribbon accents, modest black collar with small silver ring and tiny cross-chain accessories, black chunky lace-up boots. Simplify tiny details for excellent readability at 140px tall. Friendly warm smile, one hand raised waving near cheek, the other resting by her side. Compact balanced standing pose facing viewer, entire silhouette including both complete boots, hair and ears comfortably inside frame, no cropping. Soft clean anime cel shading, crisp charcoal outlines, restrained silver-black-crimson palette. Wholesome fully clothed mascot, no suggestive posing. ONE character only, centered, transparent alpha background with no colored backdrop, no checkerboard artwork, no ground plane, no sticker border, no speech bubble, no letters, no watermark. Do not include UI. Deliver a genuinely transparent standalone sprite suitable for floating at a website corner.

## Interaction / accessibility

Greeting and touch responses are local preset lines, not an AI chat service. The catalog is requested only when the visitor asks for a recommendation. Signed-in continue-reading metadata comes from the private account bookshelf; guests keep browser-only progress. There is no external analytics, audio, WebGL or continuous animation. The widget hides during reading/modal navigation and can be disabled/restored in the control center; reduced-motion settings are respected.

## Expression variants (built-in image editing)

Reference: the generated base sprite `public/mascot-companion-v2.webp`. Each edit preserves the same character, silver hair, braid, black/red costume, heterochromia, drawing style, entire boots and real transparent alpha. One full-body sprite per file; no background, text, sheet or additional characters.

- `public/mascot-companion-happy.webp`: eyes closed in smiling arcs, cheerful smile, both hands raised like cat paws near cheeks.
- `public/mascot-companion-shy.webp`: open gold/red eyes, rosy blush, bashful smile, hands together at chest and slightly lowered ears.
- `public/mascot-companion-reading.webp`: gentle thoughtful smile, holding a small dark-red open book in both hands, looking toward the viewer.

All three outputs were resized/encoded to 384 × 480 WebP with alpha, about 61–62 KB each. Clicking the character cycles the four states; petting and recommending choose matching expressions. No timer or continuous sprite loop.
