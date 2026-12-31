export const imageFormats=[
 {id:'jpeg',ext:'jpg',mime:'image/jpeg',label:'JPG',description:'Основной формат Wildberries и Instagram. Хорошее соотношение размера и качества.'},
 {id:'png',ext:'png',mime:'image/png',label:'PNG',description:'Без потерь. Подходит для надписей и дальнейшей обработки.'},
 {id:'webp',ext:'webp',mime:'image/webp',label:'WebP',description:'Компактный формат для сайта PRODUCT.'},
 {id:'pdf',ext:'pdf',mime:'application/pdf',label:'PDF',description:'Одна фотография на листе A4, для печати и передачи.'},
 {id:'tiff',ext:'tiff',mime:'image/tiff',label:'TIFF',description:'8-битный RGB без сжатия, 300 dpi в метаданных. Удобно для дальнейшей обработки в Photoshop.'},
 {id:'bmp',ext:'bmp',mime:'image/bmp',label:'BMP',description:'24-битное несжатое изображение. Большой файл.'},
];
export const formatInfo=id=>imageFormats.find(f=>f.id===id);
const enc=new TextEncoder();
const ascii=s=>enc.encode(s);
function nativeBlob(c,mime,quality){
 return new Promise((resolve,reject)=>{
  try{c.toBlob(b=>b&&b.type===mime?resolve(b):reject(Error('Этот браузер не умеет сохранять '+mime+'.')),mime,quality);}catch(e){reject(e);}
 });
}
function tiff(c){
 const w=c.width,h=c.height,n=w*h*3,data=c.getContext('2d').getImageData(0,0,w,h).data;
 const count=14,ifd=8,bits=ifd+2+12*count+4,xres=bits+6,yres=xres+8,pix=yres+8,header=new ArrayBuffer(pix),v=new DataView(header);
 v.setUint8(0,73);v.setUint8(1,73);v.setUint16(2,42,true);v.setUint32(4,ifd,true);v.setUint16(ifd,count,true);
 const tags=[[256,4,1,w],[257,4,1,h],[258,3,3,bits],[259,3,1,1],[262,3,1,2],[273,4,1,pix],[274,3,1,1],[277,3,1,3],[278,4,1,h],[279,4,1,n],[282,5,1,xres],[283,5,1,yres],[284,3,1,1],[296,3,1,2]];
 tags.forEach(([tag,type,len,value],i)=>{const q=ifd+2+i*12;v.setUint16(q,tag,true);v.setUint16(q+2,type,true);v.setUint32(q+4,len,true);if(type===3&&len===1)v.setUint16(q+8,value,true);else v.setUint32(q+8,value,true);});
 v.setUint32(ifd+2+12*count,0,true);for(let i=0;i<3;i++)v.setUint16(bits+i*2,8,true);v.setUint32(xres,300,true);v.setUint32(xres+4,1,true);v.setUint32(yres,300,true);v.setUint32(yres+4,1,true);
 const rgb=new Uint8Array(n);for(let i=0,j=0;i<data.length;i+=4,j+=3){rgb[j]=data[i];rgb[j+1]=data[i+1];rgb[j+2]=data[i+2];}
 return new Blob([header,rgb],{type:'image/tiff'});
}
function bmp(c){
 const w=c.width,h=c.height,stride=(w*3+3)&~3,len=stride*h,header=new ArrayBuffer(54),v=new DataView(header);
 v.setUint16(0,0x4d42,true);v.setUint32(2,54+len,true);v.setUint32(10,54,true);v.setUint32(14,40,true);v.setInt32(18,w,true);v.setInt32(22,h,true);v.setUint16(26,1,true);v.setUint16(28,24,true);v.setUint32(34,len,true);v.setInt32(38,11811,true);v.setInt32(42,11811,true);
 const data=c.getContext('2d').getImageData(0,0,w,h).data,bgr=new Uint8Array(len);
 for(let y=0;y<h;y++){for(let x=0;x<w;x++){const src=(y*w+x)*4,dst=(h-1-y)*stride+x*3;bgr[dst]=data[src+2];bgr[dst+1]=data[src+1];bgr[dst+2]=data[src];}}
 return new Blob([header,bgr],{type:'image/bmp'});
}
async function pdf(c,quality){
 const jpeg=await nativeBlob(c,'image/jpeg',quality);
 const w=c.width,h=c.height,landscape=w>h,pw=landscape?841.89:595.28,ph=landscape?595.28:841.89,margin=24,scale=Math.min((pw-2*margin)/w,(ph-2*margin)/h),dw=w*scale,dh=h*scale,dx=(pw-dw)/2,dy=(ph-dh)/2;
 const parts=[];let offset=0;const offsets=[0];
 const push=b=>{if(typeof b==='string')b=ascii(b);parts.push(b);offset+=b.size??b.byteLength;};
 const obj=(i,body)=>{offsets[i]=offset;push(i+' 0 obj\n');push(body);push('\nendobj\n');};
 push('%PDF-1.4\n');push(Uint8Array.from([37,226,227,207,211,10]));
 obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
 obj(2,'<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
 obj(3,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+pw+' '+ph+'] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>');
 offsets[4]=offset;push('4 0 obj\n<< /Type /XObject /Subtype /Image /Width '+w+' /Height '+h+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.size+' >>\nstream\n');push(jpeg);push('\nendstream\nendobj\n');
 const body='q\n'+dw.toFixed(3)+' 0 0 '+dh.toFixed(3)+' '+dx.toFixed(3)+' '+dy.toFixed(3)+' cm\n/Im0 Do\nQ\n';obj(5,'<< /Length '+ascii(body).byteLength+' >>\nstream\n'+body+'endstream');
 const xref=offset;push('xref\n0 6\n0000000000 65535 f \n');for(let i=1;i<=5;i++)push(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
 push('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
 return new Blob(parts,{type:'application/pdf'});
}
export async function exportImage(canvas,id,preset='high'){
 const info=formatInfo(id);if(!info)throw Error('Неизвестный формат.');
 const q={max:{jpeg:.99,webp:97,avif:92},high:{jpeg:.96,webp:92,avif:83},compact:{jpeg:.86,webp:80,avif:65}}[preset]||{jpeg:.96,webp:92,avif:83};
 switch(id){
 case 'jpeg':return nativeBlob(canvas,info.mime,q.jpeg);
 case 'png':return nativeBlob(canvas,info.mime,1);
 case 'webp':return nativeBlob(canvas,info.mime,q.webp/100);
 case 'tiff':return tiff(canvas);
 case 'bmp':return bmp(canvas);
 case 'pdf':return pdf(canvas,q.jpeg);
 }
}
