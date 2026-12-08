"use client";

import Link from "next/link";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { ArrowUp, Check, ChevronRight, CloudUpload, Download, Eye, File, Folder, FolderInput, FolderOpen, FolderPlus, Globe, House, ImageIcon, LayoutGrid, Link2, List, Pencil, Search, Settings2, ShieldCheck, Trash2, X } from "lucide-react";
import { previewFormat } from "@/lib/drive-preview-types";
import { notify } from "@/lib/notifications";
import { DrivePreview } from "./drive-preview";
import { droppedFiles, pickedFiles, type UploadSelection } from "./drive-upload-selection";
import "./drive.css";

type Scope = "private" | "public";
type Crumb = { id: string; name: string };
type FolderEntry = Crumb & { created: string; editable: boolean; public?: boolean; linked?: boolean; hasCover?: boolean };
type Entry = FolderEntry & { size: number; shareUrl?: string | null; expires?: number | null; uploader?: string };
type Item = (FolderEntry & { kind: "folder" }) | (Entry & { kind: "file" });
type Listing = { allowed: boolean; admin?: boolean; canOrganize?: boolean; coverEditable?: boolean; hasCover?: boolean; path?: Crumb[]; folders?: FolderEntry[]; files?: Entry[]; totals?: { count: number; bytes: number }; more?: boolean };
type FolderDialog = { kind: "create" } | { kind: "move"; items: Item[]; source: string | null } | { kind: "rename" | "delete"; item: FolderEntry } | { kind: "publish"; items: Item[]; enabled: boolean };
type Member = { id: string; username: string; role?: string; disabled?: boolean };
type Task = { key: string; file: globalThis.File; progress: number; status: string; rate?: number };
function formatSize(bytes: number) { if (!bytes) return "0 B"; const index = Math.min(4, Math.floor(Math.log(bytes) / Math.log(1024))); return `${(bytes / 1024 ** index).toFixed(index ? 1 : 0)} ${["B", "KB", "MB", "GB", "TB"][index]}`; }
async function api<T = { ok: boolean }>(url: string, options?: RequestInit) {
  const response = await fetch(url, { cache: "no-store", ...options });
  const data = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || (response.status === 401 ? "请先登录。" : "网络请求失败，请重试。"));
  return data;
}
const json = (body: unknown, method = "POST"): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const endpoints = { private: "/api/drive", public: "/api/drive/public" };
const driveTitles = { private: "我的网盘", public: "全站共享网盘" };
const dragType = "application/x-suiseikat-drive-items";

function useListing(scope: Scope, folder: string | null, page: number, query = "", revision = 0, foldersOnly = false) {
  const params = new URLSearchParams({ page: String(page), q: query });
  if (folder) params.set("folder", folder);
  if (foldersOnly) params.set("folders", "1");
  const url = `${endpoints[scope]}?${params}`;
  const [result, setResult] = useState<{ url: string; revision: number; listing?: Listing; error?: string; status?: number }>();
  useEffect(() => {
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(url, { signal: abort.signal, cache: "no-store" });
        const data = await response.json() as Listing & { error?: string };
        if (!abort.signal.aborted) setResult(response.ok ? { url, revision, listing: data } : { url, revision, status: response.status, error: data.error || "无法打开目录。" });
      } catch {
        if (!abort.signal.aborted) setResult({ url, revision, error: "无法连接网盘，请重试。" });
      }
    }, query ? 170 : 0);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [url, query, revision]);
  const current = result?.url === url ? result : undefined;
  return { listing: current?.listing, error: current?.error, status: current?.status, loading: current?.revision !== revision };
}

