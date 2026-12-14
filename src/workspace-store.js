export const WORKSPACE_STORAGE_KEY='kata.v3.local';
const WORKSPACE_LOCK_NAME='kata:workspace:write:v3';

export function createWorkspacePersistence({storage=null,backend,lockManager=globalThis.navigator?.locks,onConflict=()=>{},onError=()=>{}}={}){
  let observed;
  let queue=Promise.resolve();
  const supportsCrossTabLocks=typeof lockManager?.request==='function';
  const getStorage=()=>storage??globalThis.localStorage;
  const adapter={
    getItem(key){
      const value=backend?.mode==='indexeddb'?backend.current():getStorage().getItem(key);
      if(key===WORKSPACE_STORAGE_KEY)observed=value;
      return value;
    }
  };

  function save(state,{recoveryPending=false,readUnavailable=false,allowRecoveryOverwrite=false,replace=false,clear=false,signal}={}){
    if(readUnavailable||recoveryPending&&!allowRecoveryOverwrite)return Promise.resolve(false);
    let bytes;
    try{bytes=typeof state==='string'?state:JSON.stringify(state);}catch(error){onError(error);return Promise.resolve(false);}
    const write=async()=>{
      try{
        const commit=async()=>{
          signal?.throwIfAborted();
          if(backend?.mode==='indexeddb'){
            await backend.commit(bytes,{replace,clear,signal});
            observed=bytes;
            return true;
          }
          const target=getStorage();
          if(target.getItem(WORKSPACE_STORAGE_KEY)!==observed){
            throw new Error('WORKSPACE_CONFLICT');
          }
          signal?.throwIfAborted();
          if(backend?.mode==='legacy'&&await backend.activated())throw Error('WORKSPACE_CONFLICT');
          signal?.throwIfAborted();
          if(target.getItem(WORKSPACE_STORAGE_KEY)!==observed)throw Error('WORKSPACE_CONFLICT');
          target.setItem(WORKSPACE_STORAGE_KEY,bytes);
          if(backend)backend.observe(bytes);
          observed=bytes;
          return true;
        };
        if(supportsCrossTabLocks)await lockManager.request(WORKSPACE_LOCK_NAME,{mode:'exclusive',...(signal?{signal}:{})},commit);
        else await commit();
        return true;
      }catch(error){if(signal?.aborted)throw signal.reason??error;
        if(error.message==='WORKSPACE_CONFLICT')onConflict();
        onError(error);return false;}
    };
    const result=queue.then(write,write);
    queue=result.then(()=>undefined,()=>undefined);
    return result;
  }

  return {adapter,save,supportsCrossTabLocks};
}

// Existing profiles retain their storage until an explicit migration. Once
// activated, a revision and a complete snapshot share one durable transaction.
const MARKER='kata.v4.indexeddb';
const ACTIVE='active';
const PREVIOUS='previous';
function openDatabase(){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('kata.research.workspace',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('snapshots');
    request.onsuccess=()=>{
      request.result.onversionchange=()=>request.result.close();
      resolve(request.result);
    };
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>reject(Error('WORKSPACE_UPGRADE_BLOCKED'));
  });
}

function access(db,key,change,signal){
  return new Promise((resolve,reject)=>{
    signal?.throwIfAborted();
    const tx=db.transaction('snapshots',change?'readwrite':'readonly',{durability:'strict'});
    const store=tx.objectStore('snapshots');
    const request=store.get(key);
    let result,reason;
    const cancel=()=>{try{tx.abort();}catch{/* Commit already finished. */}};
    const clean=()=>signal?.removeEventListener('abort',cancel);
    signal?.addEventListener('abort',cancel,{once:true});
    request.onsuccess=()=>{
      try{
        signal?.throwIfAborted();
        result=change?change(request.result,store):request.result;
      }catch(error){reason=error;cancel();}
    };
    tx.oncomplete=()=>{clean();resolve(result);};
    tx.onabort=()=>{clean();reject(reason??signal?.reason??tx.error??Error('WORKSPACE_SAVE_FAILED'));};
  });
}

export async function openWorkspaceBackend(){
  let legacy,marked;
  try{
    legacy=localStorage.getItem(WORKSPACE_STORAGE_KEY);
    marked=localStorage.getItem(MARKER)==='1';
  }catch{return undefined;}
  if(!globalThis.indexedDB){
    if(marked)throw Error('WORKSPACE_DATABASE_UNAVAILABLE');
    return undefined;
  }
  const db=await openDatabase();
  let current=await access(db,ACTIVE);
  if(marked&&!current)throw Error('WORKSPACE_DATABASE_UNAVAILABLE');
  if(current){
    if(current.version!==1||!Number.isSafeInteger(current.revision)||typeof current.bytes!=='string')throw Error('WORKSPACE_DATABASE_INVALID');
    // Re-enter after interruption only when the original still matches.
    if(!marked&&legacy!==null){
      const prior=await access(db,PREVIOUS);
      if(prior?.bytes!==legacy)throw Error('WORKSPACE_CONFLICT');
    }
    localStorage.setItem(MARKER,'1');
    if(legacy!==null){
      if(marked)throw Error('WORKSPACE_CONFLICT');
      localStorage.removeItem(WORKSPACE_STORAGE_KEY);
    }
    return {
      mode:'indexeddb',current:()=>current.bytes,
      previous:async()=> (await access(db,PREVIOUS))?.bytes,
      async commit(bytes,{replace,clear,signal}){
        if(localStorage.getItem(WORKSPACE_STORAGE_KEY)!==null)throw Error('WORKSPACE_CONFLICT');
        const expected=current.revision;
        current=await access(db,ACTIVE,(row,store)=>{
          if(row?.revision!==expected||row.version!==1)throw Error('WORKSPACE_CONFLICT');
          if(clear)store.delete(PREVIOUS);
          else if(replace)store.put(row,PREVIOUS);
          const next={version:1,revision:expected+1,bytes};
          store.put(next,ACTIVE);
          return next;
        },signal);
      }
    };
  }
  const backend={mode:'legacy',observe:bytes=>{legacy=bytes;},activated:async()=>localStorage.getItem(MARKER)==='1'||Boolean(await access(db,ACTIVE))};
  if(navigator.locks?.request)backend.upgrade=async bytes=>{
    await navigator.locks.request(WORKSPACE_LOCK_NAME,{mode:'exclusive'},async()=>{
      if(legacy!==localStorage.getItem(WORKSPACE_STORAGE_KEY))throw Error('WORKSPACE_CONFLICT');
      await access(db,ACTIVE,(row,store)=>{
        if(row)throw Error('WORKSPACE_CONFLICT');
        const source=legacy??bytes;
        store.put({version:1,revision:0,bytes:source},PREVIOUS);
        store.add({version:1,revision:1,bytes},ACTIVE);
      });
      const saved=await access(db,ACTIVE);
      if(saved.bytes!==bytes||legacy!==localStorage.getItem(WORKSPACE_STORAGE_KEY))throw Error('WORKSPACE_CONFLICT');
      localStorage.removeItem(WORKSPACE_STORAGE_KEY);
      localStorage.setItem(MARKER,'1');
    });
  };
  return backend;
}
