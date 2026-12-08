import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { register } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
register('./test-typescript-loader.mjs',import.meta.url);
const wallpaper=await import('../lib/wallpaper.ts');
assert.equal(wallpaper.wallpaperPolicy('static',false,false,true,false).motion,false);
assert.equal(wallpaper.wallpaperPolicy('dynamic',true,false,true,false).motion,false);
assert.equal(wallpaper.wallpaperPolicy('dynamic',false,true,true,false).motion,false);
assert.equal(wallpaper.wallpaperPolicy('dynamic',false,false,false,true).parallax,false);
assert.equal(wallpaper.wallpaperPolicy('dynamic',false,false,true,false).parallax,true);
assert.equal(wallpaper.wallpaperPolicy('dynamic',false,false,false,true).source,wallpaper.WALLPAPER_MOBILE);
assert.ok(Object.values(wallpaper.wallpaperParallax(500,300,1000,600)).every(value=>value===0));
const bounded=wallpaper.wallpaperParallax(-100,9000,1000,600);
assert.equal(Math.abs(bounded.x),8);assert.equal(Math.abs(bounded.y),5);
for(const [width,height] of [[320,568],[375,812],[390,844],[430,932],[700,900]]) {
 const imageWidth=height*16/9,position=wallpaper.wallpaperMobileFocus(width,height);
 const renderedHeroineX=imageWidth*.33-(imageWidth-width)*position/100;
 assert.ok(Math.abs(renderedHeroineX-width/2)<.01,'mobile centers the LEFT heroine rather than the complete image');
}
const source=await readFile('components/ambient-wallpaper.tsx','utf8');
const ast=ts.createSourceFile('ambient.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const effects=[];
function visit(node){if(ts.isCallExpression(node)&&node.expression.getText(ast)==='useEffect')effects.push(node.arguments[0]);ts.forEachChild(node,visit);}
visit(ast);assert.equal(effects.length,4);
const callback=ts.transpileModule('const setup = '+effects[1].getText(ast)+';', {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
function harness(motion=true){
 const handlers=new Map(),windowHandlers=new Map(),mediaHandlers=new Map(),attributes=new Map(),timers=new Map(),frames=new Map();
 let next=0,played=0,paused=0,loaded=0,overlay=false,rejectPlay=false,disconnected=false,mutate;
 class Element {
  constructor(covering=false){this.covering=covering;}
  matches(){return this.covering;}
  querySelector(){return null;}
 }
 const surface={dataset:{}},player={readyState:2,muted:false,paused:true,canPlayType:()=> 'probably',play:()=>{played++;if(rejectPlay)return Promise.reject(Error('blocked'));player.paused=false;return Promise.resolve();},pause:()=>{paused++;player.paused=true;},load:()=>{loaded++;},setAttribute:(k,v)=>attributes.set(k,v),removeAttribute:k=>attributes.delete(k),addEventListener:(k,v)=>mediaHandlers.set(k,v),removeEventListener:k=>mediaHandlers.delete(k)};
 const document={visibilityState:'visible',querySelector:()=>overlay?{}:null,addEventListener:(k,v)=>handlers.set(k,v),removeEventListener:k=>handlers.delete(k)};
 const context={root:{current:surface},video:{current:player},policy:{motion,source:wallpaper.WALLPAPER_DESKTOP},backdropBlocked:{current:false},backdropSelector:'.overlay',document,window:{addEventListener:(k,v)=>windowHandlers.set(k,v),removeEventListener:k=>windowHandlers.delete(k)},setTimeout:fn=>{timers.set(++next,fn);return next;},clearTimeout:id=>timers.delete(id),requestAnimationFrame:fn=>{frames.set(++next,fn);return next;},cancelAnimationFrame:id=>frames.delete(id),MutationObserver:class{constructor(fn){mutate=fn;}observe(){}disconnect(){disconnected=true;}},Element};
 const cleanup=vm.runInNewContext(callback+'setup();',context);
 const notifyMutation=(addedNodes,removedNodes)=>{mutate([{addedNodes,removedNodes}]);for(const [id,fn] of frames){frames.delete(id);fn();}};
 return {context,player,surface,attributes,timers,handlers,mediaHandlers,windowHandlers,cleanup,
  overlay:v=>{overlay=v;const element=new Element(true);notifyMutation(v?[element]:[],v?[]:[element]);}, append:()=>notifyMutation([new Element()],[]),
  reject:v=>{rejectPlay=v;},stats:()=>({played,paused,loaded,ready:surface.dataset.ready==='true',disconnected})};
}
const run=harness();assert.equal(run.attributes.size,0,'video does not download on first paint');
run.append();assert.equal(run.attributes.size,0,'unrelated UI mutations do not force an early video download');
assert.equal(run.timers.size,1);for(const timer of run.timers.values())timer();
assert.equal(run.attributes.get('src'),wallpaper.WALLPAPER_DESKTOP);
run.mediaHandlers.get('loadeddata')();await Promise.resolve();await Promise.resolve();assert.equal(run.stats().ready,true);assert.equal(run.surface.dataset.playing,'true');
assert.equal(run.stats().played,1,'the loaded event does not start duplicate playback');
run.append();assert.equal(run.stats().played,1,'unrelated UI mutations do not restart playback');
run.context.document.visibilityState='hidden';run.handlers.get('visibilitychange')();assert.equal(run.surface.dataset.playing,'false');
run.context.document.visibilityState='visible';run.overlay(true);assert.equal(run.surface.dataset.playing,'false');
run.overlay(false);await Promise.resolve();await Promise.resolve();assert.equal(run.surface.dataset.playing,'true');
run.windowHandlers.get('pagehide')();assert.equal(run.surface.dataset.playing,'false');
run.reject(true);run.windowHandlers.get('pageshow')();await Promise.resolve();await Promise.resolve();assert.equal(run.stats().ready,false,'autoplay rejection retains static image');
run.cleanup();assert.equal(run.attributes.size,0);assert.equal(run.handlers.size,0);assert.equal(run.mediaHandlers.size,0);assert.equal(run.stats().disconnected,true);
const still=harness(false);assert.equal(still.timers.size,0);assert.equal(still.attributes.size,0);assert.equal(still.stats().played,0);assert.equal(still.handlers.size,0);
const manifest=JSON.parse(await readFile('public/wallpapers/sakura-breeze-v1.json','utf8'));
assert.equal(createHash('sha256').update(await readFile('public/site-background-v2.webp')).digest('hex'),manifest.sourceSha256,'original image unchanged');
for(const clip of manifest.clips){const bytes=await readFile('public/wallpapers/'+clip.file);assert.equal(bytes.subarray(0,4).toString('hex'),'1a45dfa3');assert.equal(createHash('sha256').update(bytes).digest('hex'),clip.sha256);assert.equal(clip.seconds,8);assert.equal(clip.fps,24);assert.ok(bytes.length<6*1024*1024);}
const home=await readFile('app/page.tsx','utf8'),bookshelf=await readFile('app/bookshelf/page.tsx','utf8');
assert.ok(home.includes('<AmbientWallpaper />'));assert.ok(bookshelf.includes('<AmbientWallpaper variant="bookshelf" />'));
assert.ok(!source.includes('setInterval'));
console.log('PASS: motion preferences, reduced-motion/data-saving fallback, bounded pointer parallax; delayed video load, background/modal pause, autoplay fallback, complete cleanup; unchanged poster and verified 8-second media; home/bookshelf integration');
