import { imageFormats, formatInfo, exportImage } from "./photo-formats.js";
import {saveDraft,readDraft} from "./drafts.js";
import {
  autoBackground, precisionBackground, brushMask, dimensions, readPhoto, rememberMask,
  renderFrame, renderMask, resetPhoto, sampleColor, updateBounds,
} from "./image-tools.js";
import { makeZip, zipEntry } from "./zip.js";

const byId = id => document.getElementById(id);
const assets = new Map();
const pending = new Map();
const batch = [];
const roles = { tool: "Инструмент", charger: "Зарядное устройство", batteries: "Батареи", bag: "Сумка" };
const reviewChecks = [...document.querySelectorAll("[data-review]")];
const brushButtons = [...document.querySelectorAll("[data-brush]")];
const photoInputs = ["tolerance", "light", "contrast", "saturation", "sharp", "denoise", "feather"];
const fileInput = byId("file-input");
const stage = byId("stage");
const after = byId("after-canvas");
const before = byId("before-canvas");
const maskDisplay = byId("mask-display");
let format = "site";
let frame = "single";
let kit = "one";
let view = "compare";
let activeRole = "tool";
let fileTarget = "tool";
let brush = "remove";
let stroke;
let frameRequest;
let exportBusy = false;
let batchUrl;
let reviewNote = "";
let caption = null;

const isSeparate = () => frame === "main" && kit === "separate";
const activeAsset = () => assets.get(activeRole);
const visibleRoles = () => isSeparate() ? Object.keys(roles) : ["tool"];

function tellFile(message = "", error = false) {
  const field = byId("file-message");
  field.textContent = message;
  field.hidden = !message;
  field.dataset.error = String(error);
}

function invalidateReview() {
  for (const check of reviewChecks) check.checked = false;
  reviewNote = "";
}

function reviewState() {
  const relevant = visibleRoles();
  if (relevant.some(role => pending.has(role))) return "Открываем исходник…";
  if (!assets.has("tool")) return "Загрузите фото, чтобы начать проверку.";
  if (relevant.some(role => !assets.has(role))) return "Добавьте исходники для всех частей комплекта.";
  if (relevant.some(role => !assets.get(role).bounds)) return "Верните видимые детали в маске перед выгрузкой.";
  if (view === "mask") return "Завершите правку маски и проверьте итог.";
  return "";
}

function syncReview() {
  const status = reviewState();
  const verified = reviewChecks.slice(0, frame === "main" ? 3 : 2).every(check => check.checked);
  byId("kit-check-row").hidden = frame !== "main";
  byId("checklist").disabled = Boolean(status);
  byId("download").disabled = Boolean(status) || !verified || exportBusy;
  byId("add-batch").disabled = byId("download").disabled || batch.length >= 100;
  byId("download-all-formats").disabled=byId("download").disabled;
  byId("photo-save").disabled = !assets.size || Boolean(pending.size) || exportBusy;
  const hint = status || (exportBusy ? "Готовим файл…" : reviewNote) ||
    (verified ? "Кадр проверен и готов к выгрузке." : "Отметьте пункты после проверки кадра.");
  byId("export-hint").textContent = hint;
}

function syncBatch() {
  byId("batch-count").textContent = batch.length;
  const link = byId("download-batch");
  if (batchUrl) URL.revokeObjectURL(batchUrl);
  batchUrl = batch.length ? URL.createObjectURL(makeZip(batch)) : undefined;
  if (batchUrl) link.href = batchUrl;
  else link.removeAttribute("href");
  link.setAttribute("aria-disabled", String(!batchUrl));
  byId("batch-list").hidden = !batch.length;
  const items = batch.map(entry => {
    const line = document.createElement("li");
    const name = document.createElement("span");
    const remove = document.createElement("button");
    name.textContent = entry.name;
    remove.type = "button";
    remove.className = "text-button";
    remove.textContent = "Убрать";
    remove.setAttribute("aria-label", `Убрать из архива ${entry.name}`);
    remove.onclick = () => {
      batch.splice(batch.indexOf(entry), 1);
      reviewNote = "";
      syncBatch();
      syncReview();
    };
    line.append(name, remove);
    return line;
  });
  byId("batch-items").replaceChildren(...items);
}

