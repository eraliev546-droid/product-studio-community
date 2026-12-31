const DB='product-studio-community-studio-private-v2';
async function openDraftDB(){
 if(!('indexedDB' in window))throw Error('Браузер не поддерживает локальные проекты.');
 return new Promise((resolve,reject)=>{const req=indexedDB.open(DB,1);req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('drafts'))req.result.createObjectStore('drafts');};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error||Error('Локальное хранилище недоступно.'));req.onblocked=()=>reject(Error('Закройте другие вкладки студии и повторите.'));});
}
export async function saveDraft(key,value){
 const db=await openDraftDB();try{await new Promise((resolve,reject)=>{const tx=db.transaction('drafts','readwrite');tx.objectStore('drafts').put(value,key);tx.oncomplete=()=>resolve();tx.onerror=tx.onabort=()=>reject(tx.error||Error('Не удалось сохранить проект. Возможно, недостаточно места.'));});}finally{db.close();}
}
export async function readDraft(key){
 const db=await openDraftDB();try{return await new Promise((resolve,reject)=>{const tx=db.transaction('drafts','readonly'),req=tx.objectStore('drafts').get(key);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error||Error('Не удалось открыть проект.'));});}finally{db.close();}
}