export function DriveExplorer({ scope }: { scope: Scope }) {
  const folder = useSearchParams().get("folder") || null;
  const shared = scope === "public";
  const [query, setQuery] = useState(""), [page, setPage] = useState(0), [revision, refresh] = useState(0);
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [lastFolder, setLastFolder] = useState(folder);
  const [folderDialog, setFolderDialog] = useState<FolderDialog | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]), [uploading, setUploading] = useState(false), [dragging, setDragging] = useState(false);
  const [dialog, setDialog] = useState<{ kind: "share" | "rename" | "delete"; file: Entry } | null>(null), [name, setName] = useState(""), [days, setDays] = useState("7"), [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Entry | null>(null);
  const [dragItems, setDragItems] = useState<Item[]>([]);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);
  const [pendingUpload, setPendingUpload] = useState<{ selection: UploadSelection; start: string | null } | null>(null);
  const [readingUpload, setReadingUpload] = useState(false);
  const [grid, setGrid] = useState(false);
  const [manage, setManage] = useState(false);
  const input = useRef<HTMLInputElement>(null), modal = useRef<HTMLDialogElement>(null), controller = useRef<AbortController | null>(null), uploadLock = useRef(false);
  const folderInput = useRef<HTMLInputElement>(null);
  const uploadPicker = useRef<HTMLDetailsElement>(null);
  const anchor = useRef<string | null>(null);
  const taskSequence = useRef(0);
  const reload = useCallback(() => refresh(v => v + 1), []);
  const { listing, error, status, loading } = useListing(scope, folder, page, query, revision);
  if (lastFolder !== folder) {
    setLastFolder(folder); setQuery(""); setPage(0); setSelection(new Set());
  }
  const items: Item[] = [
    ...(listing?.folders ?? []).map(item => ({ ...item, kind: "folder" as const })),
    ...(listing?.files ?? []).map(item => ({ ...item, kind: "file" as const })),
  ];
  const editable = items.filter(item => item.editable);
  const selected = editable.filter(item => selection.has(item.id));
  const single = selected.length === 1 ? selected[0] : null;

  function openFolder(id: string | null) {
    if (id === folder) return;
    anchor.current = null;
    window.history.pushState(null, "", `${shared ? "/drive/public" : "/drive"}${id ? `?folder=${encodeURIComponent(id)}` : ""}`);
  }

  function changePage(next: number) { setPage(next); setSelection(new Set()); anchor.current = null; }
  const folderUrl = (id: string, action: "download" | "cover") => "/api/drive/folders/" + id + "/" + action + "?scope=" + scope;

  function startDrag(event: DragEvent, item: Item) {
    if (!item.editable || moving) { event.preventDefault(); return; }
    event.dataTransfer.setData(dragType, "1");
    event.dataTransfer.effectAllowed = "move";
    setDragItems(selection.has(item.id) ? selected : [item]);
  }

  function endDrag() { setDragItems([]); setDropTarget(null); }

  function folderDrop(id: string | null) {
    const key = id ?? "";
    const accept = (event: DragEvent) => !moving && id !== folder && dragItems.length > 0 &&
      event.dataTransfer.types.includes(dragType) && !dragItems.some(item => item.id === id);
    return {
      "data-drop-target": dropTarget === key || undefined,
      onDragOver: (event: DragEvent) => {
        if (!accept(event)) return;
        event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = "move"; setDropTarget(key);
      },
      onDragLeave: (event: DragEvent) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDropTarget(current => current === key ? null : current);
      },
      onDrop: async (event: DragEvent) => {
        if (!accept(event)) return;
        event.preventDefault(); event.stopPropagation();
        const items = dragItems.map(({ id, kind }) => ({ id, kind }));
        endDrag(); setMoving(true);
        try {
          const data = await api<{ moved: number }>("/api/drive/folders", json({ scope, action: "move", parent: id, items }));
          changePage(0); reload(); notify(`已移动 ${data.moved} 项`, "success");
        } catch (err) { notify((err as Error).message, "error"); }
        finally { setMoving(false); }
      },
    };
  }

  async function setFolderCover(file: string | null) {
    if (!folder || !listing?.coverEditable || coverBusy) return;
    setCoverBusy(true);
    try {
      await api("/api/drive/folders", json({ scope, action: "cover", id: folder, file }));
      reload(); notify(file ? "已设置文件夹封面" : "已移除封面", "success");
    } catch (err) { notify((err as Error).message, "error"); }
    finally { setCoverBusy(false); }
  }
  function toggle(item: Item, range: boolean) {
    const start = editable.findIndex(entry => entry.id === anchor.current);
    const end = editable.findIndex(entry => entry.id === item.id);
    if (!item.editable) return;
    if (!range || start < 0) anchor.current = item.id;
    setSelection(old => {
      const next = new Set(old);
      if (range && start >= 0) {
        editable.slice(Math.min(start, end), Math.max(start, end) + 1).forEach(entry => next.add(entry.id));
      } else if (!next.delete(item.id)) next.add(item.id);
      return next;
    });
  }
  useEffect(() => { if (dialog) modal.current?.showModal(); else modal.current?.close(); }, [dialog]);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (!uploading) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn);
  }, [uploading]);

  function queueUpload(selection: UploadSelection) {
    if (uploadLock.current || (!selection.files.length && !selection.emptyDirectories.length)) return;
    setPendingUpload({ selection, start: folder });
  }

  async function upload({ files, emptyDirectories }: UploadSelection, destination: string | null) {
    if ((!files.length && !emptyDirectories.length) || uploadLock.current) return;
    uploadLock.current = true; setUploading(true);
    const jobs = files.map(job => ({ ...job, key: String(++taskSequence.current), progress: 0, status: "等待上传" }));
    setTasks(jobs);
    const abort = new AbortController(); controller.current = abort;
    for (const directories of emptyDirectories) {
      if (abort.signal.aborted) break;
      try {
        await api("/api/drive/folders", { ...json({ scope, action: "upload-directory", parent: destination, directories }), signal: abort.signal });
      } catch (err) { if (!abort.signal.aborted) notify((err as Error).message, "error"); }
    }
    for (const job of jobs) {
      if (abort.signal.aborted) break;
      let id = "";
      const update = (patch: Partial<Task>) => setTasks(list => list.map(t => t.key === job.key ? { ...t, ...patch } : t));
      try {
        update({ status: "正在上传" });
        const start = await api<{id:string;chunkBytes:number}>("/api/drive", { ...json({ name: job.file.name, size: job.file.size, folder: destination, directories: job.directories, scope }), signal: abort.signal });
        id = start.id; let offset = 0; const started = performance.now();
        while (offset < job.file.size) {
          const chunk = job.file.slice(offset, offset + start.chunkBytes);
          let next = offset;
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              const response = await fetch(`/api/drive/files/${id}?offset=${offset}`, { method: "PUT", body: chunk, signal: abort.signal });
              const result = await response.json() as { offset: number; error?: string };
              if (!response.ok) throw new Error(result.error || "上传中断。");
              if (!Number.isSafeInteger(result.offset) || result.offset <= offset || result.offset > job.file.size) throw new Error("上传进度无效。");
              next = result.offset; break;
            } catch (err) { if (abort.signal.aborted || attempt === 2) throw err; await new Promise(resolve => setTimeout(resolve, 800 * (attempt + 1))); }
          }
          offset = next; update({ progress: Math.round(offset / job.file.size * 100), rate: offset / Math.max(.001, (performance.now() - started) / 1000) });
        }
        await api(`/api/drive/files/${id}`, { ...json({ action: "complete" }, "PATCH"), signal: abort.signal });
        id = ""; update({ progress: 100, status: "已完成" }); reload();
      } catch (err) {
        update({ status: abort.signal.aborted ? "已取消" : (err as Error).message });
        if (id) await api(`/api/drive/files/${id}`, { method: "DELETE" }).catch(() => {});
      }
    }
    setTasks(list => list.map(t => t.status === "等待上传" ? { ...t, status: "已取消" } : t));
    uploadLock.current = false; setUploading(false); controller.current = null;
    if (input.current) input.current.value = "";
    if (folderInput.current) folderInput.current.value = "";
    reload();
  }

  async function action(body?: unknown) {
    if (!dialog || busy) return;
    setBusy(true);
    try {
      const url = shared ? "/api/drive/folders" : `/api/drive/files/${dialog.file.id}`;
      const options = shared ? json({ scope, action: "rename-file", id: dialog.file.id, name })
        : dialog.kind === "delete" ? { method: "DELETE" } : json(body, "PATCH");
      const result = await api<{file:Entry}>(url, options);
      if (dialog.kind === "share") { setDialog({ kind: "share", file: result.file }); notify(body && (body as {action:string}).action === "unshare" ? "分享已取消" : "分享链接已生成", "success"); }
      else { setDialog(null); if (dialog.kind === "delete") changePage(0); notify(dialog.kind === "delete" ? "文件已删除" : "文件名已更新", "success"); }
      reload();
    } catch (err) { notify((err as Error).message, "error"); } finally { setBusy(false); }
  }
  const path = listing?.path ?? [];
  const canUpload = listing?.canOrganize;
  const title = driveTitles[scope];

  function editSelected(kind: "rename" | "delete") {
    if (!single) return;
    if (single.kind === "folder") setFolderDialog({ kind, item: single });
    else { setName(single.name); setDialog({ kind, file: single }); }
  }

  function changeQuery(value: string) { setQuery(value); changePage(0); }

  return <main className="file-drive drive-workspace">
    <div className="fixed-site-background" />
    <header className="drive-header drive-explorer-header">
      <Link href="/lab">← 实验室</Link>
      <div>
        <h1>{title}</h1>
        <nav className="drive-switcher" aria-label="网盘类型">
          <Link href="/drive" aria-current={!shared ? "page" : undefined}><FolderOpen size={17}/>我的网盘</Link>
          <Link href="/drive/public" aria-current={shared ? "page" : undefined}><Globe size={17}/>全站共享</Link>
        </nav>
      </div>
    </header>
    {status === 401 ? <section className="drive-empty"><ShieldCheck/><h2>登录后打开网盘</h2><p>网盘由管理员按账号授权。</p><Link className="drive-primary" href="/login">前往登录</Link></section>
    : error ? <section className="drive-empty" role="alert"><p>{error}</p><button onClick={() => status === 404 && folder ? openFolder(null) : reload()}>{status === 404 && folder ? "返回根目录" : "重新加载"}</button></section>
    : !listing && !folder && !query && !page && revision === 0 ? <p className="drive-status" role="status">正在打开网盘…</p>
    : listing?.allowed === false ? <section className="drive-empty"><ShieldCheck/><h2>网盘权限尚未开通</h2><p>请联系管理员开通，或前往全站共享网盘下载公开文件。</p></section>
    : <>
      {manage && !shared ? <><div className="drive-toolbar"><button onClick={() => setManage(false)}><ArrowUp size={17}/>返回文件</button></div><AccessManager/></>
      : <section className={"drive-library drive-explorer" + (dragging ? " is-dragging" : "")} aria-label={title} aria-busy={loading}
          onDragOver={event => { if (canUpload && !uploading && !readingUpload && event.dataTransfer.types.includes("Files")) { event.preventDefault(); setDragging(true); } }}
          onDragLeave={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false); }}
          onDrop={event => {
            if (!canUpload || !event.dataTransfer.types.includes("Files")) return;
            event.preventDefault(); setDragging(false);
            if (uploading || readingUpload) return;
            setReadingUpload(true);
            void droppedFiles(event.dataTransfer).then(queueUpload)
              .catch(() => notify("无法读取所拖入的文件或文件夹。", "error"))
              .finally(() => setReadingUpload(false));
          }}
          onKeyDown={event => {
            if (!editable.length || event.target instanceof HTMLInputElement && event.target.type !== "checkbox") return;
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
              event.preventDefault(); setSelection(new Set(editable.map(item => item.id)));
            } else if (event.key === "Escape") setSelection(new Set());
          }}>
        <div className="drive-command-bar">
          <div className="drive-commands">
            {listing?.canOrganize && <button onClick={() => setFolderDialog({ kind: "create" })}><FolderPlus size={18}/>新建文件夹</button>}
            {canUpload && <details className="drive-upload-picker" ref={uploadPicker}
              onBlur={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false; }}
              onKeyDown={event => { if (event.key === "Escape") { event.currentTarget.open = false; event.currentTarget.querySelector("summary")?.focus(); } }}>
              <summary className="drive-primary" onClick={event => { if (uploading || readingUpload) event.preventDefault(); }}><CloudUpload size={17}/>{uploading ? "正在上传" : readingUpload ? "正在读取" : "上传"}</summary>
              <div className="drive-upload-options">
                {shared && <p>上传成功后将公开。</p>}
                <button onClick={() => { if (uploadPicker.current) uploadPicker.current.open = false; input.current?.click(); }}><File size={16}/>选择文件</button>
                <button onClick={() => {
                  if (uploadPicker.current) uploadPicker.current.open = false;
                  if (folderInput.current && "webkitdirectory" in folderInput.current) folderInput.current.click();
                  else notify("当前浏览器不支持选择文件夹。", "info");
                }}><Folder size={16}/>选择文件夹</button>
              </div>
            </details>}
            {folder && listing?.allowed && <a className="drive-item-download" href={folderUrl(folder, "download")} title="下载当前文件夹" aria-label="下载当前文件夹"><Download size={17}/><span>下载文件夹</span></a>}
            {listing?.hasCover && listing.coverEditable && <button disabled={coverBusy} onClick={() => void setFolderCover(null)}>移除封面</button>}
            {!shared && listing?.admin && <button onClick={() => setManage(true)}><Settings2 size={17}/>授权管理</button>}
            <input type="file" multiple hidden ref={input} onChange={event => { queueUpload(pickedFiles(event.target.files)); event.target.value = ""; }}/>
            <input type="file" multiple hidden ref={element => {
              folderInput.current = element;
              if (element) element.webkitdirectory = true;
            }} onChange={event => { queueUpload(pickedFiles(event.target.files)); event.target.value = ""; }}/>
          </div>
          <div className="drive-view-switch" aria-label="显示方式">
            <button title="列表" aria-label="列表" aria-pressed={!grid} onClick={() => setGrid(false)}><List size={18}/></button>
            <button title="缩略图" aria-label="缩略图" aria-pressed={grid} onClick={() => setGrid(true)}><LayoutGrid size={17}/></button>
          </div>
        </div>
        <div className="drive-location">
          <DrivePath title={title} path={path} onOpen={openFolder} dropProps={folderDrop}/>
          <label className="drive-search"><Search size={17}/><input aria-label="搜索当前文件夹" placeholder="搜索当前文件夹" value={query} onChange={event => changeQuery(event.target.value)}/>{query && <button aria-label="清除搜索" onClick={() => changeQuery("")}><X size={15}/></button>}</label>
        </div>
        {(editable.length > 0 || selected.length > 0) && <div className="drive-selection-bar">
          <label className="drive-select-all"><input type="checkbox" checked={editable.length > 0 && selected.length === editable.length} ref={checkbox => { if (checkbox) checkbox.indeterminate = selected.length > 0 && selected.length < editable.length; }} onChange={event => setSelection(new Set(event.target.checked ? editable.map(item => item.id) : []))}/><span>{shared ? "选择可管理项目" : "全选本页"}</span></label>
          {selected.length > 0 && <>
            <span className="drive-selected-count" aria-live="polite">已选 {selected.length} 项</span>
            <button onClick={() => setFolderDialog({ kind: "move", items: selected, source: folder })}><FolderInput size={17}/>移动到</button>
            {single && <button onClick={() => editSelected("rename")}><Pencil size={15}/>重命名</button>}
            {single && (!shared || (single.kind === "folder" && !single.linked)) &&
              <button onClick={() => editSelected("delete")}><Trash2 size={16}/>删除</button>}
            {single?.kind === "file" && !shared && <>
              <button onClick={() => setDialog({ kind: "share", file: single })}><Link2 size={16}/>分享</button>
            </>}
            {listing?.coverEditable && single?.kind === "file" && previewFormat(single.name) === "image" &&
              <button disabled={coverBusy} onClick={() => void setFolderCover(single.id)}><ImageIcon size={16}/>设为本文件夹封面</button>}
            {!shared && selected.some(item => !item.public || item.kind === "folder") &&
              <button onClick={() => setFolderDialog({ kind: "publish", items: selected, enabled: true })}>
                <Globe size={16}/>{single?.kind === "folder" && single.public ? "更新公开内容" : single ? "设为公开" : "批量公开"}
              </button>}
            {!shared && selected.some(item => item.public) &&
              <button onClick={() => setFolderDialog({ kind: "publish", items: selected, enabled: false })}>取消公开</button>}
          </>}
        </div>}
        {dragging && <div className="drive-drop-overlay"><CloudUpload size={30}/>松手后选择上传位置{shared && <small>上传成功后将公开</small>}</div>}
        {loading && !listing ? <p className="drive-status" role="status">正在加载目录…</p>
        : !items.length ? <div className="drive-empty"><FolderOpen/><h2>{query ? "没有匹配的项目" : "此文件夹为空"}</h2>
          <p>{query ? "换一个名称搜索。" : shared ? "公开的文件和文件夹会显示在这里。" : "可以新建文件夹，或把文件拖到这里上传。"}</p></div>
        : <ul className={"drive-file-list drive-items" + (grid ? " drive-grid" : "")}>{items.map(item => {
          const isFolder = item.kind === "folder";
          const checked = selection.has(item.id);
          const thumbnailUrl = !isFolder && !shared && grid && item.size <= 40 * 1024 * 1024 && /\.(png|jpe?g|webp|gif|avif)$/i.test(item.name)
            ? "/api/drive/files/" + item.id + "/thumbnail" : isFolder && item.hasCover ? folderUrl(item.id, "cover") : null;
          const icon = <span className={"drive-file-icon" + (isFolder ? " drive-folder-icon" : "")}>{isFolder ? <Folder/> : <File/>}
            {thumbnailUrl && <Image src={thumbnailUrl} width={480} height={320} unoptimized draggable={false} alt="" onLoad={event => { event.currentTarget.hidden = false; }} onError={event => { event.currentTarget.hidden = true; }}/>}
          </span>;
          const drag = { draggable: item.editable && !moving, onDragStart: (event: DragEvent) => startDrag(event, item), onDragEnd: endDrag };
          return <li key={item.id} data-selected={checked || undefined} {...(isFolder ? folderDrop(item.id) : {})}>
            {listing?.canOrganize && <span className="drive-item-select">{item.editable && <input type="checkbox" aria-label={"选择 " + item.name} checked={checked}
              onChange={event => toggle(item, "shiftKey" in event.nativeEvent && event.nativeEvent.shiftKey === true)}/>}</span>}
            {isFolder ? <><button className="drive-item-name" {...drag} title={item.name} onClick={event => item.editable && (event.ctrlKey || event.metaKey || event.shiftKey) ? toggle(item, event.shiftKey) : openFolder(item.id)}>
              {icon}<span className="drive-item-text"><strong>{item.name}</strong><small>文件夹{item.public && " · 全站公开"}</small></span><ChevronRight size={17} className="drive-row-arrow"/>
            </button><a className="drive-item-download" href={folderUrl(item.id, "download")} aria-label={"下载文件夹 " + item.name} title="下载文件夹（ZIP）"><Download size={17}/><span>下载</span></a></> : <>
              <button className="drive-item-name" {...drag} title={item.name} onClick={event => {
                if (item.editable && (event.ctrlKey || event.metaKey || event.shiftKey || !previewFormat(item.name))) toggle(item, event.shiftKey);
                else if (previewFormat(item.name)) setPreview(item);
              }} disabled={!item.editable && !previewFormat(item.name)}>
                {icon}<span className="drive-item-text"><strong>{item.name}</strong>
                  {item.uploader && <small title={item.uploader}>上传者 {item.uploader}</small>}
                  <small>{formatSize(item.size)}{item.public && " · 全站公开"}{item.shareUrl && " · 已分享"}</small>
                </span>
              </button>
              <div className="drive-inline-actions">
                {previewFormat(item.name) && <button className="drive-item-preview" onClick={() => setPreview(item)} aria-label={"预览 " + item.name} title="预览"><Eye size={17}/><span>预览</span></button>}
                <a className="drive-item-download" href={shared ? "/api/drive/public/" + item.id + "/download" : "/api/drive/files/" + item.id + "/download"} aria-label={"下载 " + item.name} title="下载"><Download size={17}/><span>下载</span></a>
              </div>
            </>}
            <time className="drive-item-date" dateTime={item.created}>{new Date(item.created).toLocaleDateString("zh-CN")}</time>
          </li>;
        })}</ul>}
        <footer className="drive-explorer-footer">
          <span>{listing ? "本页 " + items.length + " 项" : ""}{!shared && listing?.totals && " · 网盘已用 " + formatSize(listing.totals.bytes)}</span>
          {(page > 0 || listing?.more) && <Pagination page={page} more={listing?.more} loading={loading} onPage={changePage}/>}
        </footer>
      </section>}
      {!!tasks.length && <section className="drive-uploads" aria-label="上传任务"><div className="drive-section-heading"><h2>传输列表</h2><button onClick={() => uploading ? controller.current?.abort() : setTasks([])}>{uploading ? "取消上传" : "收起"}</button></div>{tasks.map(task => <div className="drive-task" key={task.key}><div><span title={task.file.name}>{task.file.name}</span><small>{task.status} {task.status === "正在上传" ? task.progress + "% · " + formatSize(task.rate ?? 0) + "/s" : ""}</small></div><progress aria-label={"上传进度 " + task.file.name} value={task.progress} max={100}/></div>)}</section>}
    </>}
    {folderDialog && <FolderAction action={folderDialog} scope={scope} parent={folder} onClose={() => setFolderDialog(null)} onSaved={() => {
      if (folderDialog.kind === "create") setQuery("");
      setFolderDialog(null); changePage(0); reload();
    }}/>}
    {preview && <DrivePreview name={preview.name} baseUrl={(shared ? "/api/drive/public/" : "/api/drive/files/") + preview.id} onClose={() => setPreview(null)}/>}
    {pendingUpload && <UploadDestination scope={scope} selection={pendingUpload.selection} start={pendingUpload.start}
      onCreated={reload} onClose={() => setPendingUpload(null)} onConfirm={destination => {
        const { selection } = pendingUpload;
        setPendingUpload(null); openFolder(destination); void upload(selection, destination);
      }}/>}
    <dialog className="drive-dialog" ref={modal} onCancel={e => { if (busy) e.preventDefault(); else setDialog(null); }} onClick={e => { if (e.target === e.currentTarget && !busy) setDialog(null); }} aria-labelledby="drive-dialog-title">
      {dialog && <><button className="drive-dialog-close" aria-label="关闭" disabled={busy} onClick={() => setDialog(null)}><X/></button><span className="drive-eyebrow">FILE / {dialog.kind.toUpperCase()}</span><h2 id="drive-dialog-title">{dialog.kind === "share" ? "分享这一份" : dialog.kind === "rename" ? "重命名文件" : "删除文件？"}</h2><p className="drive-dialog-name">{dialog.file.name}</p>
      {dialog.kind === "share" ? <>{dialog.file.shareUrl ? <><p>持有链接的人无需登录即可下载。{dialog.file.expires ? `有效期至 ${new Date(dialog.file.expires).toLocaleString("zh-CN")}。` : "链接长期有效。"}</p><input aria-label="分享链接" readOnly value={typeof window !== "undefined" ? new URL(dialog.file.shareUrl, "https://suiseikat.xyz").href : dialog.file.shareUrl} onFocus={e => e.target.select()}/><div className="drive-dialog-actions"><button disabled={busy} onClick={() => void action({ action: "unshare" })}>取消分享</button><button className="drive-primary" onClick={async () => { try { await navigator.clipboard.writeText(new URL(dialog.file.shareUrl!, "https://suiseikat.xyz").href); notify("分享链接已复制", "success"); } catch { notify("请选中上方链接手动复制。", "info"); } }}>复制链接</button></div></> : <><p>生成一个独立下载链接。你可以随时取消分享。</p><label>有效期<select value={days} onChange={e => setDays(e.target.value)}><option value="1">1 天</option><option value="7">7 天</option><option value="30">30 天</option><option value="0">长期有效</option></select></label><button className="drive-primary" disabled={busy} onClick={() => void action({ action: "share", days: Number(days) })}>{busy ? "正在生成…" : "生成分享链接"}</button></>}</> : dialog.kind === "rename" ? <form onSubmit={e => { e.preventDefault(); void action({ action: "rename", name }); }}><input aria-label="文件名" value={name} onChange={e => setName(e.target.value)} required maxLength={240}/><button className="drive-primary" disabled={busy || !name.trim()}>保存名称</button></form> : <><p>删除后无法恢复，该文件的分享链接也会失效。</p><div className="drive-dialog-actions"><button disabled={busy} onClick={() => setDialog(null)}>保留文件</button><button className="drive-danger" disabled={busy} onClick={() => void action()}>确认删除</button></div></>}
      </>}
    </dialog>
  </main>;
}

