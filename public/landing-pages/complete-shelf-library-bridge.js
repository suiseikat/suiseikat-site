// Executed in the authored module's scope by the same-project host document.
// Closed-book browsing only; opening a book is handled by the website's shared dialog.
let shelfHostActive = false;
let shelfDisposed = false;
let shelfReady = false;
let shelfMotionUntil = 0;
let shelfRenderedFrames = 0;
let shelfRigCenter = null;
let shelfRequestedProgress = 0;
let shelfTouch = null;
const shelfBindings = new AbortController();
const shelfCoverLoads = new Map();
const shelfPost = data => window.parent.postMessage({ type: 'suisei-shelf', ...data }, window.location.origin);

// Yield between environment generation, book construction and shader compilation.
// A timer also resolves in hidden frames, so disposal cannot strand initialization.
function shelfInitializationTurn() {
  return new Promise(resolve => setTimeout(resolve, 32));
}

function shelfFrame(time) {
  if (shelfDisposed || suspended) { rafId = 0; return; }
  try { shelfRenderedFrames++; frame(time); }
  catch { shelfFail(); }
}

function shelfFail() {
  if (shelfDisposed) return;
  shelfPost({ action: 'fallback' });
  shelfDispose();
}

function makeShelfCover(book) {
  const surface = document.createElement('canvas');
  surface.width = 512; surface.height = 768;
  const ctx = surface.getContext('2d');
  ctx.fillStyle = book.color;
  ctx.fillRect(0, 0, 512, 768);
  if (book.coverImage?.naturalWidth) ctx.drawImage(book.coverImage, 0, 0, 512, 768);
  else {
    ctx.fillStyle = '#f3eee3'; ctx.font = '32px sans-serif';
    Array.from(book.title).slice(0, 40).forEach((letter, i) => ctx.fillText(letter, 45 + i % 12 * 35, 180 + Math.floor(i / 12) * 52));
  }
  const edge = ctx.createLinearGradient(0, 0, 512, 0);
  edge.addColorStop(0, 'rgba(0,0,0,.28)'); edge.addColorStop(.04, 'rgba(255,255,255,.12)'); edge.addColorStop(.1, 'transparent');
  ctx.fillStyle = edge; ctx.fillRect(0, 0, 512, 768);
  const texture = new THREE.CanvasTexture(surface);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(4, renderer?.capabilities.getMaxAnisotropy() || 1);
  return texture;
}

function createClosedShelfRig(book, index) {
  const root = new THREE.Group(), motion = new THREE.Group(), frontPivot = new THREE.Group();
  root.name = `book-${book.id}`; root.userData.index = index;
  root.add(motion); motion.add(frontPivot);
  const { width, height, depth } = book;
  const coverTexture = makeShelfCover(book);
  const cloth = new THREE.MeshStandardMaterial({ color: book.color, roughness: .72, transparent: true });
  const cover = new THREE.MeshStandardMaterial({ map: coverTexture, roughness: .68, transparent: true });
  const paper = new THREE.MeshStandardMaterial({ color: '#e8dfce', roughness: 1, transparent: true });
  const box = (w, h, d, material, parent = motion) => {
    const mesh = new THREE.Mesh(shared.box, material);
    mesh.scale.set(w, h, d); parent.add(mesh); return mesh;
  };
  const pageBlock = box(width - .055, height - .055, depth - .018, paper);
  box(width, height, .025, cloth).position.z = -depth / 2;
  box(width, height, .025, cloth, frontPivot).position.z = depth / 2;
  const front = new THREE.Mesh(shared.plane, cover);
  front.scale.set(width - .012, height - .012, 1); front.position.z = depth / 2 + .014;
  frontPivot.add(front);
  box(.035, height, depth, cloth).position.x = -width / 2;
  const hitMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
  const hit = box(width * 1.12, height * 1.08, Math.max(depth * 3, .6), hitMaterial);
  hit.userData.index = index;
  const contactShadow = new THREE.Mesh(shared.plane, new THREE.MeshBasicMaterial({
    color: '#302a23', alphaMap: makeContactShadowTexture(), transparent: true, opacity: .24, depthWrite: false,
  }));
  contactShadow.scale.set(width * 1.22, depth * 2.05, 1);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.set(0, -height / 2 - .022, .025); root.add(contactShadow);
  return { data: book, root, motion, frontPivot, pageBlock, pagePivots: [], pageSurfaces: [],
    hit, coverTexture, contactShadow, opacity: 1, lastOffset: null,
    base: { width, height, depth }, materials: [cloth, cover, paper, hitMaterial], fadeMaterials: [cloth, cover, paper] };
}

