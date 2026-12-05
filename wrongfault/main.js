const {app,BrowserWindow,ipcMain,globalShortcut,dialog,shell}=require('electron');
process.on('uncaughtException',e=>{try{require('electron').dialog.showErrorBox('Wrongfault error',String(e.stack||e))}catch{}console.error(e)});process.on('unhandledRejection',e=>console.error('Unhandled:',e));
const fs=require('fs'),path=require('path');
const {execFile,spawn}=require('child_process');
const {Tracker}=require('./tracker');
const SETUP=process.argv.includes('--setup');
const defaults={wording:false,updateCheck:true,theme:'dark',autoClear:true,autoScroll:true,minSeverity:'Info',exportFormat:'json',exportDir:'',
 hotkeys:{run:'Ctrl+Alt+Shift+R',stop:'Ctrl+Alt+Shift+S',open:'Ctrl+Alt+Shift+W'}};
const gotLock=SETUP||app.requestSingleInstanceLock();if(!gotLock)app.quit();
app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.show();win.focus()}});
let win,tracker,sfile;
const load=()=>{try{return {...defaults,...JSON.parse(fs.readFileSync(sfile))}}catch{return {...defaults}}};
const send=(c,...a)=>win&&!win.isDestroyed()&&win.webContents.send(c,...a);
let failed=[];
function keys(){globalShortcut.unregisterAll();failed=[];const h=load().hotkeys;
 const reg=(n,k,f)=>{try{if(k&&!globalShortcut.register(k,f))failed.push(n+' ('+k+')')}catch{failed.push(n+' ('+k+')')}};
 reg('Run',h.run,()=>send('hotkey','run'));reg('Stop',h.stop,()=>send('hotkey','stop'));
 reg('Open',h.open,()=>{if(win.isMinimized())win.restore();win.show();win.focus()})}
const procName=pid=>{try{return fs.readFileSync(`/proc/${pid}/comm`,'utf8').trim()}catch{return 'process'}};

app.whenReady().then(()=>{if(!gotLock)return;
 sfile=path.join(app.getPath('userData'),'settings.json');
 win=new BrowserWindow({width:SETUP?720:1120,height:SETUP?540:760,resizable:!SETUP,autoHideMenuBar:true,
  backgroundColor:'#14181d',title:'Wrongfault',
  webPreferences:{preload:path.join(__dirname,'preload.js')}});
 win.loadFile(SETUP?'app/wizard.html':'app/index.html');
 if(!SETUP)keys();
});
// Active-state rule: closing the app ends any session; nothing runs in the background.
app.on('window-all-closed',()=>{tracker&&tracker.stop();app.quit()});
app.on('will-quit',()=>globalShortcut.unregisterAll());

ipcMain.handle('settings:get',load);
ipcMain.handle('settings:set',(e,s)=>{fs.writeFileSync(sfile,JSON.stringify(s,null,2));keys()});
ipcMain.handle('windows:list',()=>new Promise(res=>{
 if(process.platform==='win32')execFile('powershell',['-NoProfile','-Command','Get-Process|Where-Object{$_.MainWindowTitle}|Select-Object Id,ProcessName,MainWindowTitle|ConvertTo-Json'],(e,o)=>{
  try{res({ok:true,list:[].concat(JSON.parse(o)).map(p=>({pid:p.Id,name:p.ProcessName,title:p.MainWindowTitle}))})}catch{res({ok:false,error:'Could not list windows.'})}});
 else execFile('wmctrl',['-lp'],(e,o)=>{
  if(e)return res({ok:false,error:'Window list needs wmctrl. Install it with: sudo apt install wmctrl. On Wayland only XWayland windows are listed.'});
  res({ok:true,list:o.split('\n').map(l=>l.match(/^\S+\s+\S+\s+(\d+)\s+\S+\s+(.*)$/)).filter(m=>m&&+m[1]>0).map(m=>({pid:+m[1],name:procName(+m[1]),title:m[2]}))})})}));
