"use client";
import { useLayoutEffect, useRef } from "react";
import { usePathname } from "next/navigation";

/** Navigation never waits for decoration; no blocking layer is left on history navigation. */
export function RouteTransition() {
  const pathname=usePathname();
  const previous=useRef(pathname);
  useLayoutEffect(()=>{
    try{sessionStorage.removeItem("suieikat-route-transition");}catch{/* optional storage */}
    delete document.documentElement.dataset.routeEnter;
    if(previous.current===pathname) return;
    previous.current=pathname;
    if(matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const main=document.querySelector("main");
    // Moving main temporarily changes the containing block for fixed wallpaper
    // and dialogs nested inside it.
    const animation = main?.animate(
      [{ opacity: .86 }, { opacity: 1 }],
      { duration: 200, easing: "ease-out" },
    );
    return ()=>animation?.cancel();
  },[pathname]);
  return null;
}
