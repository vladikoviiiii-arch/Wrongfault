const {contextBridge,ipcRenderer:r}=require('electron');
const on=(c,f)=>r.on(c,(e,...a)=>f(...a));
contextBridge.exposeInMainWorld('wf',{
 getSettings:()=>r.invoke('settings:get'),setSettings:s=>r.invoke('settings:set',s),
 listWindows:()=>r.invoke('windows:list'),start:t=>r.invoke('track:start',t),stop:()=>r.invoke('track:stop'),
 save:o=>r.invoke('save',o),handbook:()=>r.invoke('handbook'),pickDir:()=>r.invoke('pick:dir'),
 install:d=>r.invoke('install',d),launch:d=>r.invoke('launch',d),
 showFile:p=>r.invoke('show:file',p),version:()=>r.invoke('version'),hotkeyStatus:()=>r.invoke('hotkeys:failed'),checkUpdate:()=>r.invoke('update:check'),openUrl:u=>r.invoke('open:url',u),
 onEntry:f=>on('entry',f),onEnded:f=>on('ended',f),onHotkey:f=>on('hotkey',f)});
