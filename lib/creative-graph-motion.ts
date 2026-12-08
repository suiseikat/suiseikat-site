export type GraphPoint={x:number;y:number};
function phase(id:string){let hash=0;for(let i=0;i<id.length;i++)hash=(Math.imul(hash,31)+id.charCodeAt(i))|0;return(hash>>>0)%628/100;}
/** Bounded motion keeps the authored constellation readable and hit-testable. */
export function floatingPoint(node:GraphPoint&{id:string},time:number):GraphPoint{const p=phase(node.id);return{x:node.x+Math.sin(time*.52+p)*10,y:node.y+Math.cos(time*.43+p*1.7)*8};}
export function curveControl(from:GraphPoint,to:GraphPoint,id:string,time:number):GraphPoint{const dx=to.x-from.x,dy=to.y-from.y,length=Math.max(1,Math.hypot(dx,dy)),p=phase(id),bend=(p>3.14?-1:1)*(20+Math.sin(time*.38+p)*8);return{x:(from.x+to.x)/2-dy/length*bend,y:(from.y+to.y)/2+dx/length*bend};}
export function curvePoint(from:GraphPoint,control:GraphPoint,to:GraphPoint,t:number):GraphPoint{const u=1-t;return{x:u*u*from.x+2*u*t*control.x+t*t*to.x,y:u*u*from.y+2*u*t*control.y+t*t*to.y};}
export function curveDistance(point:GraphPoint,from:GraphPoint,control:GraphPoint,to:GraphPoint){let distance=Infinity,last=from;for(let i=1;i<=24;i++){const next=curvePoint(from,control,to,i/24),dx=next.x-last.x,dy=next.y-last.y,length=dx*dx+dy*dy,t=length?Math.max(0,Math.min(1,((point.x-last.x)*dx+(point.y-last.y)*dy)/length)):0;distance=Math.min(distance,Math.hypot(point.x-last.x-t*dx,point.y-last.y-t*dy));last=next;}return distance;}
export function particleProgress(time:number,index:number,id:string){return(time*.12+index*.5+phase(id)/6.28)%1;}
export type HoverTween={from:number;to:number;started:number};
export function hoverScale(tween:HoverTween|undefined,now:number){if(!tween)return 1;const t=Math.max(0,Math.min(1,(now-tween.started)/220)),ease=1-Math.pow(1-t,3);return tween.from+(tween.to-tween.from)*ease;}
