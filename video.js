import {saveDraft,readDraft} from "./drafts.js";
const $=id=>document.getElementById(id);
const canvas=$('video-canvas'), ctx=canvas.getContext('2d',{alpha:false});
const source=$('source-video'), audio=$('source-audio');
const formats={reels:[1080,1920],wb:[900,1200],wbwide:[1200,900],site:[1080,1080],wide:[1920,1080]};
const brandMark=new Image();brandMark.src='./mark.svg';
const clips=[]; let selected=null, seq=0, position=0, playback=null, exporting=false, loading=false, audioFile=null, audioURL=null, outURL=null, recorder=null, audioGraph=null, audioGraphFailure=false, frameVersion=0;
const maxDuration=120, maxBytes=150*1024*1024;
const videoClipControls=['clip-in','clip-out','clip-fit','clip-title','clip-caption','clip-bright','clip-contrast','clip-saturation','clip-volume','clip-transition','title-position','title-style','title-motion','title-start','title-end','title-scale','clip-logo'];
const clipValue=()=>clips.find(c=>c.id===selected);
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const length=c=>Math.max(0,c.out-c.in);
const total=()=>clips.reduce((n,c)=>n+length(c),0);
const titleRange=c=>{const d=length(c);return [clamp(Number(c.titleStart)||0,0,d),c.titleEnd==null?d:clamp(Number(c.titleEnd)||0,0,d)];};
const offset=clip=>clips.slice(0,clips.indexOf(clip)).reduce((n,c)=>n+length(c),0);
const time=t=>{ t=Math.max(0,t||0); return String(Math.floor(t/60)).padStart(2,'0')+':'+(t%60).toFixed(1).padStart(4,'0'); };
const status=(s,error=false)=>{ $('video-status').textContent=s; $('video-status').dataset.error=String(error); };
const mimes=[
 ['video/mp4;codecs=avc1.640028,mp4a.40.2','MP4 · H.264/AAC'],
 ['video/mp4;codecs=avc1.42E01E,mp4a.40.2','MP4 · H.264/AAC'],
 ['video/mp4','MP4 · кодек браузера'],
 ['video/webm;codecs=vp8,opus','WebM · VP8'],
 ['video/webm;codecs=vp9,opus','WebM · VP9'],
 ['video/webm','WebM']
];
const support=()=>typeof MediaRecorder!=='undefined'&&typeof canvas.captureStream==='function';
const supportedMime=()=> support()?mimes.filter(([m])=>!MediaRecorder.isTypeSupported||MediaRecorder.isTypeSupported(m)):[];
for(const [m,label] of supportedMime()){const o=document.createElement('option');o.value=m;o.textContent=label;$('video-container').append(o);}
const filterSupport='filter' in ctx; $('video-filter-note').hidden=filterSupport;
function setFormat(){const [w,h]=formats[$('video-format').value];canvas.width=w;canvas.height=h;$('video-dimensions').textContent=w+' × '+h;paintEmpty();}
function paintEmpty(){ctx.fillStyle='#121416';ctx.fillRect(0,0,canvas.width,canvas.height);}
function locate(t){let pos=0;for(let i=0;i<clips.length;i++){const c=clips[i],d=length(c);if(t<pos+d-.00001||i===clips.length-1) return {clip:c,local:clamp(t-pos,0,Math.max(0,d-.01)),index:i};pos+=d;}return null;}
function updateClock(){const d=total(); position=clamp(position,0,d);$('video-clock').textContent=time(position)+' / '+time(d);$('video-scrub').max=d;$('video-scrub').value=position;$('timeline-duration').textContent=d.toFixed(1)+' сек.';$('timeline-ruler-end').textContent=time(d);}
function button(text,action,disabled=false,label=text){const b=document.createElement('button');b.type='button';b.textContent=text;b.setAttribute('aria-label',label);b.disabled=disabled;b.onclick=action;return b;}
function updateUI(){
 const d=total(), c=clipValue(), locked=exporting||loading;
 $('clips-empty').hidden=clips.length>0;
 $('video-placeholder').hidden=clips.length>0;
 const list=$('clip-list'), track=$('timeline-track'), titleTrack=$('title-track');
 list.replaceChildren();track.replaceChildren();titleTrack.replaceChildren();titleTrack.hidden=!clips.some(c=>(c.title||c.caption)&&titleRange(c)[1]>titleRange(c)[0]);
 if(!clips.length){const e=document.createElement('span');e.className='track-empty';e.textContent='Видеодорожка';track.append(e);}
 clips.forEach((cl,i)=>{
  const row=document.createElement('div');row.className='clip-row'+(cl.id===selected?' is-selected':'');
  const entry=button('',()=>selectClip(cl.id),locked,'Выбрать клип '+(i+1)+': '+cl.name);entry.className='clip-entry';
  const index=document.createElement('span');index.className='clip-index';index.textContent=String(i+1).padStart(2,'0');
  const detail=document.createElement('span');detail.textContent=cl.name+' · '+length(cl).toFixed(1)+'с';entry.append(index,detail);row.append(entry);
  const controls=document.createElement('div');controls.className='clip-controls';
  controls.append(button('←',()=>moveClip(i,-1),locked||i===0,'Передвинуть клип '+(i+1)+' раньше'),button('→',()=>moveClip(i,1),locked||i===clips.length-1,'Передвинуть клип '+(i+1)+' позже'),button('×',()=>removeClip(i),locked,'Убрать клип '+(i+1)+' из проекта'));
  row.append(controls);list.append(row);
  const b=button((i+1)+' · '+cl.name,()=>selectClip(cl.id),locked);b.className='timeline-clip';b.style.setProperty('--length',String(length(cl)));b.setAttribute('aria-pressed',String(cl.id===selected));track.append(b);
  const cell=document.createElement('div');cell.className='title-cell';cell.style.setProperty('--length',String(length(cl)));
  const [a,z]=titleRange(cl);if((cl.title||cl.caption)&&z>a){
   const tb=button(cl.title||cl.caption,()=>{selectClip(cl.id);position=offset(cl)+(a+z)/2;updateUI();seekPreview();},locked,'Титр '+(i+1)+': '+(cl.title||cl.caption));
   tb.className='title-segment';tb.style.left=(100*a/length(cl))+'%';tb.style.width=(100*(z-a)/length(cl))+'%';cell.append(tb);
  }titleTrack.append(cell);
 });
 $('clip-controls').disabled=!c||locked;
 $('clip-name').textContent=c?c.name+' · исходник '+time(c.duration):'Выберите клип';
 if(c){
  $('clip-in').value=c.in.toFixed(2);$('clip-in').max=Math.max(0,c.out-.2);
  $('clip-out').value=c.out.toFixed(2);$('clip-out').max=c.duration;$('clip-out').min=c.in+.2;
  for(const [id,key] of [['clip-fit','fit'],['clip-title','title'],['clip-caption','caption'],['clip-bright','bright'],['clip-contrast','contrast'],['clip-volume','volume'],['clip-transition','transition']]) $(id).value=c[key];
  $('clip-bright-label').textContent=c.bright;$('clip-contrast-label').textContent=c.contrast;$('clip-volume-label').textContent=c.volume+'%';
  $('clip-saturation').value=c.saturation??0;$('clip-saturation-label').textContent=c.saturation??0;
  $('title-position').value=c.titlePosition||'bottom';$('title-style').value=c.titleStyle||'dark';$('title-motion').value=c.titleMotion||'none';
  $('title-start').value=titleRange(c)[0].toFixed(2);$('title-start').max=length(c);
  $('title-end').value=c.titleEnd==null?'':titleRange(c)[1].toFixed(2);$('title-end').max=length(c);$('title-scale').value=c.titleScale??100;$('title-scale-label').textContent=(c.titleScale??100)+'%';
  $('clip-logo').checked=Boolean(c.logo);$('title-preview').disabled=locked||!(c.title||c.caption);
 }
 if(!filterSupport){$('clip-bright').disabled=true;$('clip-contrast').disabled=true;$('clip-saturation').disabled=true;$('color-reset').disabled=true;}
 $('video-input').disabled=locked||clips.length>=12; $('video-add').disabled=$('video-add-quick').disabled=$('video-input').disabled;
 $('demo-video').disabled=locked||clips.length>0;
 $('preview-play').disabled=locked||!clips.length||Boolean(playback);
 $('preview-stop').disabled=locked||!clips.length;
 $('video-scrub').disabled=locked||!clips.length;
 $('audio-input').disabled=locked;$('audio-add').disabled=locked;$('audio-volume').disabled=locked||!audioFile;
 $('remove-audio').hidden=!audioFile;$('remove-audio').disabled=locked;
 $('audio-track').hidden=!audioFile;$('audio-name').textContent=audioFile?audioFile.name:'Дополнительный звук не выбран.';
 $('video-format').disabled=locked;$('video-quality').disabled=locked;$('video-container').disabled=locked;
 $('export-video').disabled=locked||!support()||d<=0||d>maxDuration||Boolean(playback);
 $('cancel-export').hidden=!exporting;
 $('video-save').disabled=locked||!clips.length; $('video-restore').disabled=locked;
 updateClock();
}
function pauseSources(){source.pause();audio.pause();}
function cancelPlay({reset=false}={}){
 if(playback){playback.cancelled=true; playback=null;}
 frameVersion++;pauseSources();
 if(reset)position=0;
}
function selectClip(id){if(exporting)return;cancelPlay();selected=id;const c=clipValue();position=c?offset(c):0;updateUI();seekPreview();}
function moveClip(i,delta){if(exporting)return;cancelPlay();const j=i+delta;if(j<0||j>=clips.length)return;const [c]=clips.splice(i,1);clips.splice(j,0,c);selected=c.id;position=offset(c);updateUI();invalidateOutput();seekPreview();}
function removeClip(i){if(exporting)return;cancelPlay();const [c]=clips.splice(i,1);if(c.url&&!clips.some(x=>x.url===c.url)){if(source.src===c.url){source.removeAttribute('src');source.load();}URL.revokeObjectURL(c.url);}selected=clips[Math.min(i,clips.length-1)]?.id??null;position=selected?offset(clipValue()):0;invalidateOutput();updateUI();seekPreview();}
function invalidateOutput(){if(outURL){URL.revokeObjectURL(outURL);outURL=null;$('video-download').hidden=true;$('video-download').removeAttribute('href');}}
function waitEvent(el,event,ms=10000){return new Promise((res,rej)=>{let timer;const done=()=>{clearTimeout(timer);el.removeEventListener(event,ok);el.removeEventListener('error',bad);};const ok=()=>{done();res();};const bad=()=>{done();rej(new Error('Браузер не смог прочитать медиафайл.'));};el.addEventListener(event,ok,{once:true});el.addEventListener('error',bad,{once:true});timer=setTimeout(()=>{done();rej(new Error('Медиафайл не открылся вовремя. Попробуйте другой формат.'));},ms);});}
async function openMedia(el,url,kind='video'){
 if(el.src!==url||el.readyState<1){
  el.src=url;el.preload=(el===source||el===audio)?'auto':'metadata';const ready=waitEvent(el,'loadedmetadata');el.load();await ready;
 }
 if(!Number.isFinite(el.duration)||el.duration<=0)throw new Error('Не удалось определить длительность файла.');
 if(kind==='video'&&(!el.videoWidth||!el.videoHeight))throw new Error('В файле не найдено изображение.');
}
async function seek(el,t){
 t=clamp(t,0,Math.max(0,el.duration-.025));
 if(Math.abs(el.currentTime-t)>.025||el.seeking){const done=waitEvent(el,'seeked');el.currentTime=t;await done;}
 if(el.readyState<2)await waitEvent(el,'loadeddata');
}
function makeClip(name,url,dur,bytes=0,kind='media',sample=0){return {id:++seq,name,url,duration:dur,in:0,out:dur,bytes,kind,sample,fit:'contain',title:'',caption:'',titlePosition:'bottom',titleStyle:'dark',titleMotion:'none',titleStart:0,titleEnd:null,titleScale:100,logo:false,bright:0,contrast:0,saturation:0,volume:100,transition:'cut'};}
async function addFiles(files){
 if(exporting||loading||!files?.length)return;
 cancelPlay();loading=true;updateUI();let errors=[];
 try{
  for(const f of files){
   if(clips.length>=12){errors.push('Достигнут лимит 12 клипов.');break;}
   const unique=new Map(clips.filter(x=>x.url).map(x=>[x.url,x.bytes]));
   if(f.size+Array.from(unique.values()).reduce((a,b)=>a+b,0)>maxBytes){errors.push('Лимит исходников 150 МБ.');continue;}
   const url=URL.createObjectURL(f), v=document.createElement('video');v.playsInline=true;
   try{await openMedia(v,url);const cl=makeClip(f.name,url,v.duration,f.size);cl.file=f;clips.push(cl);selected=cl.id;}
   catch(e){URL.revokeObjectURL(url);errors.push(f.name+': '+e.message);}
   finally{v.pause();v.removeAttribute('src');v.load();}
  }
 } finally{loading=false;updateUI();if(clipValue()){position=offset(clipValue());seekPreview();}invalidateOutput();status(errors.length?errors.join(' '):'Клипы добавлены. Настройте монтаж и проверьте предпросмотр.',Boolean(errors.length));}
}
$('video-add').onclick=$('video-add-quick').onclick=()=>{$('video-input').click();};
$('audio-add').onclick=()=>{$('audio-input').click();};
$('video-input').onchange=e=>{addFiles([...e.target.files]);e.target.value='';};
$('demo-video').onclick=async()=>{
 if(exporting||clips.length||loading)return;
 $('demo-video').disabled=true;status('Открываю две тестовые видеодорожки…');
 if(!clips.length){
  clips.push(makeClip('ТЕСТ · Кадр 1',null,2,0,'sample',1),makeClip('ТЕСТ · Кадр 2',null,2,0,'sample',2));
 }
 clips[0].title='ПРИМЕР МОНТАЖА';clips[0].caption='Тестовая графика, не товар';
 if(clips[1]){clips[1].title='PRODUCT STUDIO';clips[1].caption='Тестовая экспортируемая сцена';clips[1].transition='fade';}
 selected=clips[0].id;position=0;
 status(clips.every(c=>c.kind==='media')?'Тестовый проект: два реальных синтетических видеоклипа, без музыки.':'Тестовый проект с двумя синтетическими сценами, без внешних материалов.');
 updateUI();seekPreview();
};
$('audio-input').onchange=async e=>{
 const f=e.target.files[0];e.target.value='';if(!f||exporting)return;cancelPlay();if(f.size>25*1024*1024){status('Размер звука должен быть не больше 25 МБ.',true);return;}
 const url=URL.createObjectURL(f);const prev=audioURL;
 try{await openMedia(audio,url,'audio');if(prev)URL.revokeObjectURL(prev);audioFile=f;audioURL=url;invalidateOutput();status('Звуковая дорожка добавлена.');}
 catch(err){URL.revokeObjectURL(url);if(prev){audio.src=prev;audio.load();}else{audio.removeAttribute('src');audio.load();}status(err.message,true);}
 updateUI();
};
$('remove-audio').onclick=()=>{if(exporting)return;cancelPlay();if(audioURL)URL.revokeObjectURL(audioURL);audioFile=null;audioURL=null;audio.removeAttribute('src');audio.load();invalidateOutput();updateUI();};
$('audio-volume').oninput=()=>{$('audio-volume-value').textContent=$('audio-volume').value+'%';applyAudio(clipValue());invalidateOutput();};
function updateSelected(){
 if(exporting)return; const c=clipValue();if(!c)return;cancelPlay();invalidateOutput();
 const a=Number($('clip-in').value),b=Number($('clip-out').value);
 if(Number.isFinite(a)&&Number.isFinite(b)&&b-a>=.2&&a>=0&&b<=c.duration+.001){c.in=a;c.out=Math.min(b,c.duration);}
 else{status('Укажите допустимые границы клипа: не менее 0,2 секунды.',true);}
 for(const [id,key] of [['clip-fit','fit'],['clip-title','title'],['clip-caption','caption'],['clip-transition','transition']])c[key]=$(id).value;
 for(const [id,key] of [['clip-bright','bright'],['clip-contrast','contrast'],['clip-saturation','saturation'],['clip-volume','volume'],['title-scale','titleScale']])c[key]=Number($(id).value);
 c.titlePosition=$('title-position').value;c.titleStyle=$('title-style').value;c.titleMotion=$('title-motion').value;c.logo=$('clip-logo').checked;
 const ts=clamp(Number($('title-start').value)||0,0,length(c)),te=$('title-end').value===''?null:clamp(Number($('title-end').value)||0,0,length(c));
 if(te===null||te>ts){c.titleStart=ts;c.titleEnd=te;}
 else{status('Конец титра должен быть позже начала.',true);}
 position=clamp(position,offset(c),offset(c)+length(c));updateUI();seekPreview();
}
for(const id of videoClipControls) $(id).addEventListener('change',updateSelected);
for(const [id,lab] of [['clip-bright','clip-bright-label'],['clip-contrast','clip-contrast-label'],['clip-saturation','clip-saturation-label'],['title-scale','title-scale-label'],['clip-volume','clip-volume-label']]) $(id).addEventListener('input',()=>{$(lab).textContent=$(id).value+((id==='clip-volume'||id==='title-scale')?'%':'');});
$('color-reset').onclick=()=>{
 const c=clipValue();if(!c||exporting)return;cancelPlay();c.bright=0;c.contrast=0;c.saturation=0;invalidateOutput();updateUI();seekPreview();status('Цветокоррекция сброшена.');
};
$('title-preview').onclick=()=>{
 const c=clipValue();if(!c||exporting)return;cancelPlay();const [a,z]=titleRange(c);position=offset(c)+(a+z)/2;updateUI();seekPreview();status('Предпросмотр титра на монтажной шкале.');
};
$('split-clip').onclick=()=>{
 if(exporting||clips.length>=12)return;const c=clipValue();if(!c)return;const loc=position-offset(c)+c.in;
 if(loc<c.in+.2||loc>c.out-.2){status('Передвиньте курсор внутрь выбранного клипа — минимум 0,2 с от краёв.',true);return;}
 cancelPlay();const [titleA,titleZ]=titleRange(c), firstLength=loc-c.in,oldDuration=length(c);const second={...c,id:++seq,in:loc};c.out=loc;
 const localize=(clip,a,z)=>{const from=Math.max(titleA,a),to=Math.min(titleZ,z);if(to<=from){clip.title='';clip.caption='';clip.titleStart=0;clip.titleEnd=null;}else{clip.titleStart=from-a;clip.titleEnd=to-a;}};
 localize(c,0,firstLength);localize(second,firstLength,oldDuration);clips.splice(clips.indexOf(c)+1,0,second);selected=second.id;invalidateOutput();updateUI();seekPreview();status('Клип разделён. Обе части ссылаются на один исходник.');
};
function ensureAudio(){
 if(audioGraphFailure)return Promise.resolve();
 if(!audioGraph){try{
  const AC=window.AudioContext||window.webkitAudioContext;if(!AC)throw Error('AudioContext unsupported');
  const ac=new AC(), dest=ac.createMediaStreamDestination(), speaker=ac.createGain(), clipGain=ac.createGain(), musicGain=ac.createGain();
  const videoNode=ac.createMediaElementSource(source), audioNode=ac.createMediaElementSource(audio);
  videoNode.connect(clipGain);audioNode.connect(musicGain);clipGain.connect(dest);musicGain.connect(dest);clipGain.connect(speaker);musicGain.connect(speaker);speaker.connect(ac.destination);
  audioGraph={ac,dest,speaker,clipGain,musicGain};
 }catch(e){audioGraphFailure=true;audioGraph=null;}}
 return audioGraph?audioGraph.ac.resume():Promise.resolve();
}
function applyAudio(c,muted=exporting){
 const v=(c?.volume??100)/100, a=Number($('audio-volume').value)/100;
 if(audioGraph){audioGraph.clipGain.gain.value=v;audioGraph.musicGain.gain.value=a;audioGraph.speaker.gain.value=muted?0:1;}
 else{source.volume=v;audio.volume=a;}
}
function paint(c,local){
 const w=canvas.width,h=canvas.height,d=length(c);
 ctx.save();ctx.filter='none';ctx.fillStyle='#111318';ctx.fillRect(0,0,w,h);
 if(c.kind==='sample'){
  ctx.fillStyle=c.sample===1?'#293648':'#522f2c';ctx.fillRect(0,0,w,h);
  ctx.fillStyle=c.sample===1?'#e9dfbb':'#f6a080';const s=Math.min(w,h)*.45;const x=w/2-s/2+(local/d-.5)*w*.14;ctx.fillRect(x,h*.36,s,s);
  ctx.fillStyle='#f6f5f4';ctx.font='700 '+Math.round(w*.055)+'px system-ui';ctx.textAlign='center';ctx.fillText('ТЕСТОВЫЙ КАДР '+c.sample,w/2,h*.19,w*.9);
 } else if(source.readyState>=2&&source.videoWidth){
  const sw=source.videoWidth,sh=source.videoHeight,scale=c.fit==='cover'?Math.max(w/sw,h/sh):Math.min(w/sw,h/sh),dw=sw*scale,dh=sh*scale;
  if(filterSupport)ctx.filter='brightness('+(100+c.bright)+'%) contrast('+(100+c.contrast)+'%) saturate('+(100+(c.saturation||0))+'%)';
  ctx.drawImage(source,(w-dw)/2,(h-dh)/2,dw,dh);ctx.filter='none';
 }
 const [titleA,titleZ]=titleRange(c);
 if((c.title||c.caption)&&local>=titleA&&local<=titleZ&&titleZ>titleA){
  ctx.save();
  const anim=c.titleMotion||'none',fade=Math.min(.24,(titleZ-titleA)/3);
  let alpha=1;if(anim!=='none'&&fade>0)alpha=clamp(Math.min((local-titleA)/fade,(titleZ-local)/fade),0,1);
  const size=Math.max(16,Math.min(w*.061,h*.082))*clamp((c.titleScale??100)/100,.7,1.3);
  const pad=Math.max(12,Math.min(w,h)*.033),boxH=Math.max(size*2+pad*2,h*.18),x=w*.055,bw=w*.89;
  let y=c.titlePosition==='top'?h*.075:c.titlePosition==='center'?(h-boxH)/2:h*.93-boxH;
  if(anim==='slide')y+=(1-alpha)*h*.025;
  ctx.globalAlpha=alpha;
  const style=c.titleStyle||'dark',light=style==='light',plain=style==='plain';
  if(!plain){ctx.fillStyle=light?'rgba(255,255,255,.95)':style==='red'?'rgba(136,38,30,.94)':'rgba(15,18,22,.86)';ctx.fillRect(x,y,bw,boxH);}
  else{ctx.shadowColor='rgba(0,0,0,.9)';ctx.shadowBlur=Math.max(5,size*.25);ctx.shadowOffsetY=2;}
  const accent=light?'#ad3525':style==='red'?'#fff':'#ff8170';
  ctx.fillStyle=accent;ctx.fillRect(x+pad,y+pad*.65,Math.min(w*.10,90),Math.max(3,pad*.17));
  ctx.textAlign='left';ctx.textBaseline='top';ctx.fillStyle=light?'#171a1e':'#fff';
  ctx.font='700 '+Math.round(size)+'px system-ui';ctx.fillText(c.title||'',x+pad,y+pad*1.15,bw-pad*2);
  ctx.font='500 '+Math.round(size*.67)+'px system-ui';ctx.fillText(c.caption||'',x+pad,y+pad*1.15+size*1.18,bw-pad*2);
  ctx.restore();
 }
 if(c.logo&&brandMark.complete&&brandMark.naturalWidth){const side=Math.max(30,Math.min(w,h)*.10);ctx.drawImage(brandMark,w-side-w*.045,c.titlePosition==='top'?h*.965-side:h*.035,side,side);}
 if(c.transition==='fade'){const f=Math.min(.25,d/3), amount=Math.max(0,1-local/f,1-(d-local)/f);ctx.fillStyle='rgba(0,0,0,'+clamp(amount,0,1)+')';ctx.fillRect(0,0,w,h);}
 ctx.restore();
}
async function prepare(c,local){
 if(c.kind==='media'){await openMedia(source,c.url);await seek(source,c.in+local);}
 else source.pause();applyAudio(c);paint(c,local);
}
async function seekPreview(){
 if(exporting||playback||$('video-workspace').hidden)return;
 const ticket=++frameVersion,at=locate(position);
 if(!at){paintEmpty();return;}
 try{if(at.clip.kind==='media'){await openMedia(source,at.clip.url);if(ticket!==frameVersion)return;await seek(source,at.clip.in+at.local);}if(ticket===frameVersion&&!playback&&!exporting)paint(at.clip,at.local);}
 catch(e){if(ticket===frameVersion)status(e.message,true);}
}
$('video-scrub').oninput=e=>{if(exporting)return;cancelPlay();position=Number(e.target.value);const at=locate(position);if(at)selected=at.clip.id;updateUI();seekPreview();};
$('preview-stop').onclick=()=>{if(exporting)return;cancelPlay({reset:true});if(clips.length)selected=clips[0].id;updateUI();seekPreview();};
$('video-format').onchange=()=>{cancelPlay();setFormat();invalidateOutput();updateUI();seekPreview();};
$('video-quality').onchange=invalidateOutput;$('video-container').onchange=invalidateOutput;
window.addEventListener('product-studio-community:mode',()=>{if(!$('video-workspace').hidden)seekPreview();});
window.addEventListener('product-studio-community:leave-video',()=>{if(exporting){if(playback)playback.cancelled=true;}else{cancelPlay();updateUI();}});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&exporting&&playback){playback.cancelled=true;pauseSources();if(recorder&&recorder.state!=='inactive'){try{recorder.stop();}catch{}}status('Экспорт прерван: оставляйте приложение открытым.',true);}});
function nextFrame(){return new Promise(r=>requestAnimationFrame(r));}
async function playMusic(at){if(!audioFile||!audioURL)return;await openMedia(audio,audioURL,'audio');if(at>=audio.duration){audio.pause();return;}await seek(audio,at);await audio.play();}
async function playSegment(c,local,run,base,onFrame){
 const d=length(c);if(c.kind==='media'){
  await source.play();
  let last=source.currentTime, stalled=performance.now();
  while(!run.cancelled){const t=source.currentTime-c.in;if(t>=d-.02||source.ended)break;
   paint(c,clamp(t,0,d));position=base+clamp(t,0,d);onFrame?.(position);
   if(source.currentTime>last+.002){last=source.currentTime;stalled=performance.now();}
   else if(performance.now()-stalled>7000)throw new Error('Воспроизведение остановилось. Проверьте исходник.');
   await nextFrame();
  }source.pause();
 }else{
  const start=performance.now();
  while(!run.cancelled){const t=local+(performance.now()-start)/1000;if(t>=d)break;paint(c,t);position=base+t;onFrame?.(position);await nextFrame();}
 }
 if(!run.cancelled){position=base+d;onFrame?.(position);}
}
async function sequence(run,start,callbacks={}){
 const at=locate(start);if(!at)return;
 for(let i=at.index;i<clips.length&&!run.cancelled;i++){
  const c=clips[i],local=i===at.index?at.local:0,base=offset(c);
  await prepare(c,local);if(run.cancelled)break;
  callbacks.begin?.(); if(audioFile)await playMusic(base+local);
  await playSegment(c,local,run,base,callbacks.frame);
  audio.pause();callbacks.end?.();
 }
 pauseSources();
}
$('preview-play').onclick=async()=>{
 if(exporting||!clips.length||playback)return;
 const run={cancelled:false};playback=run;
 try{await ensureAudio();updateUI();if(position>=total()-.04)position=0;await sequence(run,position,{frame:updateClock});}
 catch(e){status('Предпросмотр: '+e.message,true);}
 finally{if(playback===run){playback=null;pauseSources();updateUI();}}
};
$('cancel-export').onclick=()=>{if(playback)playback.cancelled=true;};
$('export-video').onclick=async()=>{
 if(exporting||!clips.length||total()>maxDuration||!support())return;
 const run={cancelled:false};playback=run;exporting=true;invalidateOutput();updateUI();$('video-progress').hidden=false;$('video-progress').value=0;
 let stream, chunks=[], effectiveMime='';
 try{
  await ensureAudio();if(audioGraphFailure)throw Error('Браузер не смог подготовить аудиодорожку. Откройте студию в современном Safari или Chrome.');
  const options=supportedMime(), selectedMime=$('video-container').value;
  effectiveMime=selectedMime==='auto'?(options[0]?.[0]||''):selectedMime;
  const videoStream=canvas.captureStream(30);stream=new MediaStream([...videoStream.getVideoTracks(),...(audioGraph?.dest.stream.getAudioTracks()||[])]);
  const cfg={videoBitsPerSecond:$('video-quality').value==='high'?6000000:3000000,audioBitsPerSecond:128000,...(effectiveMime?{mimeType:effectiveMime}:{})};
  recorder=new MediaRecorder(stream,cfg);
  let rejectRec,resolveRec;
  const finished=new Promise((resolve,reject)=>{resolveRec=resolve;rejectRec=reject;});
  // Avoid an unhandled rejection if recorder reports an error before sequence returns.
  finished.catch(()=>{});
  recorder.ondataavailable=e=>{if(e.data?.size)chunks.push(e.data);};
  recorder.onstop=()=>resolveRec();recorder.onerror=e=>{run.cancelled=true;rejectRec(e.error||Error('Ошибка записи.'));};
  status('Экспорт идёт в реальном времени. Держите приложение открытым.');
  await sequence(run,0,{
   begin:()=>{if(recorder.state==='inactive')recorder.start(250);else if(recorder.state==='paused')recorder.resume();},
   end:()=>{if(recorder.state==='recording')recorder.pause();},
   frame:p=>{updateClock();$('video-progress').value=p/total();}
  });
  if(recorder.state!=='inactive'){recorder.stop();await finished;}
  if(run.cancelled){status('Экспорт отменён. Исходники и монтаж сохранены в текущей сессии.');return;}
  if(!chunks.length)throw Error('Браузер не создал видеофайл.');
  const mime=recorder.mimeType||chunks[0].type||effectiveMime,ext=mime.includes('mp4')?'mp4':'webm',blob=new Blob(chunks,{type:mime.split(';')[0]});
  if(!blob.size)throw Error('Пустой видеофайл.');
  outURL=URL.createObjectURL(blob);const link=$('video-download');link.href=outURL;link.download='PRODUCT-video-'+canvas.width+'x'+canvas.height+'.'+ext;link.hidden=false;link.textContent='Скачать '+ext.toUpperCase()+' · '+(blob.size/1024/1024).toFixed(1)+' МБ';
  $('video-progress').value=1;status('Видео готово. Формат '+ext.toUpperCase()+'; '+(mime.includes('avc1')?'H.264 заявлен браузером. ':'Кодек выбирает браузер; совместимость площадки не гарантирована. ')+'Проверьте скачанный файл перед публикацией.');
 }catch(e){status('Экспорт не завершён: '+e.message,true);}
 finally{run.cancelled=true;pauseSources();if(recorder&&recorder.state!=='inactive'){try{recorder.stop();}catch{}}stream?.getVideoTracks().forEach(t=>t.stop());recorder=null;exporting=false;playback=null;applyAudio(clipValue(),false); if(clips.length){position=0;selected=clips[0].id;}updateUI();seekPreview();}
};
setFormat();updateUI();if(!support())status('В этом браузере экспорт видео недоступен. Предпросмотр и монтаж остаются доступны; попробуйте современный Safari или Chrome.',true);

