import {smartAlpha,detailPixels} from "./photo-refine.js";
export const dimensions = { site: [1200, 1200], social: [900, 1200], wbwide: [1200, 900], standard2: [1400, 1400], reels: [1080, 1920] };

const kitCells = {
  tool: [.045, .065, .60, .65],
  charger: [.665, .08, .29, .27],
  batteries: [.665, .39, .29, .26],
  bag: [.18, .735, .64, .225],
};

const singleCell = [.06, .06, .88, .88];

export function canvas(width, height) {
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  return element;
}

export async function readPhoto(file, maxSide = 2048) {
  if (!/\.(?:jpe?g|png|webp|avif)$/i.test(file.name) && !/^image\/(?:jpeg|png|webp|avif)$/i.test(file.type)) {
    throw new Error("Выберите фото в формате JPG, PNG, WebP или AVIF.");
  }
  if (file.size > 30 * 1024 * 1024) throw new Error("Размер исходника должен быть до 30 МБ.");
  let image;
  try {
    image = await createImageBitmap(file);
  } catch {
    const url = URL.createObjectURL(file);
    try {
      image = new Image();
      image.src = url;
      await image.decode();
    } catch {
      throw new Error("Не удалось открыть фотографию. Попробуйте другой файл.");
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const source = canvas(width, height);
  const context = source.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height).data;
  const mask = canvas(width, height);
  const maskContext = mask.getContext("2d", { willReadFrequently: true });
  const asset = {
    image, width, height, source, pixels, mask, maskContext, name: file.name,
    tolerance: 35, light: 0, contrast: 0, saturation: 0, sharp: 0, denoise: 0, feather: 0, sample: null, auto: false, history: [],
  };
  resetPhoto(asset);
  if (!asset.bounds) {
    image.close?.();
    throw new Error("В файле нет видимых пикселей.");
  }
  return asset;
}

export function resetPhoto(asset) {
  const { maskContext: context, width, height } = asset;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  Object.assign(asset, { tolerance: 35, light: 0, contrast: 0, saturation: 0, sharp: 0, denoise: 0, feather: 0, sample: null, auto: false, history: [] });
  updateBounds(asset);
}

export function updateBounds(asset) {
  const { width, height, pixels, maskContext } = asset;
  const mask = maskContext.getImageData(0, 0, width, height).data;
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = (y * width + x) * 4 + 3;
      if (pixels[alpha] <= 12 || mask[alpha] <= 12) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < 0) {
    asset.bounds = null;
    return;
  }
  left = Math.max(0, left - 2);
  top = Math.max(0, top - 2);
  right = Math.min(width - 1, right + 2);
  bottom = Math.min(height - 1, bottom + 2);
  asset.bounds = [left / width, top / height, (right - left + 1) / width, (bottom - top + 1) / height];
}

export function sampleColor(asset, x, y) {
  const offset = (Math.floor(y) * asset.width + Math.floor(x)) * 4;
  return asset.pixels.slice(offset, offset + 4);
}

function colorDistance(pixels, offset, color) {
  return Math.max(
    Math.abs(pixels[offset] - color[0]),
    Math.abs(pixels[offset + 1] - color[1]),
    Math.abs(pixels[offset + 2] - color[2]),
  );
}

function cornerColor(asset) {
  const { width, height } = asset;
  const inset = Math.min(3, Math.floor(Math.min(width, height) / 4));
  const right = width - 1 - inset;
  const bottom = height - 1 - inset;
  const samples = [[inset, inset], [right, inset], [inset, bottom], [right, bottom]]
    .map(([x, y]) => sampleColor(asset, x, y)).filter(color => color[3] > 32);
  let best = null;
  let count = 1;
  for (const color of samples) {
    const matches = samples.filter(other => colorDistance(other, 0, color) <= 30).length;
    if (matches > count) {
      best = color;
      count = matches;
    }
  }
  return best;
}

