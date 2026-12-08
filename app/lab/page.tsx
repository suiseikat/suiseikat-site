"use client";
import { Suspense, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowUpRight, ExternalLink, Search } from "lucide-react";
import "../creative/creative.css";
import "./akinator.css";
import "./music.css";
import "./lab-layout.css";

function ToolLoading() {
  return <p className="lab-tool-status" role="status">正在打开工具…</p>;
}

const ImagePdfStudio = dynamic(() => import("@/components/image-pdf-studio").then(module => module.ImagePdfStudio), { loading: ToolLoading });
const ImageToolbox = dynamic(() => import("@/components/image-toolbox").then(module => module.ImageToolbox), { loading: ToolLoading });
const FunZone = dynamic(() => import("@/components/fun-zone").then(module => module.FunZone), { loading: ToolLoading });
const AkinatorGame = dynamic(() => import("@/components/akinator-game").then(module => module.AkinatorGame), { loading: ToolLoading });
const MusicSearch = dynamic(() => import("@/components/music-search").then(module => module.MusicSearch), { loading: ToolLoading });

const menu = [
  ["directory", "01", "网址聚合"],
  ["images", "02", "图像工具"],
  ["pdf", "03", "图片 PDF"],
  ["courses", "04", "教学课程"],
  ["fun", "05", "摸鱼一下"],
  ["akinator", "06", "Aki 猜人物"],
  ["music", "07", "网易云音乐"],
  ["creative", "08", "创意"],
] as const;
type Section = typeof menu[number][0];
const categories=["全部","学术搜索 · 查重","实用工具","学习 · 影视","社交 · 娱乐"] as const;
const sites=[
  ["Google Scholar","https://scholar.google.com/","学术搜索 · 查重","GS"],["中国知网","https://www.cnki.net/","学术搜索 · 查重","CN"],["求是学术搜索","https://zju.summon.serialssolutions.com/","学术搜索 · 查重","QS"],["万方数据","https://www.wanfangdata.com.cn/","学术搜索 · 查重","WF"],["Web of Science","https://www.webofscience.com/","学术搜索 · 查重","WS"],["Sci-Hub","https://sci-hub.ru/","学术搜索 · 查重","SH"],
  ["Google 翻译","https://translate.google.com/","实用工具","GT"],["文件空投","https://airportal.cn/","实用工具","AP"],["视频下载","https://snapany.com/zh/bilibili","实用工具","VD"],["GeoGebra","https://www.geogebra.org/","实用工具","GG"],
  ["哔哩哔哩","https://www.bilibili.com/","学习 · 影视","BI"],["虎牙直播","https://www.huya.com/","学习 · 影视","HY"],["E站动漫","https://www.ezdmw.org/","学习 · 影视","EZ"],["Akianime","https://www.akianime.cc/","学习 · 影视","AK"],["樱花动漫","https://yhdmoe.com/","学习 · 影视","YH"],["稀饭动漫","https://xifan.moe/","学习 · 影视","XF"],
  ["知乎","https://www.zhihu.com/hot","社交 · 娱乐","ZH"],["豆瓣","https://www.douban.com/","社交 · 娱乐","DB"],["微博热搜","https://s.weibo.com/top/summary","社交 · 娱乐","WB"],["虎扑","https://www.hupu.com/","社交 · 娱乐","HP"],["Pixiv","https://www.pixiv.net/","社交 · 娱乐","PX"],["JMComic","https://18comic.vip/","社交 · 娱乐","JM"],["绅士漫画","https://wnacg01.link/","社交 · 娱乐","WN"]
] as const;
const courses=[["Σ","高等数学","《高等数学》全程教学视频 2.0 版","宋浩老师","https://www.bilibili.com/video/BV1CAxaeHEeH/"],["∫","微积分","麻省理工微积分重点 · 全 18 讲","MIT Calculus","https://www.bilibili.com/video/BV1rY4y1P7er/"],["dx","微积分","微积分课程","浙江大学 · 苏德矿","https://www.bilibili.com/video/BV1Lt411r7NQ/"]] as const;

const creativeProjects = [
  ["01", "多人像素画布", "在同一张画布上和其他人一起画画。", "/creative/pixels"],
  ["02", "群岛计划 · 联机经营", "建设领地、训练军队，向其他玩家发起远征。", "/creative/island"],
  ["03", "角色关系星图", "创建角色和关系，找到喜欢同一角色的人。", "/creative/relations"],
] as const;

function LabSection({ number, label, title, description, className, children }: {
  number: string;
  label: string;
  title: string;
  description: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={className ? `lab-section ${className}` : "lab-section"} aria-labelledby="lab-section-title">
      <div className="lab-section-title">
        <span aria-hidden="true">{number}</span>
        <div><small>{label}</small><h2 id="lab-section-title">{title}</h2></div>
        <p>{description}</p>
      </div>
      {children}
    </section>
  );
}

