import test from 'node:test';
import assert from 'node:assert/strict';
import {smartAlpha,detailPixels} from './photo-refine.js';
test('synthetic rectangular product remains opaque on neutral gradient',()=>{
 const w=100,h=100,p=new Uint8ClampedArray(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4;const foreground=x>=30&&x<70&&y>=20&&y<80;const bg=200+Math.floor(y/4);
 p[i]=foreground?32:bg;p[i+1]=foreground?72:bg;p[i+2]=foreground?110:bg;p[i+3]=255;}
 const m=smartAlpha(p,w,h,35);assert(m);assert.equal(m[0],0);assert.equal(m[50*w+50],255);
 for(let y=23;y<77;y++)for(let x=33;x<67;x++)assert.equal(m[y*w+x],255);
});
test('detail correction keeps dimensions and alpha; zero settings preserve pixels',()=>{
 const p=Uint8ClampedArray.from([42,22,7,210,88,105,120,255]);
 assert.deepEqual(detailPixels(p,2,1,0,0),p);
 assert.equal(detailPixels(p,2,1,25,12).length,p.length);
});