export function autoBackground(asset) {
  const { width, height, pixels, maskContext: context, tolerance } = asset;
  const color = asset.sample ?? cornerColor(asset);
  if (!color) return false;
  const size = width * height;
  const seen = new Uint8Array(size);
  const queue = new Int32Array(size);
  const result = context.createImageData(width, height);
  result.data.fill(255);
  let start = 0;
  let end = 0;

  function visit(index) {
    if (seen[index]) return;
    seen[index] = 1;
    const offset = index * 4;
    if (pixels[offset + 3] <= 12 || colorDistance(pixels, offset, color) <= tolerance) {
      queue[end++] = index;
      result.data[offset + 3] = 0;
    }
  }

  for (let x = 0; x < width; x++) {
    visit(x);
    visit((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y++) {
    visit(y * width);
    visit(y * width + width - 1);
  }
  while (start < end) {
    const index = queue[start++];
    const column = index % width;
    if (column > 0) visit(index - 1);
    if (column < width - 1) visit(index + 1);
    if (index >= width) visit(index - width);
    if (index + width < size) visit(index + width);
  }
  if (!end || end > size * .995) return false;
  const previous = context.getImageData(0, 0, width, height);
  context.putImageData(result, 0, 0);
  updateBounds(asset);
  if (!asset.bounds) {
    context.putImageData(previous, 0, 0);
    updateBounds(asset);
    return false;
  }
  rememberMask(asset, previous);
  asset.auto = true;
  return true;
}

export function rememberMask(asset, snapshot) {
  if (asset.history.length === (asset.width * asset.height > 2200000 ? 4 : 10)) asset.history.shift();
  asset.history.push(snapshot);
}

export function precisionBackground(asset) {
 const {width:w,height:h,pixels,maskContext:ctx}=asset;
 const alpha=smartAlpha(pixels,w,h,asset.tolerance);
 if(!alpha)return false;
 const prev=ctx.getImageData(0,0,w,h),next=ctx.createImageData(w,h);
 next.data.fill(255);
 for(let i=0;i<alpha.length;i++)next.data[i*4+3]=alpha[i];
 ctx.putImageData(next,0,0);updateBounds(asset);
 if(!asset.bounds){ctx.putImageData(prev,0,0);updateBounds(asset);return false;}
 rememberMask(asset,prev);asset.auto=false;return true;
}
export function brushMask(asset, from, to, size, mode, hardness=100, opacity=100) {
  const context = asset.maskContext;
  context.save();
  context.globalCompositeOperation = mode === "remove" ? "destination-out" : "source-over";
  const rad=Math.max(.5,size/2),dist=Math.hypot(to.x-from.x,to.y-from.y);
  const n=dist===0?0:Math.max(1,Math.ceil(dist/Math.max(.8,rad*.22)));
  context.globalAlpha=opacity/100;
  for(let j=0;j<=n;j++){
   const t=n?j/n:0,x=from.x+(to.x-from.x)*t,y=from.y+(to.y-from.y)*t;
   if(hardness>=99){context.fillStyle="#fff";}
   else{const g=context.createRadialGradient(x,y,rad*hardness/100,x,y,rad);g.addColorStop(0,"rgba(255,255,255,1)");g.addColorStop(1,"rgba(255,255,255,0)");context.fillStyle=g;}
   context.beginPath();context.arc(x,y,rad,0,2*Math.PI);context.fill();
  }
  context.restore();
}

function detailSource(asset){
 if(!asset.sharp&&!asset.denoise)return asset.image;
 const key=[asset.sharp||0,asset.denoise||0].join(":");
 if(asset.detailCache?.key===key)return asset.detailCache.canvas;
 const c=canvas(asset.width,asset.height),ctx=c.getContext("2d");
 const result=ctx.createImageData(asset.width,asset.height);
 result.data.set(detailPixels(asset.pixels,asset.width,asset.height,asset.sharp,asset.denoise));
 ctx.putImageData(result,0,0);asset.detailCache={key,canvas:c};return c;
}
function refinedMask(asset){
 if(!asset.feather)return asset.mask;
 const c=canvas(asset.width,asset.height),ctx=c.getContext("2d");
 ctx.filter="blur("+asset.feather+"px)";ctx.drawImage(asset.mask,0,0);return c;
}

export function renderMask(output, asset) {
  if (output.width !== asset.width || output.height !== asset.height) {
    output.width = asset.width;
    output.height = asset.height;
  }
  const context = output.getContext("2d");
  const overlay = canvas(asset.width, asset.height);
  const overlayContext = overlay.getContext("2d");
  context.clearRect(0, 0, asset.width, asset.height);
  context.drawImage(asset.source, 0, 0);
  overlayContext.fillStyle = "#db331d77";
  overlayContext.fillRect(0, 0, asset.width, asset.height);
  overlayContext.globalCompositeOperation = "destination-out";
  overlayContext.drawImage(asset.mask, 0, 0);
  context.drawImage(overlay, 0, 0);
}

function place(context, asset, cell, width, height, before) {
  const bounds = before ? [0, 0, 1, 1] : asset.bounds;
  if (!bounds) return;
  const [left, top, cropWidth, cropHeight] = bounds;
  const [x, y, cellWidth, cellHeight] = cell;
  const imageWidth = asset.image.width;
  const imageHeight = asset.image.height;
  const scale = Math.min(width * cellWidth / (imageWidth * cropWidth), height * cellHeight / (imageHeight * cropHeight));
  const drawWidth = imageWidth * scale;
  const drawHeight = imageHeight * scale;
  const drawX = x * width + (cellWidth * width - drawWidth * cropWidth) / 2;
  const drawY = y * height + (cellHeight * height - drawHeight * cropHeight) / 2;

  if (before) {
    context.drawImage(asset.image, drawX, drawY, drawWidth, drawHeight);
    return;
  }
  const layer = canvas(Math.ceil(drawWidth * cropWidth), Math.ceil(drawHeight * cropHeight));
  const layerContext = layer.getContext("2d");
  layerContext.imageSmoothingQuality = "high";
  if (asset.light || asset.contrast || asset.saturation) {
    layerContext.filter = `brightness(${100 + asset.light}%) contrast(${100 + asset.contrast}%) saturate(${100 + (asset.saturation || 0)}%)`;
  }
  layerContext.drawImage(detailSource(asset), -left * drawWidth, -top * drawHeight, drawWidth, drawHeight);
  layerContext.filter = "none";
  layerContext.globalCompositeOperation = "destination-in";
  layerContext.drawImage(refinedMask(asset), -left * drawWidth, -top * drawHeight, drawWidth, drawHeight);
  context.drawImage(layer, drawX, drawY);
}

export function renderFrame(output, format, assets, separate, before = false, caption = null) {
  const [width, height] = dimensions[format];
  if (output.width !== width || output.height !== height) {
    output.width = width;
    output.height = height;
  }
  const context = output.getContext("2d", { alpha: false });
  context.imageSmoothingQuality = "high";
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  const reserve = !before && caption ? .22 : 0;
  const baseCells = separate ? kitCells : { tool: singleCell };
  const cells = Object.fromEntries(Object.entries(baseCells).map(([key, cell]) => [key, [cell[0], cell[1]*(1-reserve), cell[2], cell[3]*(1-reserve)]]));
  for (const [role, cell] of Object.entries(cells)) {
    const asset = assets.get(role);
    if (asset) place(context, asset, cell, width, height, before);
  }
  if (reserve) {
    const y=height*(1-reserve), left=width*.06, right=width*.94;
    const dark=caption.style==="dark";
    context.fillStyle=dark?"#22262b":"#ffffff"; context.fillRect(0,y,width,height-y);
    context.fillStyle="#c13b26"; context.fillRect(left,y+height*.024,width*(caption.style==="red"?.88:.1),Math.max(3,height*.006));
    context.fillStyle=dark?"#ffffff":"#1f2226"; context.textBaseline="top";
    const titleSize=Math.min(width*.052,height*.047);
    context.font="700 "+titleSize+"px system-ui,sans-serif";
    context.fillText(caption.title,left,y+height*.044,right-left);
    context.font="500 "+Math.min(width*.033,height*.03)+"px system-ui,sans-serif";
    (caption.facts||[]).slice(0,3).forEach((line,i)=> context.fillText(line,left,y+height*.105+i*height*.032,right-left));
  }
}

export function photoBlob(output, type) {
  return new Promise((resolve, reject) => {
    output.toBlob(blob => {
      if (blob?.type === `image/${type}`) resolve(blob);
      else reject(new Error("Не удалось подготовить файл. Повторите попытку."));
    }, `image/${type}`, .96);
  });
}
