const fs=require('fs'),os=require('os'),path=require('path');
const {spawn}=require('child_process');

// Turns raw output lines into structured entries {sev,type,msg,detail[],src,time}
class Parser{
 constructor(emit,src){this.emit=emit;this.src=src;this.cur=null;this.t=null}
 flush(){if(this.cur){const {py,...e}=this.cur;this.emit({...e,src:this.src,time:Date.now()});this.cur=null}}
 begin(sev,type,msg,first){this.flush();this.cur={sev,type,msg:msg.trim(),detail:first?[first]:[]};clearTimeout(this.t);this.t=setTimeout(()=>this.flush(),400)}
 line(l){l=l.replace(/\r$/,'');if(!l.trim())return;let m;const c=this.cur;
  if(c&&c.py){ // Python: indented lines belong to the traceback, the first flush-left line is the exception
   if(/^\s/.test(l)){c.detail.push(l);return}
   m=l.match(/^([\w.]+):?\s*(.*)$/);c.type=m?m[1]:'Exception';c.msg=m&&m[2]?m[2]:l;c.detail.push(l);this.flush();return}
  if(/^Traceback \(most recent call last\)/.test(l)){this.begin('Error','Python Traceback','Traceback',l);this.cur.py=true;return}
  if(c&&(/^\s+(at |in |File )/.test(l)||/^(Caused by|\(Filename:)/.test(l)||/^\s*at:/.test(l)||/^\s+\^/.test(l))){c.detail.push(l);return}
  if(m=l.match(/^(?:SCRIPT )?(ERROR|WARNING):\s*(.*)$/))return this.begin(m[1]==='ERROR'?'Error':'Warning','Godot '+m[1],m[2]);
  if(m=l.match(/^[^\s:]+:\d+(?::\d+)?:\s*(fatal error|error|warning):\s*(.*)$/))return this.begin(/warn/.test(m[1])?'Warning':m[1]==='fatal error'?'Fatal':'Error','Compiler '+m[1],m[2],l);
  if(/Segmentation fault|SIGSEGV|SIGABRT|SIGFPE|SIGBUS|Access violation|AddressSanitizer|terminate called|core dumped|stack smashing/i.test(l))return this.begin('Fatal','Crash',l);
  if(/Assertion .* failed|\bassert(ion)? failed/i.test(l))return this.begin('Error','Assertion',l);
  if(m=l.match(/^(?:Uncaught\s+)?([\w$.]*(?:Error|Exception))\b:?\s*(.*)$/))return this.begin('Error',m[1],m[2]||m[1],l);
  if(/\b(fatal|panic)\b/i.test(l))return this.begin('Fatal','Fatal',l);
  if(/\b(error|exception|failed)\b/i.test(l))return this.begin('Error','Error',l);
  if(/\bwarn(ing)?\b/i.test(l))return this.begin('Warning','Warning',l);
  if(/^\s*\[?info\]?\b/i.test(l))return this.begin('Info','Info',l);
 }
}
const lines=(ps)=>{let buf='';return d=>{buf+=d;const ls=buf.split('\n');buf=ls.pop();ls.forEach(l=>ps.line(l))}};

class Tracker{
 constructor(t,emit,ended){this.t=t;this.dead=false;this.timers=[];this.files=new Set();
  this.emit=e=>{if(!this.dead)emit(e)};this.ended=()=>{if(!this.dead)ended()}}
 info(msg,sev='Info'){this.emit({sev,type:sev==='Info'?'Session':'Process',msg,detail:[],src:'wrongfault',time:Date.now()})}
 start(){const t=this.t;
  if(t.kind==='launch'){ // Launch it for me: full stdout/stderr capture + exit status
   this.info('Launching: '+t.cmd);
   const p=this.proc=spawn(t.cmd,{shell:true,cwd:t.cwd||undefined});
   p.stdout.on('data',lines(new Parser(this.emit,'stdout')));p.stderr.on('data',lines(new Parser(this.emit,'stderr')));
   p.on('error',e=>this.info('Could not launch: '+e.message,'Fatal'));
   p.on('close',(c,sig)=>{setTimeout(()=>{this.info(c===0?'Program exited normally (code 0)':'Program exited with '+(sig?'signal '+sig:'code '+c),c===0?'Info':'Fatal');this.ended()},450)});
  }else{ // Select Window: watch the process, tail its logs
   this.info(`Watching ${t.name} (pid ${t.pid}): ${t.title}`);
   this.timers.push(setInterval(()=>{try{process.kill(t.pid,0)}catch{this.info(t.name+' is no longer running (closed or crashed)','Fatal');this.ended();this.stop()}},1000));
   this.timers.push(setInterval(()=>this.discover(),3000));this.discover();
  }}
 discover(){const t=this.t,c=[...(t.logs||[])],h=os.homedir();
  if(process.platform==='linux')try{for(const f of fs.readdirSync(`/proc/${t.pid}/fd`))try{const p=fs.readlinkSync(`/proc/${t.pid}/fd/${f}`);if(/\.(log|txt)$/.test(p)&&fs.statSync(p).isFile())c.push(p)}catch{}}catch{}
  const walk=(d,n)=>{try{for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory()){if(n>0)walk(p,n-1)}else if(/^(Player|godot)\.log$/i.test(e.name)&&Date.now()-fs.statSync(p).mtimeMs<36e5)c.push(p)}}catch{}};
  [path.join(h,'.config/unity3d'),path.join(h,'.local/share/godot/app_userdata'),path.join(h,'AppData/LocalLow'),path.join(h,'AppData/Roaming/Godot/app_userdata')].forEach(d=>walk(d,3));
  c.forEach(f=>this.tail(f))}
 tail(f){if(this.files.has(f))return;let pos;try{pos=fs.statSync(f).size}catch{return}
  this.files.add(f);this.info('Tailing log: '+f);const feed=lines(new Parser(this.emit,path.basename(f)));
  this.timers.push(setInterval(()=>{try{const s=fs.statSync(f).size;if(s<pos)pos=0;if(s>pos){const fd=fs.openSync(f,'r'),b=Buffer.alloc(s-pos);fs.readSync(fd,b,0,b.length,pos);fs.closeSync(fd);pos=s;feed(b.toString())}}catch{}},500))}
 stop(){this.dead=true;this.timers.forEach(clearInterval);
  if(this.proc&&!this.proc.killed){if(process.platform==='win32')spawn('taskkill',['/pid',String(this.proc.pid),'/t','/f']);else this.proc.kill()}}
}
module.exports={Tracker};