function showAssets() {
  const list = byId("asset-list");
  byId("kit-controls").hidden = frame !== "main";
  list.hidden = !isSeparate();
  byId("kit-hint").textContent = isSeparate()
    ? "Загрузите по одному фото для каждой позиции. Батареи можно снять вместе."
    : "На фото должны быть инструмент, зарядка, батареи и сумка.";
  if (!isSeparate()) return;

  const rows = Object.entries(roles).map(([role, label]) => {
    const asset = assets.get(role);
    const row = document.createElement("div");
    const edit = document.createElement("button");
    row.className = "asset-row";
    edit.type = "button";
    edit.textContent = asset ? label : `+ ${label}`;
    edit.title = asset?.name || `Загрузить фото: ${label}`;
    if (asset) {
      edit.setAttribute("aria-pressed", String(role === activeRole));
      edit.onclick = () => {
        finishStroke();
        activeRole = role;
        byId("adjustments").open = true;
        tellFile(`${label} · ${asset.name}`);
        showAssets();
        syncEditor();
        requestRender();
      };
    } else {
      edit.onclick = () => chooseFile(role);
    }
    row.append(edit);
    if (asset && role !== "tool") {
      const replace = document.createElement("button");
      replace.type = "button";
      replace.textContent = "↻";
      replace.title = `Заменить фото: ${label}`;
      replace.setAttribute("aria-label", replace.title);
      replace.onclick = () => chooseFile(role);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "×";
      remove.title = `Убрать фото: ${label}`;
      remove.setAttribute("aria-label", remove.title);
      remove.onclick = () => {
        finishStroke();
        pending.delete(role);
        asset.image.close?.();
        assets.delete(role);
        if (activeRole === role) activeRole = "tool";
        if (!activeAsset()) view = "compare";
        tellFile();
        invalidateReview();
        sync();
      };
      row.append(replace, remove);
    }
    return row;
  });
  list.replaceChildren(...rows);
}

function syncEditor() {
  const asset = activeAsset();
  const main = assets.get("tool");
  byId("upload-title").textContent = main ? (isSeparate() ? "Заменить фото инструмента" : "Заменить исходник") : "Загрузить фото";
  byId("upload-help").textContent = main ? main.name : "или перетащите сюда";
  byId("active-label").textContent = asset
    ? (isSeparate() ? `${roles[activeRole]} · ${asset.image.width} × ${asset.image.height} px` : `Исходник · ${asset.image.width} × ${asset.image.height} px`)
    : "Загрузите фото для обработки.";
  for (const id of photoInputs) {
    const input = byId(id);
    input.disabled = !asset;
    input.value = asset?.[id] ?? (id === "tolerance" ? 35 : 0);
    byId(`${id}-value`).textContent = input.value;
  }
  for (const id of ["precision-bg", "auto-bg", "edit-mask", "reset-edit", "improve-photo"]) byId(id).disabled = !asset;
  byId("undo-mask").disabled = !asset?.history.length;
  for(const id of ["brush-size","brush-hardness","brush-opacity"])byId(id).disabled = brush === "sample";
  for (const button of brushButtons) button.setAttribute("aria-pressed", String(button.dataset.brush === brush));
}

function syncView() {
  const hasPhoto = visibleRoles().some(role => assets.has(role));
  const isMask = view === "mask" && Boolean(activeAsset());
  const [width, height] = dimensions[format];
  stage.dataset.format = format;
  stage.dataset.view = view;
  byId("dimensions").textContent = `${width} × ${height} PX`;
  byId("tab-compare").setAttribute("aria-pressed", String(view === "compare"));
  byId("tab-after").setAttribute("aria-pressed", String(view === "after"));
  byId("placeholder").hidden = hasPhoto;
  byId("comparison").hidden = !hasPhoto || isMask;
  byId("mask-stage").hidden = !isMask;
  byId("mask-tools").hidden = !isMask;
  byId("view-foot").hidden = isMask;
  byId("view-instruction").textContent = view === "compare"
    ? "Переместите разделитель для сравнения"
    : "Вид готового кадра";
}

function requestRender() {
  if (frameRequest) return;
  frameRequest = requestAnimationFrame(() => {
    frameRequest = undefined;
    const asset = activeAsset();
    if (view === "mask" && asset) {
      renderMask(maskDisplay, asset);
    } else if (visibleRoles().some(role => assets.has(role))) {
      renderFrame(after, format, assets, isSeparate(), false, caption);
      if (view === "compare") renderFrame(before, format, assets, isSeparate(), true);
    }
  });
}

