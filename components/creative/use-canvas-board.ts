"use client";
import { useCallback, useEffect, useRef, useState } from "react";
export type Camera={x:number;y:number;zoom:number};
export type BoardScene={width:number;height:number;minZoom:number;maxZoom:number;draw:(ctx:CanvasRenderingContext2D,camera:Camera,w:number,h:number)=>void;initialZoom?:number;initialCenter?:{x:number;y:number};animate?:boolean;bounds?:{x:number;y:number;width:number;height:number};click?:(x:number,y:number)=>void;hover?:(x:number,y:number)=>void;leave?:()=>void;stroke?:(x:number,y:number)=>void;strokeEnd?:()=>void};
export function useCanvasBoard(scene:BoardScene, mode:"pan"|"select"|"paint"="select") {
  const canvasRef=useRef<HTMLCanvasElement>(null), camera=useRef<Camera>({x:0,y:0,zoom:1}), size=useRef({w:0,h:0}), latest=useRef(scene), modeRef=useRef(mode), frame=useRef(0), fitted=useRef(false);
  const [zoom,setZoom]=useState(1);
  useEffect(()=>{latest.current=scene;modeRef.current=mode;});
  const redraw=useCallback(()=>{if(frame.current)return;frame.current=requestAnimationFrame(()=>{frame.current=0;const canvas=canvasRef.current;if(!canvas)return;const ctx=canvas.getContext("2d");if(!ctx)return;const dpr=Math.min(devicePixelRatio||1,2);ctx.setTransform(dpr,0,0,dpr,0,0);latest.current.draw(ctx,camera.current,size.current.w,size.current.h);});},[]);
  const fit=useCallback(()=>{const {w,h}=size.current,s=latest.current,b=s.bounds??{x:0,y:0,width:s.width,height:s.height};const z=Math.max(s.minZoom,Math.min(s.maxZoom,Math.min((w-48)/b.width,(h-48)/b.height)));camera.current={x:(w-b.width*z)/2-b.x*z,y:(h-b.height*z)/2-b.y*z,zoom:z};setZoom(z);redraw();},[redraw]);
  const zoomAt=useCallback((factor:number,px?:number,py?:number)=>{const c=camera.current,s=latest.current;const z=Math.max(s.minZoom,Math.min(s.maxZoom,c.zoom*factor)),x=px??size.current.w/2,y=py??size.current.h/2;camera.current={x:x-(x-c.x)*z/c.zoom,y:y-(y-c.y)*z/c.zoom,zoom:z};setZoom(z);redraw();},[redraw]);
  const focusAt=useCallback((x:number,y:number,requestedZoom?:number)=>{const z=Math.max(latest.current.minZoom,Math.min(latest.current.maxZoom,requestedZoom??camera.current.zoom));camera.current={x:size.current.w/2-x*z,y:size.current.h/2-y*z,zoom:z};setZoom(z);redraw();},[redraw]);
  useEffect(()=>{const canvas=canvasRef.current;if(!canvas)return;const observer=new ResizeObserver(()=>{const box=canvas.getBoundingClientRect();size.current={w:box.width,h:box.height};const dpr=Math.min(devicePixelRatio||1,2);canvas.width=Math.round(box.width*dpr);canvas.height=Math.round(box.height*dpr);if(!fitted.current&&box.width>0){fitted.current=true;const z=latest.current.initialZoom;if(z){const center=latest.current.initialCenter??{x:latest.current.width/2,y:latest.current.height/2};camera.current={x:box.width/2-center.x*z,y:box.height/2-center.y*z,zoom:z};setZoom(z);redraw();}else fit();}else redraw();});observer.observe(canvas);
    type Point = { x: number; y: number };
    const points = new Map<number, Point>();
    let start: (Point & { cx: number; cy: number; pan: boolean; paint: boolean; drawing: boolean }) | null = null;
    let distance = 0;
    let midpoint: Point | null = null;
    const pos = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      return { x: event.clientX - box.left, y: event.clientY - box.top };
    };
    const boardPoint = ({ x, y }: Point): [number, number] => {
      const c = camera.current;
      return [(x - c.x) / c.zoom, (y - c.y) / c.zoom];
    };
    const endStroke = () => {
      if (!start?.drawing) return;
      start.drawing = false;
      latest.current.strokeEnd?.();
    };
    const pinch = () => {
      const [a, b] = points.values();
      return { distance: Math.hypot(a.x - b.x, a.y - b.y), center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    };
    const down = (event: PointerEvent) => {
      if (event.button > 2) return;
      event.preventDefault();
      canvas.focus({ preventScroll: true });
      canvas.setPointerCapture(event.pointerId);
      const point = pos(event);
      points.set(event.pointerId, point);
      if (points.size >= 2) {
        endStroke();
        start = null;
        const gesture = pinch();
        distance = gesture.distance;
        midpoint = gesture.center;
        return;
      }
      const pan = modeRef.current === "pan" || event.button !== 0 || event.altKey;
      const paint = !pan && modeRef.current === "paint";
      // A touch starts only after movement or release, so placing a second
      // finger for a pinch doesn't paint the first point.
      const drawing = paint && event.pointerType !== "touch";
      start = { ...point, cx: camera.current.x, cy: camera.current.y, pan, paint, drawing };
      if (drawing) latest.current.stroke?.(...boardPoint(point));
    };
    const move = (event: PointerEvent) => {
      const point = pos(event);
      if (!points.has(event.pointerId)) {
        if (!points.size) latest.current.hover?.(...boardPoint(point));
        return;
      }
      points.set(event.pointerId, point);
      if (points.size >= 2) {
        const gesture = pinch();
        if (distance > 0 && gesture.distance > 0 && midpoint) {
          zoomAt(gesture.distance / distance, midpoint.x, midpoint.y);
          camera.current.x += gesture.center.x - midpoint.x;
          camera.current.y += gesture.center.y - midpoint.y;
          redraw();
        }
        distance = gesture.distance;
        midpoint = gesture.center;
        return;
      }
      if (!start) return;
      const moved = Math.hypot(point.x - start.x, point.y - start.y) > 6;
      if (start.paint) {
        if (!start.drawing && !moved) return;
        if (!start.drawing) {
          start.drawing = true;
          latest.current.stroke?.(...boardPoint(start));
        }
        latest.current.stroke?.(...boardPoint(point));
      } else if (start.pan || moved) {
        start.pan = true;
        camera.current.x = start.cx + point.x - start.x;
        camera.current.y = start.cy + point.y - start.y;
        redraw();
      }
    };
    const up = (event: PointerEvent) => {
      if (!points.delete(event.pointerId)) return;
      if (start && !start.pan && event.type === "pointerup") {
        const point = boardPoint(pos(event));
        if (start.paint) {
          start.drawing = true;
          latest.current.stroke?.(...point);
        } else {
          latest.current.click?.(...point);
        }
      }
      endStroke();
      start = null;
      if (points.size === 1) {
        const remaining = points.values().next().value!;
        start = { ...remaining, cx: camera.current.x, cy: camera.current.y, pan: true, paint: false, drawing: false };
      } else if (points.size >= 2) {
        const gesture = pinch();
        distance = gesture.distance;
        midpoint = gesture.center;
      }
    };
    const wheel=(e:WheelEvent)=>{e.preventDefault();const b=canvas.getBoundingClientRect();zoomAt(Math.exp(-e.deltaY*.0015),e.clientX-b.left,e.clientY-b.top);};
    const key=(e:KeyboardEvent)=>{if(e.key==="+"||e.key==="="){e.preventDefault();zoomAt(1.3);}else if(e.key==="-"){e.preventDefault();zoomAt(1/1.3);}else if(e.key==="0"){e.preventDefault();fit();}else if(["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key)){e.preventDefault();camera.current.x+=e.key==="ArrowLeft"?40:e.key==="ArrowRight"?-40:0;camera.current.y+=e.key==="ArrowUp"?40:e.key==="ArrowDown"?-40:0;redraw();}};
    const leave=()=>latest.current.leave?.();const context=(e:Event)=>e.preventDefault();canvas.addEventListener("keydown",key);canvas.addEventListener("pointerdown",down);canvas.addEventListener("pointermove",move);canvas.addEventListener("pointerleave",leave);canvas.addEventListener("pointerup",up);canvas.addEventListener("pointercancel",up);canvas.addEventListener("lostpointercapture",up);canvas.addEventListener("wheel",wheel,{passive:false});canvas.addEventListener("contextmenu",context);
    return()=>{observer.disconnect();cancelAnimationFrame(frame.current);frame.current=0;canvas.removeEventListener("keydown",key);canvas.removeEventListener("pointerdown",down);canvas.removeEventListener("pointermove",move);canvas.removeEventListener("pointerleave",leave);canvas.removeEventListener("pointerup",up);canvas.removeEventListener("pointercancel",up);canvas.removeEventListener("lostpointercapture",up);canvas.removeEventListener("wheel",wheel);canvas.removeEventListener("contextmenu",context);};
  },[fit,redraw,zoomAt]);
  useEffect(()=>{if(!scene.animate)return;const canvas=canvasRef.current;if(!canvas)return;const reduced=matchMedia("(prefers-reduced-motion: reduce)");let loop=0,visible=true,last=0;const stop=()=>{cancelAnimationFrame(loop);loop=0;};const tick=(time:number)=>{loop=0;if(document.hidden||!visible||reduced.matches)return;if(time-last>=32){last=time;redraw();}loop=requestAnimationFrame(tick);};const sync=()=>{stop();if(!document.hidden&&visible&&!reduced.matches)loop=requestAnimationFrame(tick);};const observer=new IntersectionObserver(entries=>{visible=entries[0]?.isIntersecting??false;sync();});observer.observe(canvas);document.addEventListener("visibilitychange",sync);reduced.addEventListener("change",sync);sync();return()=>{stop();observer.disconnect();document.removeEventListener("visibilitychange",sync);reduced.removeEventListener("change",sync);};},[scene.animate,redraw]);
  useEffect(()=>{redraw();},[scene,redraw]);
  return {canvasRef,zoom,fit,zoomAt,focusAt,redraw};
}