function DrivePath({ title, path, onOpen, dropProps }: {
  title: string; path: Crumb[]; onOpen: (value: string | null) => void;
  dropProps?: (value: string | null) => React.HTMLAttributes<HTMLElement>;
}) {
  const parent = path.at(-2)?.id ?? null;
  return <nav className="drive-path" aria-label="文件夹路径">
    <button title="上一级" aria-label="上一级" disabled={!path.length} onClick={() => onOpen(parent)} {...dropProps?.(parent)}><ArrowUp size={17}/></button>
    <ol>
      <li>{path.length ? <button title={title} onClick={() => onOpen(null)} {...dropProps?.(null)}><House size={16}/><span>{title}</span></button> : <span aria-current="location"><House size={16}/>{title}</span>}</li>
      {path.map((part, index) => <li key={part.id}><ChevronRight size={14} aria-hidden="true"/>
        {index < path.length - 1 ? <button title={part.name} onClick={() => onOpen(part.id)} {...dropProps?.(part.id)}><span>{part.name}</span></button> : <span aria-current="location" title={part.name}>{part.name}</span>}
      </li>)}
    </ol>
  </nav>;
}

function Pagination({ page, more, loading, onPage }: { page: number; more?: boolean; loading: boolean; onPage: (page: number) => void }) {
  return <div className="drive-pagination">
    <button disabled={!page || loading} onClick={() => onPage(page - 1)}>上一页</button>
    <span>第 {page + 1} 页</span>
    <button disabled={!more || loading} onClick={() => onPage(page + 1)}>下一页</button>
  </div>;
}