function shelfIndices(center) {
  return [...new Set(Array.from({ length: Math.min(7, BOOKS.length) }, (_, i) => mod(Math.round(center) + i - Math.min(3, Math.floor(BOOKS.length / 2)), BOOKS.length)))];
}

function loadShelfCover(index) {
  if (shelfCoverLoads.has(index)) return shelfCoverLoads.get(index);
  const book = BOOKS[index];
  const image = new __threeuiStorageImage();
  image.decoding = 'async';
  book.coverImage = image;
  let cancel;
  const pending = new Promise(resolve => {
    const timer = setTimeout(() => finish(false), 10000);
    const finish = ready => { clearTimeout(timer); image.onload = null; image.onerror = null; resolve(ready); };
    cancel = () => finish(false);
    image.onload = () => finish(true);
    image.onerror = () => {
      if (image.src.endsWith('/novel-cover-placeholder.webp')) finish(false);
      else image.src = '/novel-cover-placeholder.webp';
    };
    image.src = '/_next/image?url=' + encodeURIComponent(book.coverUrl) + '&w=384&q=75';
  }).then(ready => {
    image.onload = null; image.onerror = null;
    const rig = bookRigs[index];
    if (ready && !shelfDisposed && rig && book.coverImage === image) {
      const old = rig.coverTexture;
      const next = makeShelfCover(book);
      for (const material of rig.materials) if (material.map === old) { material.map = next; material.needsUpdate = true; }
      rig.coverTexture = next;
      old.dispose();
      requestFrame();
    }
    return ready;
  });
  pending.cancel = () => cancel();
  shelfCoverLoads.set(index, pending);
  return pending;
}

function prepareShelfCovers(center) {
  return Promise.all(shelfIndices(center).map(loadShelfCover));
}

function ensureShelfRig(index) {
  if (bookRigs[index]) return bookRigs[index];
  const rig = createBookRig(BOOKS[index], index);
  bookRigs[index] = rig;
  shelfStage.add(rig.root);
  snapRigToShelfSlot(rig, index);
  void loadShelfCover(index);
  return rig;
}

function releaseShelfRig(rig) {
  // Shared stock/edges and primitives belong to the full scene, not one volume.
  const sharedResources = new Set([...Object.values(shared), sharedPaperFaceTexture,
    sharedContactShadowTexture, ...Object.values(sharedPageEdgeTextures || {})]);
  const resources = new Set();
  rig.root.traverse(object => {
    if (object.geometry) resources.add(object.geometry);
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials.filter(Boolean)) {
      resources.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) resources.add(value);
    }
  });
  // Include authored page textures which may not currently be bound to a material.
  for (const value of Object.values(rig)) {
    if (value?.isTexture) resources.add(value);
    else if (Array.isArray(value)) for (const texture of value) if (texture?.isTexture) resources.add(texture);
  }
  rig.root.removeFromParent();
  for (const resource of resources) if (!sharedResources.has(resource)) resource.dispose();
}

function syncShelfRigs() {
  if (!shelfStage || shelfDisposed) return;
  const center = Math.round(position);
  if (center === shelfRigCenter) return;
  shelfRigCenter = center;
  const wanted = new Set(shelfIndices(position));
  bookRigs.forEach((rig, index) => {
    if (wanted.has(index) || rig === activeBook) return;
    releaseShelfRig(rig);
    delete bookRigs[index];
    const image = BOOKS[index].coverImage;
    shelfCoverLoads.get(index)?.cancel();
    if (image) { image.onload = null; image.onerror = null; image.src = ''; BOOKS[index].coverImage = null; }
    shelfCoverLoads.delete(index);
  });
  for (const index of wanted) ensureShelfRig(index);
  hitTargets = bookRigs.filter(Boolean).map(rig => rig.hit);
}