function sync() {
  showAssets();
  syncEditor();
  syncView();
  syncReview();
  requestRender();
}

function setView(next) {
  finishStroke();
  view = next;
  syncView();
  syncReview();
  requestRender();
}

function chooseFile(role) {
  fileTarget = role;
  fileInput.value = "";
  fileInput.click();
}

async function loadFile(file, role) {
  if (!file) return;
  finishStroke();
  const attempt = {};
  pending.set(role, attempt);
  tellFile("Открываем исходник…");
  syncReview();
  try {
    const asset = await readPhoto(file);
    asset.file = file;
    if (pending.get(role) !== attempt) {
      asset.image.close?.();
      return;
    }
    assets.get(role)?.image.close?.();
    assets.set(role, asset);
    if(role === "tool") {caption=null;byId("caption-style").value="light";byId("caption-title").value="";byId("caption-facts").value="";byId("caption-confirm").checked=false;captionState();}
    if (role === "tool" || isSeparate()) activeRole = role;
    view = "compare";
    invalidateReview();
    byId("adjustments").open = true;
    byId("compare-range").value = "50";
    moveSplit();
    tellFile(`${asset.image.width} × ${asset.image.height} px · Исходник загружен`);
  } catch (error) {
    if (pending.get(role) === attempt) tellFile(error.message || "Не удалось открыть фото.", true);
  } finally {
    if (pending.get(role) === attempt) {
      pending.delete(role);
      sync();
    }
  }
}

function applyAuto(asset) {
  if (!autoBackground(asset)) {
    tellFile("Автофон не нашёл подходящую область. Попробуйте пипетку или кисть в правке маски.", true);
    return;
  }
  tellFile("Автофон применён. Проверьте контур и мелкие детали.");
  invalidateReview();
  syncReview();
  syncEditor();
  requestRender();
}

function moveSplit() {
  byId("comparison").style.setProperty("--split", `${byId("compare-range").value}%`);
}

function setBrush(mode) {
  finishStroke();
  brush = mode;
  syncEditor();
}

function point(event, asset) {
  const box = maskDisplay.getBoundingClientRect();
  return {
    x: Math.min(asset.width - .01, Math.max(0, (event.clientX - box.left) * asset.width / box.width)),
    y: Math.min(asset.height - .01, Math.max(0, (event.clientY - box.top) * asset.height / box.height)),
  };
}

function drawBrush(event) {
  if (!stroke || stroke.pointer !== event.pointerId) return;
  const { asset, previous } = stroke;
  const next = point(event, asset);
  const size = Number(byId("brush-size").value) * asset.width / maskDisplay.clientWidth;
  brushMask(asset, previous, next, size, brush, Number(byId("brush-hardness").value), Number(byId("brush-opacity").value));
  stroke.previous = next;
  requestRender();
}

function finishStroke() {
  if (!stroke) return;
  const { asset, pointer } = stroke;
  stroke = undefined;
  if (maskDisplay.hasPointerCapture(pointer)) maskDisplay.releasePointerCapture(pointer);
  updateBounds(asset);
  asset.auto = false;
  invalidateReview();
  syncEditor();
  syncReview();
  requestRender();
}

function captionState() {
  const title=byId("caption-title").value.trim(), facts=byId("caption-facts").value.trim();
  byId("caption-apply").disabled=!(title||facts)||!byId("caption-confirm").checked;
}
for (const id of ["caption-title","caption-facts","caption-confirm","caption-style"]) byId(id).addEventListener("input", () => {
  if (id !== "caption-confirm" && id !== "caption-style") byId("caption-confirm").checked=false;
  captionState();
});
byId("caption-apply").onclick=()=>{
  if (byId("caption-apply").disabled) return;
  caption={style:byId("caption-style").value,title:byId("caption-title").value.trim(),facts:byId("caption-facts").value.split("\n").map(s=>s.trim()).filter(Boolean).slice(0,3)};
  invalidateReview(); syncReview(); requestRender(); tellFile("Инфографика применена. Сверьте текст и детали.");
};
byId("caption-clear").onclick=()=>{caption=null;byId("caption-style").value="light";byId("caption-title").value="";byId("caption-facts").value="";byId("caption-confirm").checked=false;captionState();invalidateReview();syncReview();requestRender();};
function photoName(type) {
  const name = assets.get("tool").name.replace(/\.[^.]+$/, "").normalize("NFKC")
    .replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 75) || "photo";
  const size = dimensions[format].join("x");
  const ext = formatInfo(type)?.ext || type;
  return `PRODUCT-${name}-${frame === "main" ? "main-" : ""}${size}.${ext}`;
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