function FolderDestination({ scope, start, items, busy = false, onConfirm, onCancel, onCreated }: {
  scope: Scope; start: string | null; items?: Item[]; busy?: boolean; onConfirm: (parent: string | null) => void;
  onCancel?: () => void; onCreated?: () => void;
}) {
  const [folder, setFolder] = useState(start);
  const [page, setPage] = useState(0);
  const [newName, setNewName] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const { listing, error, loading } = useListing(scope, folder, page, "", 0, true);
  const path = listing?.path ?? [];
  const writable = !loading && !!listing?.canOrganize;
  function open(id: string | null) {
    if (creating) return;
    setNewName(null); setCreateError(""); setFolder(id); setPage(0);
  }
  async function createFolder() {
    if (!writable || creating || !newName?.trim()) return;
    setCreating(true); setCreateError("");
    try {
      const { id } = await api<{ id: string }>("/api/drive/folders", json({ action: "create", scope, parent: folder, name: newName }));
      setNewName(null); setFolder(id); setPage(0); onCreated?.();
    } catch (err) { setCreateError((err as Error).message); }
    finally { setCreating(false); }
  }
  return <>
    <DrivePath title={driveTitles[scope]} path={path} onOpen={open}/>
    {onCreated && writable && <div className="drive-create-destination">
      {newName === null ? <button onClick={() => setNewName("")}><FolderPlus size={17}/>新建文件夹</button>
      : <form aria-busy={creating} onSubmit={event => { event.preventDefault(); void createFolder(); }}>
        <label>文件夹名称<input autoFocus value={newName} maxLength={240} required disabled={creating}
          onChange={event => { setNewName(event.target.value); setCreateError(""); }}/></label>
        <div>
          <button type="button" disabled={creating} onClick={() => { setNewName(null); setCreateError(""); }}>取消新建</button>
          <button type="submit" disabled={creating || !newName.trim()}>{creating ? "正在创建…" : "创建"}</button>
        </div>
        {createError && <p className="drive-dialog-error" role="alert">{createError}</p>}
      </form>}
    </div>}
    <div className="drive-destinations" aria-busy={loading}>
      {error || listing?.allowed === false ? <p role="alert">{error || "网盘权限已变更。"}</p>
      : loading ? <p role="status">正在加载文件夹…</p>
      : listing?.folders?.length ? <ul>{listing.folders.map(entry =>
        <li key={entry.id}><button disabled={busy || creating || items?.some(item => item.kind === "folder" && item.id === entry.id)} onClick={() => open(entry.id)}>
          <Folder size={19}/><span>{entry.name}</span><ChevronRight size={16}/>
        </button></li>
      )}</ul> : <p>这里没有下级文件夹。</p>}
    </div>
    {(page > 0 || listing?.more) && <Pagination page={page} more={listing?.more} loading={loading || busy || creating} onPage={setPage}/>}
    <div className="drive-dialog-actions">
      {error && folder && <button onClick={() => open(null)}>返回根目录</button>}
      {onCancel && <button onClick={onCancel}>取消</button>}
      <button className="drive-primary" disabled={busy || !writable || newName !== null || (!!items && folder === start)} onClick={() => onConfirm(folder)}>
        {items ? <><FolderInput size={17}/>{busy ? "正在移动…" : "移动到这里"}</> : <><CloudUpload size={17}/>上传</>}
      </button>
    </div>
  </>;
}

