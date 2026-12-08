import assert from 'node:assert/strict';
import { register } from 'node:module';
register('./test-typescript-loader.mjs', import.meta.url);
const music = await import('../lib/music-search.ts');
const song = { id: 123, name: '测试:歌曲', ar: [{ name: '歌手 / A' }], al: { name: '专辑', picUrl: 'http://p1.music.126.net/cover.jpg' }, dt: 185000 };
const paths = [];
const request = async path => {
  paths.push(path);
  if (path.startsWith('/cloudsearch')) return { code: 200, result: { songs: [song], songCount: 45 } };
  if (path.startsWith('/song/detail')) return { songs: [song] };
  return { data: { url: 'http://m7.music.126.net/audio.flac', type: 'flac', code: 200, size: 1234 } };
};
const results = await music.searchMusic(request, '雪 & 海', 20);
assert.equal(results.tracks[0].artists, '歌手 / A');
assert.equal(results.tracks[0].cover, 'https://p1.music.126.net/cover.jpg');
assert.equal(results.offset, 20);
assert.ok(paths[0].includes('keywords=%E9%9B%AA%20%26%20%E6%B5%B7'));
await assert.rejects(music.searchMusic(request, '', 0));
await assert.rejects(music.searchMusic(request, 'a', 1));
for (const bad of ['1e5', '-1', '1&cookie=secret', '9999999999999999', null]) assert.throws(() => music.musicId(bad));
assert.throws(() => music.musicFormat('wav'));
const file = await music.prepareMusicDownload(request, 123, 'flac');
assert.equal(file.filename, '测试-歌曲 - 歌手 - A.flac');
assert.doesNotThrow(() => encodeURIComponent(music.musicFileName('a'.repeat(119) + '🎵', '歌手', 'mp3')));
assert.equal(file.url, 'https://m7.music.126.net/audio.flac');
assert.ok(paths.some(path => path.includes('level=lossless&unblock=false')));
await assert.rejects(music.prepareMusicDownload(request, 123, 'mp3'), /暂未提供 MP3/);
for (const data of [{ url: null }, { url: file.url, type: 'flac', freeTrialInfo: {} }]) {
  await assert.rejects(music.prepareMusicDownload(async path => path.startsWith('/song/detail') ? { songs: [song] } : { data }, 123, 'flac'), error => error.status === 403);
}
for (const url of ['https://127.0.0.1/a', 'https://music.126.net.attacker.test/a', 'https://user:password@m7.music.126.net/a', 'file:///a', 'https://m7.music.126.net:444/a']) assert.throws(() => music.musicCdnUrl(url));
const ticket = music.createMusicTicket(file);
assert.ok(!JSON.stringify(ticket).includes('m7.music'));
const key = new URL(ticket.url, 'https://example.test').searchParams.get('ticket');
assert.equal(music.takeMusicTicket(key).filename, file.filename);
assert.throws(() => music.takeMusicTicket(key), error => error.status === 410);

const originalFetch = globalThis.fetch;
try {
  // Deliberately split the file signature across stream chunks.
  globalThis.fetch = async () => new Response(new ReadableStream({ start(control) { for (const byte of [102, 76, 97, 67, 1, 2]) control.enqueue(Uint8Array.of(byte)); control.close(); } }));
  const response = await music.streamMusicFile({ ...file, expires: Date.now() + 1000 }, new AbortController().signal);
  assert.equal(response.headers.get('content-type'), 'audio/flac');
  assert.ok(response.headers.get('content-disposition').includes(encodeURIComponent('测试-歌曲')));
  assert.equal((await response.arrayBuffer()).byteLength, 6);
  globalThis.fetch = async () => new Response('<html>denied</html>');
  await assert.rejects(music.streamMusicFile({ ...file, expires: Date.now() + 1000 }, new AbortController().signal), /文件内容/);
  globalThis.fetch = async () => new Response(null, { status: 302, headers: { Location: 'http://127.0.0.1/private' } });
  await assert.rejects(music.streamMusicFile({ ...file, expires: Date.now() + 1000 }, new AbortController().signal), /不支持/);
} finally { globalThis.fetch = originalFetch; }
console.log('PASS: real music search normalization, bounded pagination, download permissions/trials, genuine format, safe filenames, expiring single-use tickets, streaming split signatures, invalid-content and redirect rejection');
