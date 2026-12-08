import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

// Exact authored runtime version; downloaded files are not transformed.
const files = [
  ['https://cdn.jsdelivr.net/npm/three@0.165.0/build/three.module.js', 'public/vendor/three-r165/build/three.module.js'],
  ...['controls/OrbitControls.js', 'environments/RoomEnvironment.js', 'geometries/RoundedBoxGeometry.js', 'lights/RectAreaLightUniformsLib.js', 'utils/BufferGeometryUtils.js'].map(file => [`https://cdn.jsdelivr.net/npm/three@0.165.0/examples/jsm/${file}`, `public/vendor/three-r165/examples/jsm/${file}`]),
  ['https://cdn.jsdelivr.net/npm/three@0.165.0/LICENSE', 'public/vendor/three-r165/LICENSE'],
  ['https://ublctyddhtbgaersvxxb.supabase.co/storage/v1/object/public/threeui-media/scene-images/embedded/30536331bc911f1e9310f2ea44dca373201b83f2b11dac4434f8acf07018e963.webp', 'public/landing-pages/assets/complete-shelf-covers.webp'],
  ['https://ublctyddhtbgaersvxxb.supabase.co/storage/v1/object/public/threeui-media/scene-images/embedded/f64eba8c9996b77873bbd70424769bc2c399a8a5c1e2d28ecea2673728118f9f.webp', 'public/landing-pages/assets/complete-shelf-wood.webp'],
];
const manifest = {};
await Promise.all(files.map(async ([url, file]) => {
  let bytes = await readFile(file).catch(() => null);
  if (!bytes) {
    const alternatives = [url, url.replace('https://cdn.jsdelivr.net/npm/', 'https://unpkg.com/')];
    for (const candidate of alternatives) {
      try {
        const response = await fetch(candidate, { signal: AbortSignal.timeout(30000) });
        if (!response.ok) throw new Error(`${response.status}: ${candidate}`);
        bytes = Buffer.from(await response.arrayBuffer()); break;
      } catch (error) { if (candidate === alternatives.at(-1)) throw error; }
    }
  }
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, bytes);
  manifest[file] = createHash('sha256').update(bytes).digest('hex');
  console.log(`${file}: ${bytes.length} bytes`);
}));
await writeFile('public/landing-pages/complete-shelf-assets.json', JSON.stringify(manifest, null, 2) + '\n');