async function exportPhoto(toBatch) {
  if (byId(toBatch ? "add-batch" : "download").disabled) return;
  exportBusy = true;
  syncReview();
  const type = byId("file-type").value;
  const name = photoName(type);
  try {
    renderFrame(after, format, assets, isSeparate(), false, caption);
    const blob = await exportImage(after, type, byId("photo-quality").value);
    if (toBatch) {
      let unique = name;
      let suffix = 2;
      while (batch.some(entry => entry.name === unique)) {
        unique = name.replace(/\.[^.]+$/, extension => `-${suffix++}${extension}`);
      }
      batch.push(await zipEntry(unique, blob));
      reviewNote = `Добавлено в архив · ${batch.length}`;
      syncBatch();
    } else {
      download(blob, name);
      reviewNote = formatInfo(type).label+" · "+(blob.size/1024).toFixed(1)+" КБ. Файл подготовлен к скачиванию.";
    }
  } catch (error) {
    reviewNote = error.message;
  } finally {
    exportBusy = false;
    syncReview();
  }
}

byId("upload-button").onclick = byId("empty-upload").onclick = () => chooseFile("tool");
fileInput.onchange = () => loadFile(fileInput.files[0], fileTarget);

const dropzone = byId("upload-button");
dropzone.ondragover = event => {
  event.preventDefault();
  dropzone.classList.add("dragging");
};
dropzone.ondragleave = () => dropzone.classList.remove("dragging");
dropzone.ondrop = event => {
  event.preventDefault();
  dropzone.classList.remove("dragging");
  if (event.dataTransfer.files.length > 1) {
    tellFile("Загружайте по одному фото. Готовые кадры можно собрать в ZIP.", true);
    return;
  }
  loadFile(event.dataTransfer.files[0], "tool");
};

for (const input of document.querySelectorAll('input[name="format"], input[name="frame"]')) {
  input.onchange = () => {
    finishStroke();
    if (input.name === "format") format = input.value;
    else frame = input.value;
    if (!isSeparate()) activeRole = "tool";
    if (view === "mask" && !activeAsset()) view = "compare";
    invalidateReview();
    sync();
  };
}
byId("kit-mode").onchange = event => {
  finishStroke();
  kit = event.target.value;
  if (!isSeparate()) activeRole = "tool";
  if (view === "mask" && !activeAsset()) view = "compare";
  invalidateReview();
  sync();
};

byId("tab-compare").onclick = () => setView("compare");
byId("tab-after").onclick = () => setView("after");
byId("compare-range").oninput = moveSplit;
byId("precision-bg").onclick=()=>{
 finishStroke();const a=activeAsset();if(!a)return;
 const btn=byId("precision-bg");btn.disabled=true;tellFile("Уточняем края и фон…");
 requestAnimationFrame(()=>{try{
  if(!precisionBackground(a)){tellFile("Точный фон не уверен в результате. Используйте простой фон или кисть.",true);return;}
  tellFile("Точный фон применён. Проверьте края, блики и маркировку.");invalidateReview();setView("after");
 }catch(e){tellFile("Не удалось уточнить фон: "+e.message,true);}
 finally{syncEditor();syncReview();requestRender();}});
};
byId("improve-photo").onclick=()=>{
 finishStroke();const a=activeAsset();if(!a)return;
 Object.assign(a,{light:5,contrast:2,sharp:25,denoise:12});
 invalidateReview();syncEditor();syncReview();setView("after");tellFile("Мягкая коррекция, резкость и шумоподавление применены. Проверьте детали.");
};
byId("auto-bg").onclick = () => {
  finishStroke();
  if (activeAsset()) applyAuto(activeAsset());
};
byId("edit-mask").onclick = () => setView(view === "mask" ? "compare" : "mask");
byId("close-mask").onclick = () => setView("compare");
byId("reset-edit").onclick = () => {
  finishStroke();
  resetPhoto(activeAsset());
  tellFile("Обработка активного исходника сброшена.");
  invalidateReview();
  syncEditor();
  syncReview();
  requestRender();
};
for (const id of photoInputs) {
  const input = byId(id);
  input.oninput = () => {
    const asset = activeAsset();
    if (!asset) return;
    asset[id] = Number(input.value);
    byId(`${id}-value`).textContent = input.value;
    if (id !== "tolerance") {
      invalidateReview();
      syncReview();
      requestRender();
    }
  };
}
byId("tolerance").onchange = () => {
  const asset = activeAsset();
  if (asset?.auto) applyAuto(asset);
};

