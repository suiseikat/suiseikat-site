"use client";
import { useEffect, useState } from "react";
import { DEFAULT_WALLPAPER_APPEARANCE, parseWallpaperAppearance, WALLPAPER_APPEARANCE_KEY, WALLPAPER_PREFERENCE_KEY, WALLPAPER_PREFERENCE_EVENT, type WallpaperAppearance, type WallpaperPreference } from "@/lib/wallpaper";
export function WallpaperControls() {
  const [preference, setPreference] = useState<WallpaperPreference>("dynamic");
  const [appearance, setAppearance] = useState<WallpaperAppearance>(DEFAULT_WALLPAPER_APPEARANCE);
  useEffect(() => {
    const refresh = () => { try { setPreference(localStorage.getItem(WALLPAPER_PREFERENCE_KEY) === "static" ? "static" : "dynamic"); setAppearance(parseWallpaperAppearance(localStorage.getItem(WALLPAPER_APPEARANCE_KEY))); } catch { /* Optional storage. */ } };
    const frame = requestAnimationFrame(refresh);
    window.addEventListener(WALLPAPER_PREFERENCE_EVENT, refresh); window.addEventListener("storage", refresh);
    return () => { cancelAnimationFrame(frame); window.removeEventListener(WALLPAPER_PREFERENCE_EVENT, refresh); window.removeEventListener("storage", refresh); };
  }, []);
  const select = (value: WallpaperPreference) => {
    setPreference(value); try { localStorage.setItem(WALLPAPER_PREFERENCE_KEY, value); } catch { /* Optional storage. */ }
    window.dispatchEvent(new Event(WALLPAPER_PREFERENCE_EVENT));
  };
  const setVisual = (value: WallpaperAppearance) => {
    const safe = parseWallpaperAppearance(JSON.stringify(value));
    setAppearance(safe);
    try { localStorage.setItem(WALLPAPER_APPEARANCE_KEY, JSON.stringify(safe)); } catch { /* Optional storage. */ }
    window.dispatchEvent(new Event(WALLPAPER_PREFERENCE_EVENT));
  };
  return <div className="setting-row wallpaper-setting"><div><span>背景动效</span><p>首页与云书架：局部轻摆、鼠标景深。减少动态或省流量时自动静态。</p></div><div className="wallpaper-options" role="group" aria-label="背景动效"><button type="button" aria-pressed={preference === "dynamic"} onClick={() => select("dynamic")}>动态背景<small>轻风 · 景深</small></button><button type="button" aria-pressed={preference === "static"} onClick={() => select("static")}>静态原画<small>省电 · 无视差</small></button></div><div className="wallpaper-adjustments"><label><span>背景亮度 <output>{appearance.brightness}%</output></span><input type="range" min="50" max="120" value={appearance.brightness} onChange={event => setVisual({ ...appearance, brightness: Number(event.target.value) })} /></label><label><span>背景模糊 <output>{appearance.blur}px</output></span><input type="range" min="0" max="6" value={appearance.blur} onChange={event => setVisual({ ...appearance, blur: Number(event.target.value) })} /></label><button type="button" onClick={() => setVisual(DEFAULT_WALLPAPER_APPEARANCE)}>恢复背景外观</button></div></div>;
}
