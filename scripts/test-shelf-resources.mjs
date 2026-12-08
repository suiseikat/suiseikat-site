import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import * as THREE from '../public/vendor/three-r165/build/three.module.js';
import { register } from 'node:module';
register('./test-typescript-loader.mjs',import.meta.url);
const {buildCompleteShelfDocument}=await import('../lib/complete-shelf-document.ts');

// Exercise real Three meshes/ownership without a browser or WebGL context.
const source = await readFile('public/landing-pages/complete-shelf-library-bridge.js', 'utf8');
const head = source.slice(0, source.indexOf('\nwindow.__suiseiShelf = {'));
const books = Array.from({length:151}, (_, i) => ({id:String(i),title:'故事 '+i,color:'#354a61',width:1.2,height:1.8,depth:.2,coverUrl:'/novel-cover-placeholder.webp',palette:{shelfDark:'#333'}}));
const texture = new THREE.Texture();
const shared = {box:new THREE.BoxGeometry(1,1,1),plane:new THREE.PlaneGeometry(1,1)};
let geometryDisposals = 0;
Object.values(shared).forEach(g => g.addEventListener('dispose', () => geometryDisposals++));
const context = vm.createContext({THREE,AbortController,performance,setTimeout,clearTimeout,
  window:{location:{origin:'http://localhost'},parent:{postMessage(){}}},
  document:{createElement:()=>({getContext:()=>({fillRect(){},fillText(){},drawImage(){},createLinearGradient:()=>({addColorStop(){}})})})},
  BOOKS:books,bookRigs:[],shelfStage:new THREE.Group(),shared,
  sharedPaperFaceTexture:texture,sharedContactShadowTexture:texture,sharedPageEdgeTextures:{},
  makeContactShadowTexture:()=>texture,makeCoverTexture:()=>{throw Error('Heavy cover generator called');},
  createBookRig:null,snapRigToShelfSlot(){},renderer:null,position:0,selectedIndex:0,activeBook:null,
  hitTargets:[],mode:'hero',wheelIdle:0,targetPosition:0,
  clamp:(x,a,b)=>Math.min(b,Math.max(a,x)),mod:(x,n)=>(x%n+n)%n,
  requestFrame(){},__threeuiStorageImage:class {set src(x){this._src=x;}get src(){return this._src;}},
});
vm.runInContext(head+'\ncreateBookRig = createClosedShelfRig;',context);
let created = 0, released = 0;
const create = context.createClosedShelfRig;
context.createBookRig = (...args) => {
  const rig = create(...args); created++;
  assert.equal(rig.pagePivots.length,0);
  assert.equal(rig.materials.length,4);
  assert.ok(rig.root.children.length<=2);
  rig.coverTexture.addEventListener('dispose',()=>released++);
  return rig;
};
for (let i=0;i<151;i++) {
  context.position=i;
  context.syncShelfRigs();
  assert.ok(context.bookRigs.filter(Boolean).length<=7);
  const before=created;
  for(let j=0;j<10;j++)context.syncShelfRigs();
  assert.equal(created,before,'no rig churn while the nearest book is unchanged');
}
assert.equal(created-released,7,'evicted cover textures are released');
assert.equal(geometryDisposals,0,'shared geometry survives book eviction');
for(const rig of context.bookRigs.filter(Boolean))context.releaseShelfRig(rig);
assert.equal(created,released,'all book textures released');
assert.equal(geometryDisposals,0);
vm.runInContext('for(const load of shelfCoverLoads.values())load.cancel();',context);
await new Promise(resolve=>setImmediate(resolve));
for(const g of Object.values(shared))g.dispose();texture.dispose();
console.log(`PASS: 151-book traversal; ${created} lightweight rigs created and released; at most 7 live; no shared-geometry disposal or unchanged-index churn; pending loads canceled`);

const adapted=buildCompleteShelfDocument(await readFile('public/landing-pages/complete-shelf-v2.html','utf8'),source,[]);
function authoredFunction(name) {
  const start=adapted.indexOf('    function '+name+'('),end=adapted.indexOf('\n    function ',start+1);
  assert.ok(start>=0 && end>start);return adapted.slice(start,end);
}
const queue=[];
const scheduler=vm.createContext({rafId:0,suspended:false,shelfMotionUntil:800,lastTime:0,pointerDirty:false,
  mode:'hero',position:0,targetPosition:0,wheelIdle:0,reducedMotion:false,
  syncShelfRigs(){},updateShelfLayout(){},updateTransition(){},updateTheme:()=>false,
  renderer:{render(){}},scene:{},camera:{},
  shelfFrame:time=>vm.runInContext(`frame(${time})`,scheduler),
  requestAnimationFrame:callback=>{queue.push(callback);return 1;},
});
vm.runInContext(authoredFunction('requestFrame')+'\n'+authoredFunction('frame')+'\nrequestFrame();',scheduler);
for(let time=0;time<=1000 && queue.length;time+=16)queue.shift()(time);
assert.equal(queue.length,0,'normal-motion shelf stops requesting frames after it settles');
assert.equal(scheduler.rafId,0);
scheduler.suspended=true;
vm.runInContext('requestFrame();',scheduler);
assert.equal(queue.length,0,'hidden shelf cannot schedule animation');
console.log('PASS: idle and hidden scenes stop rendering even without reduced-motion enabled');
