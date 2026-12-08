"use client";

import Image from "next/image";
import { Download, ExternalLink, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { previewFormat, type WordBlock } from "@/lib/drive-preview-types";

type Preview = { kind: "pdf"; src: string } | { kind: "image"; src: string } | { kind: "word"; blocks: WordBlock[] };

export function DrivePreview({ name, baseUrl, onClose }: { name: string; baseUrl: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState("");
  const format = previewFormat(name);
  const source = baseUrl + "/preview";

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    let blob: string | undefined;

    async function load() {
      try {
        if (!format) throw new Error("此格式暂不支持在线预览。");
        const response = await fetch(source, { method: format === "pdf" ? "HEAD" : "GET", cache: "no-store", signal: abort.signal });
        if (!response.ok) {
          const data = await response.json().catch(() => null) as { error?: string } | null;
          throw new Error(data?.error || "无法打开此文件，请重试或下载后查看。");
        }
        if (format === "pdf") {
          if (navigator.pdfViewerEnabled === false) throw new Error("当前浏览器未启用页内 PDF 阅读，可以尝试在新标签页打开。");
          if (!abort.signal.aborted) setPreview({ kind: "pdf", src: source });
        } else if (format === "image") {
          const bytes = await response.blob();
          if (abort.signal.aborted) return;
          blob = URL.createObjectURL(bytes);
          setPreview({ kind: "image", src: blob });
        } else {
          const { blocks } = await response.json() as { blocks: WordBlock[] };
          if (!abort.signal.aborted) setPreview({ kind: "word", blocks });
        }
      } catch (err) {
        if (!abort.signal.aborted) setError(err instanceof Error ? err.message : "无法预览此文件。");
      }
    }

    void load();
    return () => {
      abort.abort();
      if (blob) URL.revokeObjectURL(blob);
    };
  }, [format, source]);

  return <dialog className="drive-dialog drive-preview" ref={dialog} aria-labelledby="drive-preview-title" onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className="drive-preview-header">
      <h2 id="drive-preview-title" title={name}>{name}</h2>
      <div>
        {format === "pdf" && <a href={source} target="_blank" rel="noopener noreferrer" aria-label="在新标签页打开 PDF" title="在新标签页打开"><ExternalLink size={17}/><span>新标签页</span></a>}
        <a href={baseUrl + "/download"} aria-label="下载原文件" title="下载原文件"><Download size={17}/><span>下载</span></a>
        <button onClick={onClose} aria-label="关闭预览" title="关闭预览"><X size={20}/></button>
      </div>
    </header>
    <div className={`drive-preview-content${preview?.kind === "word" ? " drive-word-preview" : ""}`} aria-busy={!preview && !error}>
      {error ? <p role="alert">{error}</p>
      : !preview ? <p role="status">正在打开预览…</p>
      : preview.kind === "image" ? <Image unoptimized src={preview.src} width={1920} height={1920} alt={name} onError={() => setError("无法显示这张图片。")}/>
      : preview.kind === "pdf" ? <iframe src={preview.src} title={name} />
      : <article aria-label="Word 文档正文">
        {preview.blocks.some(block => block.kind === "table" || block.text.trim()) ? preview.blocks.map((block, index) => {
          if (block.kind === "heading") return <h3 key={index}>{block.text}</h3>;
          if (block.kind === "list") return <ul key={index}><li>{block.text}</li></ul>;
          if (block.kind === "table") return <div className="drive-word-table" key={index}>
            <table><tbody>{block.rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody></table>
          </div>;
          return <p key={index}>{block.text || "\u00a0"}</p>;
        }) : <p>这份文档没有可在线显示的正文。</p>}
      </article>}
    </div>
    {format === "word" && <footer className="drive-preview-note">预览显示正文、标题和基本表格。原文件保留完整排版和图片。</footer>}
  </dialog>;
}