$('video-save').onclick=async()=>{
 if(exporting||loading||!clips.length)return;cancelPlay();
 const btn=$('video-save');btn.disabled=true;
 try{
  const savedClips=clips.map(({url,...rest})=>rest);
  if(savedClips.some(c=>c.kind==='media'&&!c.file))throw Error('Не все исходники доступны.');
  await saveDraft('video',{clips:savedClips,audioFile,audioVolume:$('audio-volume').value,format:$('video-format').value,quality:$('video-quality').value,selected,savedAt:Date.now()});
  $('video-draft-status').textContent='Клипы и монтаж сохранены на устройстве.';
 }catch(e){$('video-draft-status').textContent=e.message;}
 finally{updateUI();}
};
$('video-restore').onclick=async()=>{
 if(exporting||loading)return;cancelPlay();loading=true;updateUI();
 const urls=new Map();
 try{
  const d=await readDraft('video');
  if(!d){$('video-draft-status').textContent='Сохранённый проект пока отсутствует.';return;}
  if(clips.length&&!window.confirm('Восстановление заменит текущее состояние монтажа. Исходные файлы не изменятся. Продолжить?'))return;
  const staged=d.clips.map(c=>{
   let url=null;
   if(c.kind==='media'){if(!c.file)throw Error('Не найден сохранённый исходник.');if(!urls.has(c.file))urls.set(c.file,URL.createObjectURL(c.file));url=urls.get(c.file);}
   return {...c,url};
  });
  pauseSources();source.removeAttribute('src');source.load();audio.removeAttribute('src');audio.load();
  new Set(clips.map(c=>c.url).filter(Boolean)).forEach(u=>URL.revokeObjectURL(u));if(audioURL)URL.revokeObjectURL(audioURL);
  clips.splice(0,clips.length,...staged);urls.clear();audioFile=d.audioFile||null;audioURL=audioFile?URL.createObjectURL(audioFile):null;
  seq=Math.max(0,...clips.map(c=>c.id))+1;selected=clips.some(c=>c.id===d.selected)?d.selected:clips[0]?.id||null;
  $('video-format').value=formats[d.format]?d.format:'reels';$('video-quality').value=d.quality==='high'?'high':'standard';$('audio-volume').value=d.audioVolume||70;$('audio-volume-value').textContent=$('audio-volume').value+'%';
  setFormat();position=clipValue()?offset(clipValue()):0;invalidateOutput();$('video-draft-status').textContent='Проект восстановлен. Перед публикацией повторите экспорт.';
 }catch(e){urls.forEach(u=>URL.revokeObjectURL(u));$('video-draft-status').textContent=e.message;}
 finally{loading=false;updateUI();seekPreview();}
};