ipcMain.handle('version',()=>app.getVersion());
ipcMain.handle('hotkeys:failed',()=>failed);
ipcMain.handle('open:url',(e,u)=>/^https:\/\/github\.com\//.test(u)&&shell.openExternal(u));
ipcMain.handle('update:check',async()=>{try{
 const r=await fetch('https://api.github.com/repos/vladikoviiiii-arch/Wrongfault/releases/latest',{headers:{'User-Agent':'Wrongfault','Accept':'application/vnd.github+json'}});
 if(!r.ok)return null;const j=await r.json();
 const n=x=>String(x).replace(/^v/,'').split('.').map(y=>parseInt(y)||0);
 const a=n(j.tag_name),b=n(app.getVersion());let newer=false;
 for(let i=0;i<3;i++){if((a[i]||0)!==(b[i]||0)){newer=(a[i]||0)>(b[i]||0);break}}
 return {newer,version:String(j.tag_name).replace(/^v/,''),notes:j.body||'',url:j.html_url}}catch{return null}});
ipcMain.handle('track:start',(e,t)=>{tracker&&tracker.stop();tracker=new Tracker(t,x=>send('entry',x),()=>send('ended'));tracker.start()});
ipcMain.handle('track:stop',()=>{tracker&&tracker.stop();tracker=null});
ipcMain.handle('save',async(e,{content,ext})=>{const s=load(),name=`wrongfault-${Date.now()}.${ext}`;
 if(s.exportDir){try{fs.mkdirSync(s.exportDir,{recursive:true});const f=path.join(s.exportDir,name);fs.writeFileSync(f,content);return {path:f}}catch{}}
 const r=await dialog.showSaveDialog(win,{defaultPath:name});if(r.canceled)return null;
 try{fs.writeFileSync(r.filePath,content);return {path:r.filePath}}catch(err){return {error:err.message}}});
ipcMain.handle('show:file',(e,p)=>shell.showItemInFolder(p));
ipcMain.handle('handbook',()=>shell.openPath(app.isPackaged?path.join(process.resourcesPath,'readmewf.html'):path.join(__dirname,'readmewf.html')));
ipcMain.handle('pick:dir',async()=>{const r=await dialog.showOpenDialog(win,{properties:['openDirectory','createDirectory']});return r.canceled?null:r.filePaths[0]});

// Setup wizard: copy the app (with readmewf.html) to the chosen folder and install its runtime
ipcMain.handle('install',async(e,dest)=>{try{
 const to=path.join(dest,'Wrongfault');fs.mkdirSync(to,{recursive:true});
 for(const n of ['main.js','preload.js','tracker.js','package.json','readmewf.html','app','assets'])fs.cpSync(path.join(__dirname,n),path.join(to,n),{recursive:true});
 if(process.platform==='win32')fs.writeFileSync(path.join(to,'Wrongfault.bat'),'@echo off\r\ncd /d "%~dp0"\r\ncall npx electron .\r\nif errorlevel 1 pause\r\n');
 else fs.writeFileSync(path.join(to,'wrongfault.sh'),'#!/bin/sh\ncd "$(dirname "$0")" && npx electron .\n',{mode:0o755});
 const sh=(c,a,env)=>new Promise((ok,no)=>{const p=spawn(c,a,{cwd:to,shell:true,env:{...process.env,...env}});p.on('close',x=>x?no(new Error(c+' failed (code '+x+'). Check your internet connection and that Node.js is installed.')):ok())});
 await sh('npm',['install']);
 if(!fs.existsSync(path.join(to,'node_modules/electron/dist',process.platform==='win32'?'electron.exe':'electron'))){
  try{await sh('node',['node_modules/electron/install.js'])}catch{await sh('node',['node_modules/electron/install.js'],{ELECTRON_MIRROR:'https://npmmirror.com/mirrors/electron/'})}}
 return {ok:true,to}}catch(err){return {ok:false,error:err.message}}});
ipcMain.handle('launch',(e,to)=>{const w=process.platform==='win32';
 spawn(w?'cmd':'sh',w?['/c','Wrongfault.bat']:['wrongfault.sh'],{cwd:to,detached:true,stdio:'ignore'}).unref();app.quit()});
