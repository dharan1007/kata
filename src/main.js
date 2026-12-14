import {installInstructions} from './instructions.js';
import {createApp} from './app.js';
import {openWorkspaceBackend} from './workspace-store.js';
const root=document.getElementById('app');
async function start(){
  let storageBackend;
  try{storageBackend=await openWorkspaceBackend();}
  catch{
    const panel=document.createElement('section'),message=document.createElement('p'),retry=document.createElement('button');
    panel.id='storage-warning';
    panel.className='callout warn';
    panel.setAttribute('role','alert');
    message.textContent='Your library could not be opened safely. Close old KATA tabs, allow browser storage and try again. No saved workspace was replaced.';
    retry.type='button';retry.textContent='Retry opening the library';
    retry.addEventListener('click',()=>location.reload());
    panel.append(message,retry);root.replaceChildren(panel);
    const dispose=installInstructions(root);
    window.addEventListener('pagehide',event=>{if(!event.persisted)dispose();});
    return;
  }
  const app=createApp(root,{storageBackend});
  window.addEventListener('pagehide',event=>{if(!event.persisted)app.dispose();});
}
start();
