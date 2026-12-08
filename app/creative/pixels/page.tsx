"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Crosshair, Download, Grid2X2, Hand, Minus, Paintbrush, Pipette, Plus, RefreshCw } from "lucide-react";
import { useCanvasBoard, type Camera } from "@/components/creative/use-canvas-board";
import { PIXEL_BATCH_SIZE, PIXEL_BOARD_SIZE as SIZE, walkPixelLine, type PixelPoint } from "@/lib/pixel-board";
import "../studio.css";
import "./pixels.css";

type Edit = PixelPoint & { color: string };
type Mode = "pan" | "paint" | "pick";
const PAPER = "#f1f2f4";

function swatch(hue: number, lightness: number) {
  const chroma = .72 * Math.min(lightness, 1 - lightness);
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    return Math.round(255 * (lightness - chroma * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
      .toString(16).padStart(2, "0");
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

const palette = [
  "#ffffff", "#d9dee7", "#a1a9b8", "#596274", "#263044", "#101724",
  ...[.78, .61, .44, .27].flatMap(lightness =>
    Array.from({ length: 12 }, (_, index) => swatch(index * 30, lightness))),
];

function cellAt(x: number, y: number): PixelPoint | null {
  return x >= 0 && x < SIZE && y >= 0 && y < SIZE ? { x: Math.floor(x), y: Math.floor(y) } : null;
}

function applyEdits(context: CanvasRenderingContext2D, edits: Iterable<Edit>) {
  for (const { x, y, color } of edits) {
    context.fillStyle = color;
    context.fillRect(x, y, 1, 1);
  }
}

export default function Pixels() {
  const surface = useRef<CanvasRenderingContext2D | null>(null);
  const pending = useRef(new Map<number, Edit>());
  const active = useRef(new Map<number, Edit>());
  const filled = useRef(new Set<number>());
  const saving = useRef(false);
  const paused = useRef(false);
  const syncInProgress = useRef(false);
  const saveTimer = useRef<number | null>(null);
  const revision = useRef(0);
  const syncedVersion = useRef<number | null>(null);
  const lastCell = useRef<PixelPoint | null>(null);
  const mounted = useRef(false);

  const [color, setColor] = useState("#F071A0");
  const [hex, setHex] = useState("#F071A0");
  const [mode, setMode] = useState<Mode>("pan");
  const [selected, setSelected] = useState<PixelPoint | null>(null);
  const [grid, setGrid] = useState(true);
  const [ready, setReady] = useState(false);
  const [canPaint, setCanPaint] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savedCount, setSavedCount] = useState(0);
  const [status, setStatus] = useState("正在连接公共画布…");
  const [saveError, setSaveError] = useState("");
  const [syncError, setSyncError] = useState(false);

  const choose = (value: string) => {
    const next = value.toUpperCase();
    setColor(next);
    setHex(next);
  };

  const draw = useCallback((ctx: CanvasRenderingContext2D, camera: Camera, width: number, height: number) => {
    ctx.fillStyle = "#101722";
    ctx.fillRect(0, 0, width, height);
    ctx.save();
    ctx.translate(camera.x, camera.y);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, SIZE, SIZE);
    if (surface.current) ctx.drawImage(surface.current.canvas, 0, 0);
    if (grid && camera.zoom >= 8) {
      const x0 = Math.max(0, Math.floor(-camera.x / camera.zoom));
      const y0 = Math.max(0, Math.floor(-camera.y / camera.zoom));
      const x1 = Math.min(SIZE, Math.ceil((width - camera.x) / camera.zoom));
      const y1 = Math.min(SIZE, Math.ceil((height - camera.y) / camera.zoom));
      ctx.beginPath();
      for (let x = x0; x <= x1; x++) { ctx.moveTo(x, y0); ctx.lineTo(x, y1); }
      for (let y = y0; y <= y1; y++) { ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
      ctx.strokeStyle = "#25334b28";
      ctx.lineWidth = 1 / camera.zoom;
      ctx.stroke();
    }
    const focus = lastCell.current ?? selected;
    if (focus && mode !== "pan") {
      ctx.strokeStyle = "#F071A0";
      ctx.lineWidth = 1.5 / camera.zoom;
      ctx.strokeRect(focus.x, focus.y, 1, 1);
    }
    ctx.restore();
  }, [grid, mode, selected]);

  const flush = useCallback(async () => {
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    if (saving.current || paused.current || !pending.current.size) return;
    saving.current = true;
    if (mounted.current) setBusy(true);
    try {
      while (pending.current.size) {
        const batch = new Map<number, Edit>();
        for (const [position, edit] of pending.current) {
          batch.set(position, edit);
          pending.current.delete(position);
          if (batch.size === PIXEL_BATCH_SIZE) break;
        }
        active.current = batch;
        const response = await fetch("/api/creative/pixels", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pixels: [...batch.values()] }),
          keepalive: true,
        });
        if (!response.ok) {
          const result = await response.json().catch(() => ({})) as { error?: string };
          throw new Error(result.error ?? "保存失败，请重试。");
        }
        for (const position of batch.keys()) filled.current.add(position);
        revision.current++;
        active.current.clear();
      }
      if (mounted.current) {
        setSavedCount(filled.current.size);
        setStatus("笔迹已保存");
      }
    } catch (error) {
      for (const [position, edit] of active.current) {
        if (!pending.current.has(position)) pending.current.set(position, edit);
      }
      active.current.clear();
      paused.current = true;
      if (mounted.current) {
        setSavedCount(filled.current.size);
        setSaveError(error instanceof Error && error.message !== "Failed to fetch"
          ? error.message : "暂时连不上服务器。笔迹还在当前画布上。");
      }
    } finally {
      saving.current = false;
      if (mounted.current) setBusy(false);
    }
  }, []);

  const { canvasRef, zoom, fit, zoomAt, redraw } = useCanvasBoard({
    width: SIZE, height: SIZE, minZoom: .12, maxZoom: 64, initialZoom: 12, draw,
    click(x, y) {
      const cell = cellAt(x, y);
      if (mode !== "pick" || !cell || !surface.current) return;
      const pixel = surface.current.getImageData(cell.x, cell.y, 1, 1).data;
      choose(`#${[pixel[0], pixel[1], pixel[2]].map(value => value.toString(16).padStart(2, "0")).join("")}`);
      setSelected(cell);
      setStatus("已吸取颜色。切回画笔即可绘制。");
    },
    stroke(x, y) {
      const cell = cellAt(x, y), context = surface.current;
      if (!cell) { lastCell.current = null; return; }
      if (!canPaint || !context) {
        if (ready && !canPaint) setStatus("登录后可用画笔参与绘制。");
        return;
      }
      const previous = lastCell.current;
      if (previous?.x === cell.x && previous.y === cell.y) return;
      context.fillStyle = color;
      walkPixelLine(previous ?? cell, cell, (px, py) => {
        pending.current.set(py * SIZE + px, { x: px, y: py, color });
        context.fillRect(px, py, 1, 1);
      });
      lastCell.current = cell;
      redraw();
      if (saveTimer.current === null && !saving.current && !paused.current) {
        saveTimer.current = window.setTimeout(() => void flush(), 70);
      }
    },
    strokeEnd() {
      if (lastCell.current) setSelected(lastCell.current);
      lastCell.current = null;
      void flush();
    },
  }, mode === "pick" ? "select" : mode);

  const reload = useCallback(async (signal?: AbortSignal) => {
    if (syncInProgress.current) return;
    syncInProgress.current = true;
    const startRevision = revision.current;
    try {
      let context: CanvasRenderingContext2D | null = null;
      let snapshotVersion: number | null = null;
      const positions = new Set<number>();
      let cursor = -1;
      for (;;) {
        const versionQuery = cursor === -1 && syncedVersion.current !== null
          ? `&version=${syncedVersion.current}` : "";
        const response = await fetch(`/api/creative/pixels?cursor=${cursor}${versionQuery}`, { cache: "no-store", signal });
        if (!response.ok) throw new Error();
        const data = await response.json() as
          | { unchanged: true; version: number; canPaint: boolean }
          | { unchanged?: false; pixels: { pos: number; color: string }[]; next: number | null; version: number; canPaint: boolean };
        if (signal?.aborted || !mounted.current) return;
        if (data.unchanged) {
          setCanPaint(data.canPaint);
          setSyncError(false);
          break;
        }
        if (!context) {
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = SIZE;
          context = canvas.getContext("2d");
          if (!context) throw new Error();
          context.fillStyle = PAPER;
          context.fillRect(0, 0, SIZE, SIZE);
          snapshotVersion = data.version;
        }
        for (const { pos, color: fill } of data.pixels) {
          positions.add(pos);
          context.fillStyle = fill;
          context.fillRect(pos % SIZE, Math.floor(pos / SIZE), 1, 1);
        }
        if (data.next !== null) { cursor = data.next; continue; }
        // Keep an older poll from replacing strokes saved while it was loading.
        if (revision.current === startRevision) {
          applyEdits(context, active.current.values());
          applyEdits(context, pending.current.values());
          surface.current = context;
          syncedVersion.current = snapshotVersion;
          filled.current = positions;
          setSavedCount(positions.size);
          redraw();
        }
        setReady(true);
        setCanPaint(data.canPaint);
        setSyncError(false);
        setStatus("公共画布已同步");
        break;
      }
    } catch {
      if (!signal?.aborted && mounted.current) setSyncError(true);
    } finally {
      syncInProgress.current = false;
    }
  }, [redraw]);

  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    const first = requestAnimationFrame(() => void reload(controller.signal));
    const sync = () => {
      if (!document.hidden && !saving.current && !pending.current.size) void reload(controller.signal);
    };
    const timer = window.setInterval(sync, 15_000);
    document.addEventListener("visibilitychange", sync);
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (pending.current.size || active.current.size) event.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      mounted.current = false;
      cancelAnimationFrame(first);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("beforeunload", beforeUnload);
      controller.abort();
      void flush();
    };
  }, [flush, reload]);

  const retry = () => {
    paused.current = false;
    setSaveError("");
    void flush();
  };

  const exportImage = () => {
    if (!surface.current) return;
    surface.current.canvas.toBlob(blob => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.download = "suisei-community-canvas.png";
      link.href = url;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  };

  const modeText = {
    pan: "拖动平移 · 滚轮或双指缩放",
    paint: "按住拖动连续绘制 · 滚轮或双指缩放",
    pick: "点击一个像素吸取颜色",
  };

  return <main className="studio-page pixel-page">
    <header className="studio-heading">
      <div>
        <Link href="/lab?section=creative">← 创意实验室</Link>
        <h1>共同画布</h1>
        <p>挑一种颜色，在共享画布上画点什么。</p>
      </div>
      <span className="studio-badge"><i /> 公共共享 · 连续绘制</span>
    </header>
    <div className="studio-layout">
      <section className="studio-workspace">
        <div className="studio-toolbar pixel-toolbar">
          <div className="studio-tool-group" role="group" aria-label="画布工具">
            <button className="studio-mode-button" title="拖动平移" aria-label="拖动缩放模式" aria-pressed={mode === "pan"} onClick={() => setMode("pan")}><Hand size={17} /><span>拖动</span></button>
            <button className="studio-mode-button" title="点击或拖动绘制" aria-label="画笔模式" aria-pressed={mode === "paint"} onClick={() => setMode("paint")}><Paintbrush size={17} /><span>画笔</span></button>
            <button title="吸取颜色" aria-label="吸取颜色" aria-pressed={mode === "pick"} onClick={() => setMode("pick")}><Pipette size={17} /></button>
            <button title="显示网格" aria-label="显示网格" aria-pressed={grid} onClick={() => setGrid(value => !value)}><Grid2X2 size={17} /></button>
          </div>
          <span>1024 × 1024</span>
          <button title="重新同步" aria-label="重新同步" onClick={() => void reload()}><RefreshCw size={16} /></button>
        </div>
        <div className={`studio-canvas-wrap pixel-mode-${mode}`}>
          <canvas tabIndex={0} ref={canvasRef} aria-label="可缩放的公共像素画布" />
          <div className="studio-zoom">
            <button aria-label="缩小" onClick={() => zoomAt(1 / 1.5)}><Minus size={17} /></button>
            <span>{Math.round(zoom * 100)}%</span>
            <button aria-label="放大" onClick={() => zoomAt(1.5)}><Plus size={17} /></button>
            <button aria-label="适应画布" onClick={fit}><Crosshair size={17} /></button>
          </div>
          <div className="studio-canvas-hint">{modeText[mode]}</div>
        </div>
        <footer className="studio-status">
          <span role="status">{saveError || (busy ? "正在保存笔迹…" : syncError ? "同步中断，当前画面已保留。" : status)}</span>
          {saveError
            ? <button className="studio-text-button" onClick={retry}>重试保存</button>
            : <span>{savedCount.toLocaleString()} 个已绘像素</span>}
        </footer>
      </section>
      <aside className="studio-inspector pixel-inspector">
        <section>
          <h2>调色台</h2>
          <div className="studio-color-picker">
            <input type="color" aria-label="自由选择任意颜色" value={color} onChange={event => choose(event.target.value)} />
            <label>HEX<input aria-label="十六进制颜色" value={hex} maxLength={7} onChange={event => {
              setHex(event.target.value);
              if (/^#[a-f0-9]{6}$/i.test(event.target.value)) setColor(event.target.value.toUpperCase());
            }} onBlur={() => setHex(color)} /></label>
          </div>
          <div className="studio-palette">
            {palette.map(value => <button key={value} style={{ background: value }} aria-label={`使用 ${value}`}
              aria-pressed={color.toLowerCase() === value} onClick={() => choose(value)} />)}
          </div>
        </section>
        <section>
          <h2>{selected ? `${selected.x} / ${selected.y}` : "画布操作"}</h2>
          <p>{modeText[mode]}。所有人都可以查看画布。</p>
          {ready && !canPaint && <Link className="studio-primary" href="/login">登录后参与绘制 ↗</Link>}
        </section>
        <section>
          <button className="studio-text-button" onClick={exportImage} disabled={!ready}><Download size={16} /> 导出 PNG</button>
        </section>
      </aside>
    </div>
  </main>;
}
