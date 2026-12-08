"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { File, Download, Link2 } from "lucide-react";
import "../../drive.css";
export default function SharedDriveFile() {
  const { token } = useParams<{token:string}>();
  const [file,setFile] = useState<{name:string;size:number;expires:number|null}|null>(null), [error,setError] = useState("");
  useEffect(() => { const abort = new AbortController(); setFile(null); setError(""); fetch(`/api/drive/share/${encodeURIComponent(token)}`,{signal:abort.signal,cache:"no-store"}).then(async response => { const data = await response.json() as {name:string;size:number;expires:number|null;error?:string}; if(!response.ok) throw new Error(data.error || "无法打开分享。"); setFile(data); }).catch(err => { if(!abort.signal.aborted) setError(err.message); }); return () => abort.abort(); },[token]);
  const size = file ? file.size < 1024 * 1024 ? `${(file.size / 1024).toFixed(1)} KB` : `${(file.size / 1024 / 1024).toFixed(1)} MB` : "";
  return <main className="file-drive drive-share-page"><div className="fixed-site-background"/><header className="drive-header"><Link href="/">← Suisei 小站</Link><span>SHARED / WITH YOU</span><h1>一份分享<span>.</span></h1><p>文件已经准备好了，下载到你的设备吧。</p></header><section className="drive-share-card">{error ? <><Link2/><h2>这份分享暂时无法打开</h2><p role="alert">{error}</p><p>请联系分享者重新生成链接。</p></> : file ? <><File/><h2>{file.name}</h2><p>{size} · {file.expires ? `有效期至 ${new Date(file.expires).toLocaleDateString("zh-CN")}` : "长期有效"}</p><a className="drive-primary" href={`/api/drive/share/${encodeURIComponent(token)}/download`}><Download size={18}/>下载文件</a><p>无需登录。此链接仅分享当前文件。</p></> : <p role="status">正在读取分享…</p>}</section></main>;
}