function shelfSetProgress(progress) {
  const next = clamp(Number(progress) || 0, 0, 1);
  if (shelfReady && next === shelfRequestedProgress) return;
  shelfRequestedProgress = next;
  if (!shelfReady || mode !== 'hero') return;
  targetPosition = shelfRequestedProgress * Math.max(0, BOOKS.length - 1);
  wheelIdle = 0;
  shelfMotionUntil = performance.now() + 800;
  requestFrame();
}

function shelfNotifyReady() {
  if (shelfDisposed) { disposeExperience(); return; }
  shelfReady = experience.classList.contains('webgl-ready');
  shelfSetProgress(shelfRequestedProgress);
  shelfPost({ action: shelfReady ? 'ready' : 'fallback', count: LIBRARY_ITEMS.length });
}

function shelfDispose() {
  if (shelfDisposed) return;
  shelfDisposed = true;
  shelfBindings.abort();
  for (const pending of shelfCoverLoads.values()) pending.cancel();
  window.removeEventListener('beforeunload', disposeExperience);
  for (const book of BOOKS) { if (book.coverImage) { book.coverImage.onload = null; book.coverImage.onerror = null; book.coverImage.src = ''; } }
  // The authored teardown does not own shadow framebuffers or Three's area-light LUTs.
  scene?.traverse(object => object.shadow?.dispose());
  for (const [name, value] of Object.entries(THREE.UniformsLib)) if (name.startsWith('LTC_') && value?.isTexture) value.dispose();
  // Authored teardown removes the original listeners, RAF, controls and WebGL resources.
  disposeExperience();
  for (const resource of Object.values(shared)) resource.dispose?.();
  for (const texture of [sharedPaperFaceTexture, sharedContactShadowTexture, ...Object.values(sharedPageEdgeTextures || {})]) texture?.dispose?.();
  shelfCoverLoads.clear();
  window.__suiseiShelf = null;
}

window.__suiseiShelf = {
  dispose: shelfDispose,
  status: () => ({ ready: shelfReady, mode, position, targetPosition, selectedIndex,
    readingOpen, currentSpread,
    title: BOOKS[selectedIndex].title, rigs: bookRigs.filter(Boolean).length,
    suspended, disposed: shelfDisposed, frames: Boolean(rafId),
    width: canvas.width, height: canvas.height, textures: renderer?.info.memory.textures,
    geometries: renderer?.info.memory.geometries, renderedFrames: shelfRenderedFrames,
    drawCalls: renderer?.info.render.calls, triangles: renderer?.info.render.triangles }),
};

window.addEventListener('message', event => {
  if (event.source !== window.parent || event.origin !== window.location.origin || event.data?.type !== 'suisei-shelf-host') return;
  if (event.data.action === 'progress') shelfSetProgress(event.data.progress);
  if (event.data.action === 'active') {
    const next = Boolean(event.data.active);
    if (shelfHostActive === next) return;
    shelfHostActive = next;
    suspended = document.hidden || !shelfHostActive;
    if (suspended) { if (rafId) cancelAnimationFrame(rafId); rafId = 0; }
    else if (shelfReady) { lastTime = performance.now(); shelfMotionUntil = lastTime + 800; requestFrame(); }
  }
  if (event.data.action === 'dispose') shelfDispose();
}, { signal: shelfBindings.signal });

experience.addEventListener('wheel', event => {
  if (mode !== 'hero') return;
  event.preventDefault(); event.stopImmediatePropagation();
  const scale = event.deltaMode === 1 ? 20 : event.deltaMode === 2 ? window.innerHeight : 1;
  shelfPost({ action: 'wheel', delta: (Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX) * scale });
}, { capture: true, passive: false, signal: shelfBindings.signal });

