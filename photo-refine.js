// Local, non-generative, edge-adaptive photo operations.
const clamp=(v,min=0,max=255)=>Math.max(min,Math.min(max,v));
function median(a){a.sort((x,y)=>x-y);return a[Math.floor(a.length/2)];}
export function smartAlpha(pixels,w,h,sensitivity=35){
 // Estimate a smooth background per row from both side margins. If a subject
 // reaches a frame edge, use the legacy/pipette mode and manual mask instead.
 const size=w*h, left=new Float32Array(h*3), right=new Float32Array(h*3);
 const inset=Math.max(2,Math.round(w*.015)), sampleN=Math.min(12,Math.max(3,Math.floor(w*.035)));
 for(let y=0;y<h;y++)for(let c=0;c<3;c++){
  const a=[],b=[];
  for(let x=inset;x<inset+sampleN;x++){
   a.push(pixels[(y*w+x)*4+c]);b.push(pixels[(y*w+w-1-x)*4+c]);
  }
  left[y*3+c]=median(a);right[y*3+c]=median(b);
 }
 const l=left.slice(),r=right.slice(),radius=Math.max(2,Math.round(h*.012));
 for(let y=0;y<h;y++)for(let c=0;c<3;c++){
  const a=[],b=[];for(let j=Math.max(0,y-radius);j<=Math.min(h-1,y+radius);j+=Math.max(1,Math.floor(radius/3))){a.push(l[j*3+c]);b.push(r[j*3+c]);}
  left[y*3+c]=median(a);right[y*3+c]=median(b);
 }
 const score=new Uint8Array(size),shadow=new Uint8Array(size),seen=new Uint8Array(size),queue=new Int32Array(size);
 let start=0,end=0;const threshold=clamp(21+sensitivity*.34,24,60);let coreTop=h,coreBottom=-1;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=y*w+x,o=i*4,ratio=x/Math.max(1,w-1); let diff=0;
  for(let c=0;c<3;c++)diff=Math.max(diff,Math.abs(pixels[o+c]-((1-ratio)*left[y*3+c]+ratio*right[y*3+c])));
  score[i]=Math.round(diff);if(diff>100){coreTop=Math.min(coreTop,y);coreBottom=Math.max(coreBottom,y);}
  const br=(1-ratio)*left[y*3]+ratio*right[y*3],bg=(1-ratio)*left[y*3+1]+ratio*right[y*3+1],bb=(1-ratio)*left[y*3+2]+ratio*right[y*3+2];
  const d0=br-pixels[o],d1=bg-pixels[o+1],d2=bb-pixels[o+2];
  if(Math.min(d0,d1,d2)>2 && Math.max(d0,d1,d2)-Math.min(d0,d1,d2)<22 && diff<=Math.min(87,threshold+45))shadow[i]=1;
 }
 function visit(i,from=-1){
  if(seen[i])return;
  const o=i*4,f=from*4;
  let step=0;if(from>=0)for(let c=0;c<3;c++)step=Math.max(step,Math.abs(pixels[o+c]-pixels[f+c]));
  if(pixels[o+3]<13||score[i]<=threshold||(shadow[i]&&step<=30&&coreBottom>coreTop&&Math.floor(i/w)>coreTop+(coreBottom-coreTop)*.72)){seen[i]=1;queue[end++]=i;}
 }
 for(let x=0;x<w;x++){visit(x);visit((h-1)*w+x);}
 for(let y=1;y<h-1;y++){visit(y*w);visit(y*w+w-1);}
 while(start<end){const i=queue[start++],x=i%w;if(x>0)visit(i-1,i);if(x<w-1)visit(i+1,i);if(i>=w)visit(i-w,i);if(i<size-w)visit(i+w,i);}
 if(end<size*.02||end>size*.97)return null;
 const alpha=new Uint8ClampedArray(size);alpha.fill(255);for(let i=0;i<end;i++)alpha[queue[i]]=0;
 // Clean very small isolated foreground regions without deleting the main object.
 const visited=new Uint8Array(size);let minSize=Math.max(8,Math.round(size*.000025));
 for(let i=0;i<size;i++){
  if(!alpha[i]||visited[i])continue; let s=0,e=0;queue[e++]=i;visited[i]=1;
  const add=j=>{if(alpha[j]&&!visited[j]){visited[j]=1;queue[e++]=j;}};
  while(s<e){const j=queue[s++],x=j%w;if(x>0)add(j-1);if(x<w-1)add(j+1);if(j>=w)add(j-w);if(j<size-w)add(j+w);}
  if(e<minSize)for(let j=0;j<e;j++)alpha[queue[j]]=0;
 }
 // Anti-alias just the immediate boundary, weighted by actual foreground contrast.
 const result=alpha.slice();
 for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
  const i=y*w+x; if(alpha[i]===0)continue;
  if(alpha[i-1]&&alpha[i+1]&&alpha[i-w]&&alpha[i+w])continue;
  const edge=clamp((score[i]-threshold*.55)/(threshold*1.38),.30,1);
  result[i]=Math.round(255*edge);
 }
 return result;
}
export function detailPixels(pixels,w,h,sharp=0,denoise=0){
 const out=new Uint8ClampedArray(pixels);
 if(!sharp&&!denoise)return out;
 const sm=clamp(denoise,0,40)/100, sh=clamp(sharp,0,60)/100;
 for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
  const i=(y*w+x)*4;if(pixels[i+3]<32)continue;
  for(let c=0;c<3;c++){
   const v=pixels[i+c],n=(pixels[i-4+c]+pixels[i+4+c]+pixels[i-w*4+c]+pixels[i+w*4+c])/4,d=v-n;
   // Mild noise reduction only on low-contrast pixels; bounded detail amplification.
   let value=v+(Math.abs(d)<12?-d*sm:0)+clamp(d,-22,22)*sh;
   out[i+c]=clamp(value);
  }
 }
 return out;
}