for (const button of brushButtons) button.onclick = () => setBrush(button.dataset.brush);
byId("brush-size").oninput = event => { byId("brush-value").textContent = event.target.value; };
byId("brush-hardness").oninput=e=>byId("hardness-value").textContent=e.target.value;
byId("brush-opacity").oninput=e=>byId("opacity-value").textContent=e.target.value;
byId("mask-zoom").onchange=e=>{finishStroke();byId("mask-stage").dataset.zoom=e.target.value;};

byId("undo-mask").onclick = () => {
  finishStroke();
  const asset = activeAsset();
  const snapshot = asset?.history.pop();
  if (!snapshot) return;
  asset.maskContext.putImageData(snapshot, 0, 0);
  asset.auto = false;
  updateBounds(asset);
  invalidateReview();
  syncEditor();
  syncReview();
  requestRender();
};
maskDisplay.onpointerdown = event => {
  const asset = activeAsset();
  if (!asset || stroke || event.button !== 0) return;
  const position = point(event, asset);
  if (brush === "sample") {
    const sample = sampleColor(asset, position.x, position.y);
    if (sample[3] <= 32) {
      tellFile("Укажите непрозрачный участок исходного фона.", true);
      return;
    }
    asset.sample = sample;
    applyAuto(asset);
    return;
  }
  rememberMask(asset, asset.maskContext.getImageData(0, 0, asset.width, asset.height));
  stroke = { asset, pointer: event.pointerId, previous: position };
  maskDisplay.setPointerCapture(event.pointerId);
  drawBrush(event);
};
maskDisplay.onpointermove = drawBrush;
maskDisplay.onpointerup = event => { if (stroke?.pointer === event.pointerId) finishStroke(); };
maskDisplay.onpointercancel = maskDisplay.onpointerup;
maskDisplay.onlostpointercapture = maskDisplay.onpointerup;
for (const check of reviewChecks) check.onchange = () => {
  reviewNote = "";
  syncReview();
};

byId("download").onclick = () => exportPhoto(false);
byId("add-batch").onclick = () => exportPhoto(true);
byId("download-batch").onclick = () => {
  if (!batchUrl) return;
  reviewNote = "Архив подготовлен к скачиванию.";
  syncReview();
};

sync();

byId("demo-photo").onclick=()=>{
 const sample=document.createElement("canvas");sample.width=900;sample.height=900;const c=sample.getContext("2d");c.fillStyle="#e4e6e8";c.fillRect(0,0,900,900);c.fillStyle="#364154";c.fillRect(190,220,520,380);c.fillStyle="#dc614d";c.fillRect(225,250,450,90);c.fillStyle="#ffffff";c.font="bold 48px sans-serif";c.fillText("ТЕСТОВЫЙ КАДР",235,315);c.fillStyle="#252a31";c.fillRect(310,600,280,80);sample.toBlob(blob=>{if(blob)loadFile(new File([blob],"PRODUCT-test.png",{type:"image/png"}),"tool");},"image/png");
};