canvas.addEventListener('pointerdown', event => {
  if (mode === 'hero' && event.isPrimary && event.pointerType === 'touch') {
    shelfTouch = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, moved: false };
    canvas.setPointerCapture(event.pointerId);
  }
}, { capture: true, signal: shelfBindings.signal });
canvas.addEventListener('pointermove', event => {
  if (mode !== 'hero' || shelfTouch?.id !== event.pointerId) return;
  const dy = shelfTouch.y - event.clientY;
  const dx = shelfTouch.x - event.clientX;
  const distance = Math.max(Math.abs(event.clientY - shelfTouch.startY), Math.abs(event.clientX - shelfTouch.startX));
  if (distance > 8) shelfTouch.moved = true;
  if (shelfTouch.moved) shelfPost({ action: 'wheel', delta: Math.abs(dy) >= Math.abs(dx) ? dy : dx });
  shelfTouch.y = event.clientY; shelfTouch.x = event.clientX;
}, { capture: true, signal: shelfBindings.signal });
// Let shelf movement settle after hover without an endless rendering loop.
canvas.addEventListener('pointermove', () => { shelfMotionUntil = performance.now() + 500; }, { signal: shelfBindings.signal });
canvas.addEventListener('pointerleave', () => { shelfMotionUntil = performance.now() + 500; requestFrame(); }, { signal: shelfBindings.signal });
canvas.addEventListener('click', event => {
  if (shelfTouch?.moved) { event.preventDefault(); event.stopImmediatePropagation(); }
  shelfTouch = null;
}, { capture: true, signal: shelfBindings.signal });
canvas.addEventListener('pointercancel', () => { shelfTouch = null; }, { signal: shelfBindings.signal });

experience.addEventListener('click', event => {
  if (mode !== 'hero') return;
  const target = event.target.closest?.('#previous,#next,.marker');
  if (!target) return;
  event.preventDefault(); event.stopImmediatePropagation();
  const index = target.id === 'previous' ? Math.max(0, selectedIndex - 1)
    : target.id === 'next' ? Math.min(BOOKS.length - 1, selectedIndex + 1) : [...markers.children].indexOf(target);
  shelfPost({ action: 'select', index });
}, { capture: true, signal: shelfBindings.signal });
window.addEventListener('keydown', event => {
  if (mode !== 'hero' || event.metaKey || event.ctrlKey || event.altKey) return;
  if (['ArrowLeft', 'ArrowRight'].includes(event.key)) {
    event.preventDefault(); event.stopImmediatePropagation();
    shelfPost({ action: 'select', index: clamp(selectedIndex + (event.key === 'ArrowLeft' ? -1 : 1), 0, BOOKS.length - 1) });
  } else if (['ArrowUp','ArrowDown','PageUp','PageDown'].includes(event.key) || (event.key === ' ' && event.target === document.body)) {
    event.preventDefault(); event.stopImmediatePropagation();
    shelfPost({ action: 'wheel', delta: (['ArrowUp','PageUp'].includes(event.key) ? -1 : 1) * window.innerHeight * .7 });
  }
}, { capture: true, signal: shelfBindings.signal });

canvas.addEventListener('webglcontextlost', shelfFail, { signal: shelfBindings.signal });
window.addEventListener('error', shelfFail, { signal: shelfBindings.signal });
window.addEventListener('unhandledrejection', shelfFail, { signal: shelfBindings.signal });

document.querySelector('.editorial-identity strong').textContent = '物語の棚';
document.querySelector('.editorial-identity span').textContent = '推荐书架 · 把故事从书架上取下来';
document.querySelector('.editorial-index > span').textContent = '02 / SELECTED STORIES';
document.querySelector('.index-nav .microcopy').textContent = '向下滚动浏览 · 点击查看与阅读';
inspectButton.textContent = '查看这本书';
previousButton.setAttribute('aria-label', '上一本小说');
nextButton.setAttribute('aria-label', '下一本小说');
closeButton.setAttribute('aria-label', '放回书架');
loading.querySelector('p').textContent = '正在整理书架';