function LaboratoryTools() {
  const searchParams = useSearchParams();
  const section = menu.find(([id]) => id === searchParams.get("section"))?.[0] ?? "directory";
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<typeof categories[number]>("全部");
  const term = query.trim().toLowerCase();
  const filtered = sites.filter(([name, , group]) =>
    (category === "全部" || group === category) && `${name} ${group}`.toLowerCase().includes(term),
  );

  const selectSection = (next: Section) => {
    if (next === section) return;
    const url = new URL(window.location.href);
    if (next === "directory") url.searchParams.delete("section");
    else url.searchParams.set("section", next);
    window.history.pushState(null, "", url);
  };

  return (
    <div className="lab-layout">
      <nav className="lab-index lab-primary-menu" aria-label="实验室工具">
        <span aria-hidden="true">PRIMARY INDEX</span>
        {menu.map(([id, number, title]) => (
          <button
            type="button"
            key={id}
            className={section === id ? "is-active" : undefined}
            aria-pressed={section === id}
            aria-controls="lab-tool-panel"
            onClick={() => selectSection(id)}
          >
            <b aria-hidden="true">{number}</b>{title}
          </button>
        ))}
        <Link href="/drive" className="lab-drive-link"><span>文件网盘</span><ArrowUpRight size={18} aria-hidden="true" /></Link>
      </nav>
      <div className="lab-content" id="lab-tool-panel">
        {section === "directory" && (
          <LabSection number="01" label="CURATED / LINKS" title="网址聚合" description="分类、筛选，然后在新窗口打开。">
            <label className="lab-search">
              <Search aria-hidden="true" />
              <input type="search" aria-label="搜索网址" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索名称或分类" />
            </label>
            <div className="directory-filters" aria-label="网址分类" role="group">
              {categories.map(item => (
                <button type="button" key={item} className={category === item ? "is-active" : undefined} aria-pressed={category === item} onClick={() => setCategory(item)}>{item}</button>
              ))}
            </div>
            {filtered.length ? (
              <div className="directory-grid">
                {filtered.map(([name, href, group, initials]) => (
                  <a className="directory-card" href={href} target="_blank" rel="noreferrer" key={name}>
                    <span className="square-site-icon" aria-hidden="true">{initials}</span>
                    <div><small>{group}</small><h3>{name}</h3><p>OPEN EXTERNAL RESOURCE</p></div>
                    <ArrowUpRight aria-hidden="true" />
                  </a>
                ))}
              </div>
            ) : (
              <div className="lab-directory-empty">
                <p role="status">没有找到匹配的网址。</p>
                <button type="button" onClick={() => { setQuery(""); setCategory("全部"); }}>重置筛选</button>
              </div>
            )}
          </LabSection>
        )}
        {section === "images" && <LabSection number="02" label="IMAGE / LOCAL" title="图像处理工具箱" description="压缩、转换、九宫格与像素画，全部在浏览器本地处理。"><ImageToolbox /></LabSection>}
        {section === "pdf" && <LabSection number="03" label="UTILITY / LOCAL" title="图片合并 PDF" description="排序、旋转并选择页面方向。" className="lab-pdf"><ImagePdfStudio /></LabSection>}
        {section === "courses" && (
          <LabSection number="04" label="LEARNING / MATH" title="教学课程" description="高数与微积分课程导航。">
            <div className="course-list">
              {courses.map(([symbol, subject, title, author, href], index) => (
                <a className="course-card" href={href} target="_blank" rel="noreferrer" key={href}>
                  <span className="square-course-icon" aria-hidden="true">{symbol}</span>
                  <span className="course-number" aria-hidden="true">0{index + 1}</span>
                  <div><small>{subject}</small><h3>{title}</h3><p>{author}</p></div>
                  <ExternalLink aria-hidden="true" />
                </a>
              ))}
            </div>
          </LabSection>
        )}
        {section === "fun" && <LabSection number="05" label="BREAK / PLAY" title="摸鱼实验场" description="反应、手速、跑酷和合成。登录后成绩进入全站排行榜。"><FunZone /></LabSection>}
        {section === "akinator" && <LabSection number="06" label="PLAY / AKINATOR" title="Aki 猜人物" description="把角色藏在心里，让问题一步步靠近答案。"><AkinatorGame /></LabSection>}
        {section === "music" && <LabSection number="07" label="MUSIC / COLLECTION" title="网易云音乐" description="找到喜欢的声音，选择 MP3 或 FLAC 保存。"><MusicSearch /></LabSection>}
        {section === "creative" && (
          <LabSection number="08" label="CREATIVE / EXPERIMENTS" title="创意空间" description="把想法变成可以一起探索的小世界。">
            <div className="creative-links">
              {creativeProjects.map(([number, title, description, href]) => (
                <Link href={href} className="creative-link" key={href}><small>{number} / EXPLORE</small><h3>{title}</h3><p>{description}</p><span>进入空间 ↗</span></Link>
              ))}
            </div>
          </LabSection>
        )}
      </div>
    </div>
  );
}

export default function LaboratoryPage() {
  return (
    <main className="lab-shell">
      <div className="fixed-site-background" />
      <div className="page-grid" />
      <header className="lab-header">
        <div className="lab-heading">
          <div><span>03 / EXPERIMENTAL INDEX</span><h1>LABORA<br />TORY</h1></div>
          <div className="lab-heading-mark" aria-hidden="true"><i /><b>LAB<br />/03</b></div>
        </div>
      </header>
      <Suspense fallback={<p className="lab-tool-status" role="status">正在打开实验室…</p>}><LaboratoryTools /></Suspense>
    </main>
  );
}