function UploadDestination({ scope, selection, start, onClose, onConfirm, onCreated }: {
  scope: Scope; selection: UploadSelection; start: string | null; onClose: () => void;
  onConfirm: (destination: string | null) => void; onCreated: () => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = modal.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return <dialog className="drive-dialog" ref={modal} aria-labelledby="drive-upload-title" onCancel={event => { event.preventDefault(); onClose(); }}>
    <button className="drive-dialog-close" aria-label="关闭" onClick={onClose}><X size={20}/></button>
    <h2 id="drive-upload-title">选择上传位置</h2>
    <p>{selection.files.length} 个文件{selection.emptyDirectories.length > 0 && `、${selection.emptyDirectories.length} 个空文件夹`}。{scope === "public" && "上传完成后将公开。"}</p>
    <FolderDestination scope={scope} start={start} onConfirm={onConfirm} onCancel={onClose} onCreated={onCreated}/>
  </dialog>;
}

function FolderAction({ action, scope, parent, onClose, onSaved }: { action: FolderDialog; scope: Scope; parent: string | null; onClose: () => void; onSaved: () => void }) {
  const modal = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("item" in action ? action.item.name : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const kind = action.kind;
  const title = kind === "publish" ? (action.enabled ? "公开所选项目" : "取消公开") : { create: "新建文件夹", rename: "重命名文件夹", delete: "删除文件夹？", move: "移动到" }[kind];
  useEffect(() => {
    const dialog = modal.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  async function save(destination = parent) {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const result = await api<{ moved?: number }>("/api/drive/folders", json({
        action: kind, scope, parent: destination, name,
        id: "item" in action ? action.item.id : undefined,
        items: kind === "move" || kind === "publish" ? action.items.map(({ id, kind }) => ({ id, kind })) : undefined,
        enabled: kind === "publish" ? action.enabled : undefined,
      }));
      notify(kind === "move" ? `已移动 ${result.moved} 项` : { create: "文件夹已创建", rename: "名称已更新", delete: "文件夹已删除", publish: "公开状态已更新" }[kind], "success");
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally { setBusy(false); }
  }

  return <dialog className="drive-dialog" ref={modal} aria-labelledby="drive-folder-title" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <button className="drive-dialog-close" aria-label="关闭" disabled={busy} onClick={onClose}><X size={20}/></button>
    <h2 id="drive-folder-title">{title}</h2>
    {kind === "move" ? <><p>选择 {action.items.length} 个项目要移入的文件夹。</p><FolderDestination scope={scope} start={action.source} items={action.items} busy={busy} onConfirm={destination => void save(destination)}/></>
    : kind === "publish" ? <>
      <p>{action.items.length} 项 · {action.items.slice(0, 3).map(item => item.name).join("、")}{action.items.length > 3 ? "…" : ""}</p>
      {action.enabled ? <p>所有访客均可在共享网盘查看和下载这些内容。{action.items.some(item => item.kind === "folder") && "文件夹会同时发布子目录和当前已上传的文件。以后新增的内容需要手动更新公开。"} </p>
        : <p>对应内容会从共享网盘移除。{action.items.some(item => item.kind === "folder") && "一并取消公开该目录中已发布的内容。"} 已生成的独立分享链接仍然有效。</p>}
      <div className="drive-dialog-actions"><button disabled={busy} onClick={onClose}>返回</button><button className="drive-primary" disabled={busy} onClick={() => void save()}>{action.enabled ? "确认公开" : "确认取消公开"}</button></div>
    </>
    : kind === "delete" ? <>
      <p className="drive-dialog-name">「{action.item.name}」必须为空才可以删除。</p>
      <div className="drive-dialog-actions"><button disabled={busy} onClick={onClose}>取消</button><button className="drive-danger" disabled={busy} onClick={() => void save()}>删除文件夹</button></div>
    </> : <form onSubmit={event => { event.preventDefault(); void save(); }}>
      <label>文件夹名称<input autoFocus value={name} onChange={event => setName(event.target.value)} maxLength={240} required/></label>
      <div className="drive-dialog-actions"><button type="button" disabled={busy} onClick={onClose}>取消</button><button className="drive-primary" disabled={busy || !name.trim()}>{kind === "create" ? "创建" : "保存"}</button></div>
    </form>}
    {error && <p className="drive-dialog-error" role="alert">{error}</p>}
  </dialog>;
}

function AccessManager() {
  const [members, setMembers] = useState<Member[]>([]), [results, setResults] = useState<Member[]>([]), [query, setQuery] = useState(""), [busy, setBusy] = useState(""), [error, setError] = useState("");
  const load = useCallback(() => api<{users:Member[];accounts:Member[]}>("/api/drive/access").then(data => { setMembers(data.users); setResults(data.accounts); setError(""); }).catch(err => setError(err.message)), []);
  useEffect(() => { void load(); }, [load]);
  async function grant(user: Member, enabled: boolean) {
    if (!enabled && !window.confirm(`撤销 ${user.username} 的网盘权限？现有文件将保留，分享链接会失效。`)) return;
    setBusy(user.id);
    try { await api("/api/drive/access", json({ id: user.id, enabled })); await load(); notify(enabled ? "网盘权限已开通" : "网盘权限已撤销", "success"); }
    catch (err) { notify((err as Error).message, "error"); } finally { setBusy(""); }
  }
  const list = results.filter(u => u.username.toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="drive-access"><div className="drive-section-heading"><h2><ShieldCheck size={20}/>账号授权</h2><span>{members.length} 位已开通</span></div><p>管理员自动拥有权限。其他账号需要在这里单独开通，与 SVIP 权限分开管理。</p><label className="drive-search"><Search size={18}/><input placeholder="搜索网站用户名" aria-label="搜索授权账号" value={query} onChange={e => setQuery(e.target.value)}/></label>{error && <p role="alert">{error}</p>}<ul>{list.map(user => { const enabled = members.some(m => m.id === user.id); return <li key={user.id}><span>{user.username}</span><button disabled={!!busy || user.role === "admin" || !!user.disabled} onClick={() => void grant(user, !enabled)}>{user.role === "admin" ? "管理员 · 自动授权" : user.disabled ? "账号已停用" : enabled ? <><Check size={16}/>已授权 · 撤销</> : "开通网盘"}</button></li>; })}</ul>{!list.length && <p>{query.trim() ? "没有匹配的普通用户。" : "暂无用户。"}</p>}</section>;
}
