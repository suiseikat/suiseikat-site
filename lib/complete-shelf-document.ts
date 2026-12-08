import { novelDownloadName } from "@/lib/novel-download";

/** Keeps the canonical source intact; the served shelf uses closed, lightweight books. */
export type ShelfNovel = {
  id: string; title: string; author: string; genre: string; description: string;
  format: string; coverUrl: string | null; featured: boolean; fileUrl?: string;
};

export const COMPLETE_SHELF_SOURCE_SHA256 = "28d75ab48722240c46363d412c6b03bf01a4307c218ec3287b16daa954187f58";

function scriptJson(value: unknown) {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

function replaceOnce(source: string, anchor: string, replacement: string) {
  if (source.split(anchor).length !== 2) throw new Error(`Complete Shelf source anchor changed: ${anchor.slice(0, 90)}`);
  return source.replace(anchor, () => replacement);
}

function replaceFunction(source: string, name: string, replacement: string) {
  const start = source.indexOf(`    function ${name}(`);
  const end = source.indexOf("\n    function ", start + 1);
  if (start < 0 || end < 0) throw new Error(`Complete Shelf function missing: ${name}`);
  return source.slice(0, start) + replacement + "\n" + source.slice(end);
}

export function buildCompleteShelfDocument(canonical: string, bridge: string, novels: ShelfNovel[]) {
  let html = canonical.replace(/\r\n/g, "\n");
  const arrayStart = html.indexOf("    const BOOKS = [");
  const arrayEnd = html.indexOf("\n\n    const COVER_ATLAS_DATA", arrayStart);
  if (arrayStart < 0 || arrayEnd < 0) throw new Error("Complete Shelf bindings missing");
  const authored = html.slice(arrayStart, arrayEnd);
  const featured = novels.filter(novel => novel.featured);
  const items = featured.length ? featured : novels;
  const downloads = items.map(novel => ({
    url: /^\/api\/novels\/file\/[0-9a-f-]{36}\.(epub|mobi|azw|azw3)$/i.test(novel.fileUrl ?? "") ? novel.fileUrl : "",
    name: novelDownloadName(novel.title, novel.format),
  }));
  html = replaceOnce(html, authored, authored.replace("const BOOKS =", "const AUTHORED_BOOKS =") + `
    const LIBRARY_ITEMS = ${scriptJson(items)};
    const LIBRARY_DOWNLOADS = ${scriptJson(downloads)};
    const BOOKS = (LIBRARY_ITEMS.length ? LIBRARY_ITEMS : [{id:'empty', title:'等待故事入库', author:'', genre:'轻小说', description:'管理员添加小说后，会自动出现在这里。', format:'', coverUrl:null}]).map((novel, index) => ({
      ...AUTHORED_BOOKS[index % AUTHORED_BOOKS.length],
      id: novel.id, title: novel.title, roman: String(index + 1).padStart(2, '0'),
      discipline: novel.genre || '轻小说', note: novel.author || '佚名',
      deck: novel.description || '这本书还没有简介。',
      binding: novel.author || '佚名', format: novel.format.toUpperCase(),
      theme: novel.genre || '轻小说', motif: '网站藏书',
      downloadUrl: LIBRARY_DOWNLOADS[index]?.url || '', downloadName: LIBRARY_DOWNLOADS[index]?.name || '',
      coverUrl: /^\\/api\\/novels\\/cover\\//.test(novel.coverUrl || '') ? novel.coverUrl : '/novel-cover-placeholder.webp',
      coverImage: null
    }));`);
  html = replaceOnce(html, '"https://cdn.jsdelivr.net/npm/three@0.165.0/build/three.module.js"', '"/vendor/three-r165/build/three.module.js"');
  html = replaceOnce(html, '"https://cdn.jsdelivr.net/npm/three@0.165.0/examples/jsm/"', '"/vendor/three-r165/examples/jsm/"');
  html = html.replace(/<link[^>]*https:\/\/fonts\.[\s\S]*?>/g, "");
  html = html.replace(/const COVER_ATLAS_DATA = "[^"]+";/, 'const COVER_ATLAS_DATA = "/novel-cover-placeholder.webp";');
  html = html.replace(/const WOOD_TEXTURE_DATA = "[^"]+";/, 'const WOOD_TEXTURE_DATA = "/landing-pages/assets/complete-shelf-wood.webp";');
  html = replaceOnce(html, "if (coverAtlasReady) {\n        const [sourceX, sourceY, sourceWidth, sourceHeight] = COVER_CROPS[BOOKS.indexOf(book)];", "if (book.coverImage?.naturalWidth) {\n        const [sourceX, sourceY, sourceWidth, sourceHeight] = [0, 0, book.coverImage.naturalWidth, book.coverImage.naturalHeight];");
  html = replaceOnce(html, "          coverAtlasImage,", "          book.coverImage,");
  // Cover downloads must never hold the first frame hostage (a slow cover can take 10s).
  html = replaceOnce(html, "        await coverAtlasImage.decode();", "        void prepareShelfCovers(0);\n        await shelfInitializationTurn();\n        if (shelfDisposed) return;");
  html = replaceOnce(html, `      bookRigs = BOOKS.map((book, index) => {
        const rig = createBookRig(book, index);
        shelfStage.add(rig.root);
        return rig;
      });`, "      bookRigs = new Array(BOOKS.length);\n      syncShelfRigs();");
  html = replaceOnce(html, "      updateShelfLayout(delta, elapsed);", "      if (mode === 'hero') syncShelfRigs();\n      updateShelfLayout(delta, elapsed);");
  html = replaceFunction(html, "openDetail", `    function openDetail() {
      if (mode === 'hero' && LIBRARY_ITEMS.length && !shelfDisposed) {
        shelfPost({ action: 'open', id: BOOKS[selectedIndex].id });
      }
    }`);
  html = replaceFunction(html, "createBookRig", `    function createBookRig(book, index) {
      return createClosedShelfRig(book, index);
    }`);
  html = replaceOnce(html, "      suspended = document.hidden;", "      suspended = document.hidden || !shelfHostActive;");
  html = replaceOnce(html, "    let suspended = false;", "    let suspended = true;");
  html = replaceOnce(html, "      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, viewWidth < 820 ? 1.5 : 2));", "      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25, Math.sqrt(1400000 / Math.max(1, viewWidth * viewHeight))));");
  html = replaceOnce(html, "      renderer.shadowMap.enabled = true;", "      renderer.shadowMap.enabled = false;");
  html = replaceOnce(html, '          powerPreference: "high-performance"', '          powerPreference: "default"');
  html = replaceOnce(html, "      const shouldContinue = !reducedMotion", "      const shouldContinue = time < shelfMotionUntil");
  html = replaceOnce(html, "        rafId = requestAnimationFrame(frame);", "        rafId = requestAnimationFrame(shelfFrame);");
  html = replaceOnce(html, "      updateDust(elapsed);", "      // No continuous dust animation: the shelf sleeps when it settles.");
  html = replaceOnce(html, "Math.sin(elapsed * 0.72 + index * 0.8) * 0.012 * focus", "0");
  html = replaceOnce(html, "      environmentTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);", "      const environmentRoom = new RoomEnvironment();\n      environmentTarget = pmremGenerator.fromScene(environmentRoom, 0.04);\n      environmentRoom.dispose();");
  html = replaceOnce(html, "      const pmremGenerator = new THREE.PMREMGenerator(renderer);", "      await shelfInitializationTurn();\n      if (shelfDisposed) return;\n      const pmremGenerator = new THREE.PMREMGenerator(renderer);");
  html = replaceOnce(html, "      updateSelection(0, true);\n      resize();", "      updateSelection(0, true);\n      resize();\n      await shelfInitializationTurn();\n      if (shelfDisposed) return;\n      await renderer.compileAsync(scene, camera);\n      if (shelfDisposed) return;");
  html = replaceOnce(html, "    initialize().catch(() => {", bridge + "\n    initialize().then(() => shelfNotifyReady()).catch(() => {");
  html = html.replace('<html lang="en">', '<html lang="zh-CN">');
  html = replaceOnce(html, "</head>", '<link rel="stylesheet" href="/landing-pages/complete-shelf-library.css">\n</head>');
  return html;
}
