export const WALLPAPER_PREFERENCE_KEY = "suiseikat:wallpaper-motion";
export const WALLPAPER_PREFERENCE_EVENT = "comet:wallpaper-preference";
export const WALLPAPER_APPEARANCE_KEY = "suiseikat:wallpaper-appearance";
export type WallpaperAppearance = { brightness: number; blur: number };
export const DEFAULT_WALLPAPER_APPEARANCE: WallpaperAppearance = { brightness: 100, blur: 0 };
export function parseWallpaperAppearance(raw: string | null): WallpaperAppearance {
  try {
    const value = JSON.parse(raw || "null");
    const valid = (n: unknown, min: number, max: number, fallback: number) =>
      typeof n === "number" && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
    return { brightness: valid(value?.brightness, 50, 120, 100), blur: valid(value?.blur, 0, 6, 0) };
  } catch { return { ...DEFAULT_WALLPAPER_APPEARANCE }; }
}
export const WALLPAPER_POSTER = "/site-background-v2.webp";
export const WALLPAPER_DESKTOP = "/wallpapers/sakura-breeze-v1.webm";
export const WALLPAPER_MOBILE = "/wallpapers/sakura-breeze-v1-mobile.webm";
export type WallpaperPreference = "dynamic" | "static";
export function wallpaperPolicy(preference: WallpaperPreference, reduced: boolean, saveData: boolean, finePointer: boolean, narrow: boolean) {
  const motion = preference === "dynamic" && !reduced && !saveData;
  return { motion, parallax: motion && finePointer, source: narrow ? WALLPAPER_MOBILE : WALLPAPER_DESKTOP };
}
export function wallpaperParallax(clientX: number, clientY: number, width: number, height: number) {
  const x = Math.max(-1, Math.min(1, clientX / Math.max(1, width) * 2 - 1));
  const y = Math.max(-1, Math.min(1, clientY / Math.max(1, height) * 2 - 1));
  return { x: x * -8, y: y * -5, rotateX: y * .12, rotateY: x * -.16 };
}
/** Left heroine's face/upper-body anchor in the unchanged 16:9 illustration. */
export function wallpaperMobileFocus(width: number, height: number) {
  const imageWidth = Math.max(width, height * 16 / 9);
  const overflow = imageWidth - width;
  return overflow > 1 ? Math.max(0, Math.min(100, (imageWidth * .33 - width / 2) / overflow * 100)) : 50;
}
