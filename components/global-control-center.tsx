"use client";
import { useEffect, useState } from "react";
import { ArrowUpRight, Bell, Moon, Palette, Settings2, Sun, X } from "lucide-react";
import Link from "next/link";
import { InboxBadge } from "@/components/inbox-center";
import { Button } from "@/components/ui/button";
import { AccountPanel } from "@/components/account-panel";
import { GlideSelect } from "@/components/orbit-micro-ui";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { MASCOT_ENABLED_KEY } from "@/lib/mascot-companion";
import { WallpaperControls } from "@/components/wallpaper-controls";

type ThemeMode = "system" | "light" | "dark";
type GlassMode = "liquid" | "frosted";
function applyTheme(mode: ThemeMode) { const dark = mode === "dark" || (mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches); document.documentElement.dataset.theme = dark ? "dark" : "light"; document.documentElement.style.colorScheme = dark ? "dark" : "light"; }

export function GlobalControlCenter() {
  const [theme, setTheme] = useState<ThemeMode>("system"); const [open, setOpen] = useState(false);
  const [glass, setGlass] = useState<GlassMode>("liquid");
  const [mascot, setMascot] = useState(true);
  useEffect(() => {
    const sync = () => { try { setMascot(localStorage.getItem(MASCOT_ENABLED_KEY) !== "false"); } catch { /* Optional storage. */ } };
    const frame = requestAnimationFrame(sync);
    window.addEventListener("comet:mascot-preference", sync);
    window.addEventListener("storage", sync);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("comet:mascot-preference", sync); window.removeEventListener("storage", sync); };
  }, []);
  const changeMascot = () => {
    setMascot(!mascot);
    try { localStorage.setItem(MASCOT_ENABLED_KEY, String(!mascot)); } catch { /* Optional storage. */ }
    window.dispatchEvent(new Event("comet:mascot-preference"));
  };
  useEffect(() => {
    let saved: GlassMode = "liquid";
    try { if (localStorage.getItem("suieikat-glass") === "frosted") saved = "frosted"; } catch { /* Storage is optional. */ }
    document.documentElement.dataset.glass = saved;
    const frame = requestAnimationFrame(() => setGlass(saved));
    window.dispatchEvent(new Event("glass-style-change"));
    return () => cancelAnimationFrame(frame);
  }, []);
  const changeGlass = (value: GlassMode) => {
    setGlass(value);
    document.documentElement.dataset.glass = value;
    try { localStorage.setItem("suieikat-glass", value); } catch { /* Keep current session usable. */ }
    window.dispatchEvent(new Event("glass-style-change"));
  };
  useEffect(() => {
    const readTheme = (): ThemeMode => {
      try { const value = localStorage.getItem("suieikat-theme"); return value === "light" || value === "dark" ? value : "system"; }
      catch { return "system"; }
    };
    const stored = readTheme();
    applyTheme(stored);
    const frame = requestAnimationFrame(() => { setTheme(stored); if (new URLSearchParams(location.search).get("account") === "1") setOpen(true); });
    const media = matchMedia("(prefers-color-scheme: dark)");
    const sync = () => { if (readTheme() === "system") applyTheme("system"); };
    media.addEventListener("change", sync);
    return () => { cancelAnimationFrame(frame); media.removeEventListener("change", sync); };
  }, []);
  const changeTheme = (value: ThemeMode) => { setTheme(value); try { localStorage.setItem("suieikat-theme", value); } catch { /* Keep the current session usable. */ } applyTheme(value); };
  return <Sheet open={open} onOpenChange={setOpen}>
    <SheetTrigger asChild><Button className="settings-button" size="icon" variant="outline" aria-label="打开控制中心"><Settings2 size={18} /></Button></SheetTrigger>
    <SheetContent className="settings-sheet" showCloseButton={false}>
      <SheetHeader className="settings-header"><div className="settings-heading-line"><div className="settings-symbol"><Palette size={19} /></div><small>YOUR LITTLE SPACE</small><SheetClose className="panel-close" aria-label="关闭控制中心"><X size={19}/></SheetClose></div><SheetTitle className="settings-title">账户与外观</SheetTitle><SheetDescription>把小站调整成你喜欢的样子。</SheetDescription></SheetHeader>
      <div className="settings-body">
        <Link className="settings-inbox-link" href="/notifications" onClick={() => setOpen(false)}><Bell size={20}/><span><strong>我的消息</strong><small>查看留言的新回复</small></span><InboxBadge/><ArrowUpRight size={16}/></Link>
        <div className="settings-section-label">外观偏好 <span>APPEARANCE</span></div>
        <div className="setting-row theme-setting"><div><label htmlFor="global-theme-select">显示模式</label><p>选择浅色、深色或跟随设备。</p></div><GlideSelect id="global-theme-select" label="显示模式" value={theme} onChange={value => changeTheme(value as ThemeMode)} options={[{value:"system",label:<><Palette /> 跟随系统</>},{value:"light",label:<><Sun /> 浅色</>},{value:"dark",label:<><Moon /> 深色</>}]} /></div>
        <div className="setting-row material-setting"><div><span>玻璃风格</span><p>柔和圆角，或硬朗直角。</p></div><div className="material-options" role="group" aria-label="玻璃风格"><button type="button" aria-pressed={glass === "liquid"} onClick={() => changeGlass("liquid")}><i className="material-rounded"/>圆角液态玻璃<small>LIQUID</small></button><button type="button" aria-pressed={glass === "frosted"} onClick={() => changeGlass("frosted")}><i/>直角毛玻璃<small>FROSTED</small></button></div></div>
        <div className="setting-row"><div><span>看板娘陪伴</span><p>轻量问候、荐书和续读入口。</p></div><button type="button" className="mascot-setting-toggle" role="switch" aria-label="看板娘陪伴" aria-checked={mascot} onClick={changeMascot}>{mascot ? "已开启" : "已隐藏"}</button></div>
        <WallpaperControls />
        <div className="settings-section-label">我的账户 <span>ACCOUNT</span></div>
        <AccountPanel onNavigate={() => setOpen(false)} />
      </div>
    </SheetContent>
  </Sheet>;
}