byId("photo-save").onclick=async()=>{
  if(byId("photo-save").disabled)return;
  finishStroke();const btn=byId("photo-save");btn.disabled=true;
  try{
    const records=Array.from(assets,([role,a])=>({role,file:a.file,mask:a.maskContext.getImageData(0,0,a.width,a.height).data,width:a.width,height:a.height,tolerance:a.tolerance,light:a.light,contrast:a.contrast,saturation:a.saturation,sharp:a.sharp,denoise:a.denoise,feather:a.feather,sample:a.sample?Array.from(a.sample):null,auto:a.auto}));
    if(records.some(x=>!x.file))throw Error("Один из исходников недоступен.");
    await saveDraft("photo",{records,format,frame,kit,activeRole,caption,savedAt:Date.now()});
    byId("photo-draft-status").textContent="Фото и настройки сохранены на этом устройстве.";
  }catch(e){byId("photo-draft-status").textContent=e.message;}
  finally{syncReview();}
};
byId("photo-restore").onclick=async()=>{
 const btn=byId("photo-restore");btn.disabled=true;
 const staged=new Map();
 try{
  const draft=await readDraft("photo");
  if(!draft){byId("photo-draft-status").textContent="Сохранённый проект пока отсутствует.";return;}
  if(assets.size&&!window.confirm("Восстановление заменит текущее состояние в редакторе. Исходные файлы не изменятся. Продолжить?"))return;
  if(exportBusy||pending.size)throw Error("Дождитесь окончания обработки.");
  for(const rec of draft.records){
    const a=await readPhoto(rec.file,Math.max(rec.width,rec.height));a.file=rec.file;
    if(a.width!==rec.width||a.height!==rec.height)throw Error("Размер сохранённой маски не совпадает.");
    a.maskContext.putImageData(new ImageData(new Uint8ClampedArray(rec.mask),rec.width,rec.height),0,0);
    for(const k of ["tolerance","light","contrast","saturation","sharp","denoise","feather","auto"])if(rec[k]!==undefined)a[k]=rec[k];a.sample=rec.sample?Uint8ClampedArray.from(rec.sample):null;updateBounds(a);staged.set(rec.role,a);
  }
  finishStroke();assets.forEach(a=>a.image.close?.());assets.clear();staged.forEach((a,k)=>assets.set(k,a));staged.clear();
  format=dimensions[draft.format]?draft.format:"site";frame=draft.frame==="main"?"main":"single";kit=draft.kit==="separate"?"separate":"one";
  activeRole=assets.has(draft.activeRole)?draft.activeRole:"tool";view="compare";caption=draft.caption||null;
  for(const el of document.querySelectorAll('input[name="format"]'))el.checked=el.value===format;
  for(const el of document.querySelectorAll('input[name="frame"]'))el.checked=el.value===frame;
  byId("kit-mode").value=kit;
  byId("caption-style").value=caption?.style||"light";byId("caption-title").value=caption?.title||"";byId("caption-facts").value=caption?.facts.join("\n")||"";byId("caption-confirm").checked=Boolean(caption);captionState();
  invalidateReview();byId("adjustments").open=true;sync();tellFile("Восстановлен локальный проект.");
  byId("photo-draft-status").textContent="Проект восстановлен. Повторите проверку перед экспортом.";
 }catch(e){staged.forEach(a=>a.image.close?.());byId("photo-draft-status").textContent=e.message;}
 finally{btn.disabled=false;}
};

function refreshFormat(){const f=formatInfo(byId("file-type").value);byId("format-help").textContent=f?f.description:"";byId("photo-quality").disabled=["png","tiff","bmp"].includes(f?.id);byId("download").textContent=f?"Скачать "+f.label:"Скачать фото";}
byId("file-type").addEventListener("change",refreshFormat);refreshFormat();
byId("download-all-formats").onclick=async()=>{
 if(byId("download-all-formats").disabled)return;
 exportBusy=true;syncReview(); const entries=[],fail=[];
 try{
  renderFrame(after,format,assets,isSeparate(),false,caption);
  // Freeze the reviewed composition so edits cannot change subsequent formats.
  const snap=document.createElement("canvas");snap.width=after.width;snap.height=after.height;snap.getContext("2d").drawImage(after,0,0);
  const quality=byId("photo-quality").value,names=Object.fromEntries(imageFormats.map(f=>[f.id,photoName(f.id)]));
  for(const f of imageFormats){
   byId("export-hint").textContent="Готовим "+f.label+" ("+(entries.length+fail.length+1)+"/"+imageFormats.length+")…";
   try{entries.push(await zipEntry(names[f.id],await exportImage(snap,f.id,quality)));}catch(e){fail.push(f.label+": "+e.message);}
  }
  if(!entries.length)throw Error("Не удалось подготовить файлы.");
  download(makeZip(entries),"PRODUCT-all-formats.zip");
  reviewNote="Архив: "+entries.length+" из "+imageFormats.length+" форматов."+(fail.length?" Не удалось: "+fail.join("; "):"");
 }catch(e){reviewNote=e.message;}
 finally{exportBusy=false;syncReview();}
};

