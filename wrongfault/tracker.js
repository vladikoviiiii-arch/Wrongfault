const fs=require('fs'),os=require('os'),path=require('path');
const {spawn}=require('child_process');

// Turns raw output lines into structured entries {sev,type,msg,detail[],src,time}
const BASE=p=>String(p).split(/[\\/]/).pop();
const SKIP=/node:internal|node_modules|java\.base|jdk\.internal|sun\.reflect|System\.|site-packages|[\\/]lib[\\/]python|<frozen|\/usr\/lib|[\\/]go[\\/]src[\\/]runtime|[\\/]rustc[\\/]|\.cargo[\\/]registry/;
function locate(e){const L=[...e.detail,e.msg],c=[];let m;
 for(const l of L){
  if(m=l.match(/File "([^"]+)", line (\d+)/))c.push([m[1],m[2],l]);
  else if(m=l.match(/\(([^()]+?):(\d+)(?::\d+)?\)\s*$/))c.push([m[1],m[2],l]);
  else if(m=l.match(/^\s*at\s+(?:.*?\s)?((?:[A-Za-z]:)?[^\s():]+):(\d+)(?::\d+)?\s*$/))c.push([m[1],m[2],l]);
  else if(m=l.match(/\sin\s+(.+?):line\s+(\d+)/))c.push([m[1],m[2],l]);
  else if(m=l.match(/^((?:[A-Za-z]:)?[^\s:()]+\.\w+):(\d+)(?::\d+)?:/))c.push([m[1],m[2],l]);
  else if(m=l.match(/^(.+?)\((\d+)(?:,\d+)?\):\s*(?:fatal )?error/))c.push([m[1],m[2],l]);
  else if(m=l.match(/Script '([^']+)', Line (\d+)/))c.push([m[1],m[2],l]);
  else if(m=l.match(/-->\s*(.+?):(\d+)/))c.push([m[1],m[2],l]);
  else if(m=l.match(/([\w./\\:-]+\.(?:lua|gd|cs|py|js|ts|cpp|cc|c|h|hpp|java|rs|go|rb|php)):(\d+)/))c.push([m[1],m[2],l]);
 }
 if(!c.length)return '';
 const good=c.filter(x=>!SKIP.test(x[2])&&!SKIP.test(x[0]));
 const py=/File "/.test(e.detail.join('\n'));
 const p=py?(good.length?good[good.length-1]:c[c.length-1]):(good[0]||c[0]);
 return BASE(p[0])+':'+p[1]}
const WORDS=[['Syntax error',/SyntaxError|syntax error|expected ['‘;]|unexpected (token|symbol|end)|ParseError|IndentationError/i],
 ['Undefined name',/NameError|ReferenceError|is not defined|attempt to call a nil|undeclared|is not a valid member/i],
 ['Null reference',/NullPointer|NullReference|null reference|nil value|Cannot read propert|of undefined|of null|NoneType|nil pointer|unwrap\(\) on a .None|attempt to index (a )?nil|nil with/i],
 ['Division by zero',/ZeroDivision|by zero|DivideByZero|SIGFPE/i],
 ['Index out of range',/IndexError|IndexOutOfBounds|OutOfRange|out of range|out of bounds|ArrayIndex/i],
 ['Missing key',/KeyError|NoSuchElement|key not found|KeyNotFound/i],
 ['Wrong type',/TypeError|ClassCast|InvalidCast|attempt to (perform|compare|concatenate)|not a function|not callable/i],
 ['Invalid value',/ValueError|IllegalArgument|NumberFormat|invalid (value|literal|argument)/i],
 ['Missing module',/ModuleNotFound|ImportError|Cannot find module|ClassNotFound|NoClassDefFound|shared object|\bDLL\b/i],
 ['Assertion failed',/Assertion|\bassert/i],
 ['Out of memory',/MemoryError|OutOfMemory|bad_alloc|out of memory/i],
 ['Stack overflow',/RecursionError|StackOverflow|call stack size|stack overflow/i],
 ['File problem',/FileNotFound|IOException|ENOENT|EACCES|Permission denied|No such file|PermissionError/i],
 ['Network problem',/ConnectionError|ECONNREFUSED|ECONNRESET|Socket|timed? ?out|ETIMEDOUT|UnknownHost|getaddrinfo/i],
 ['Memory crash',/Segmentation|SIGSEGV|SIGBUS|Access violation|core dumped|stack smashing|AddressSanitizer/i]];
function classify(e){const t=e.type+' '+e.msg;
 if(e.src==='wrongfault')return /exited with|no longer running/.test(e.msg)&&e.sev==='Fatal'?'Program stopped':e.type;
 for(const [n,r] of WORDS.slice(0,1))if(r.test(t))return n;
 if(/^Compiler/.test(e.type))return 'Compile error';
 for(const [n,r] of WORDS.slice(1))if(r.test(t))return n;
 return e.sev==='Warning'?'Warning':e.sev==='Info'?e.type:'Other error'}
const finish=e=>{e.loc=locate(e);e.wf=classify(e);return e};
class Parser{
 constructor(emit,src){this.emit=emit;this.src=src;this.cur=null;this.t=null}
 flush(){if(this.cur){const {py,msgd,...e}=this.cur;this.emit(finish({...e,src:this.src,time:Date.now()}));this.cur=null}}
 begin(sev,type,msg,first){this.flush();this.cur={sev,type,msg:msg.trim(),detail:first?[first]:[]};clearTimeout(this.t);this.t=setTimeout(()=>this.flush(),900)}
 line(l){l=l.replace(/\r$/,'').replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z,[\d.]+,[0-9a-f]+,\d+(?: \[[^\]]+\])?\s*/,'');if(!l.trim())return;let m;const c=this.cur;
  if(c&&c.py){ // Python: indented lines belong to the traceback, the first flush-left line is the exception
   if(/^\s/.test(l)){c.detail.push(l);return}
   m=l.match(/^([\w.]+):?\s*(.*)$/);c.type=m?m[1]:'Exception';c.msg=m&&m[2]?m[2]:l;c.detail.push(l);this.flush();return}
  if(c&&c.type==='Rust panic'&&!c.msgd&&!/^(note:|stack backtrace)/.test(l)&&!/^\s/.test(l)){c.msg=l.trim();c.msgd=true;c.detail.push(l);return}
  if(c&&(c.type==='Rust panic'||c.type==='Go panic')&&!/^(thread '|panic:)/.test(l)){c.detail.push(l);return}
  if(/^Traceback \(most recent call last\)/.test(l)){this.begin('Error','Python Traceback','Traceback',l);this.cur.py=true;return}
  if(c&&(/^\s+(at |in |File )/.test(l)||/^(Caused by|\(Filename:|stack traceback:)/.test(l)||/^\s*at:/.test(l)||/^\s+\^/.test(l)||/^\s*\.\.\. \d+ more/.test(l)||/^\s+(\[C\]|\S+\.lua):/.test(l)||/^(Stack Begin|Stack End|Script '.*', Line \d+)/.test(l)||/^\s*(-->|\d* ?\|)/.test(l)||/^\s+\d+:\s/.test(l)||/^stack backtrace:/.test(l))){c.detail.push(l);return}
  if(/\b(0|no|zero|without)\s+(errors?|warnings?|failures?|exceptions?)\b|\b(errors?|warnings?|failures?):\s*0\b|\b0 failed\b/i.test(l))return;
  if(/^(During handling of the above exception|The above exception was the direct cause)/.test(l))return;
  if(m=l.match(/^thread '([^']*)' panicked at (.*)$/)){this.begin('Fatal','Rust panic',m[2],l);this.cur.msgd=/^'/.test(m[2]);return}
  if(m=l.match(/^panic: (.*)$/))return this.begin('Fatal','Go panic',m[1],l);
  if(m=l.match(/^error(?:\[E\d+\])?: (.*)$/))return this.begin('Error','Compiler error',m[1],l);
  if(m=l.match(/^warning(?:\[\w+\])?: (.*)$/))return this.begin('Warning','Compiler warning',m[1],l);
  if(m=l.match(/^(?:lua\d*:\s*)?(?:[^\s:]+[\\/])*[^\s:]+\.lua:(\d+):\s*(.*)$/))return this.begin('Error','Lua error',m[2],l);
  if(m=l.match(/^(?:SCRIPT )?(ERROR|WARNING):\s*(.*)$/))return this.begin(m[1]==='ERROR'?'Error':'Warning','Godot '+m[1],m[2]);
  if(m=l.match(/^(?:[A-Za-z]:)?[^\s:]+:\d+(?::\d+)?:\s*(fatal error|error|warning):\s*(.*)$/))return this.begin(/warn/.test(m[1])?'Warning':m[1]==='fatal error'?'Fatal':'Error','Compiler '+m[1],m[2],l);
  if(m=l.match(/^.+?\(\d+(?:,\d+)?\):\s*(fatal error|error|warning)\s+([A-Z]+\d+):\s*(.*)$/))return this.begin(/warn/.test(m[1])?'Warning':m[1]==='fatal error'?'Fatal':'Error','Compiler '+m[1],m[2]+': '+m[3],l);
  if(m=l.match(/^([A-Za-z_][\w. ]*):(\d+):\s*(attempt to .*|.*(?:error|invalid|expected|bad argument|not a valid member|cannot|unable).*)$/))return this.begin('Error','Luau error',m[3],l);
  if(/Segmentation fault|SIGSEGV|SIGABRT|SIGFPE|SIGBUS|Access violation|AddressSanitizer|terminate called|core dumped|stack smashing/i.test(l))return this.begin('Fatal','Crash',l);
  if(/Assertion .* failed|\bassert(ion)? failed/i.test(l))return this.begin('Error','Assertion',l);
  if(m=l.match(/^Exception in thread "[^"]*"\s+([\w$.]+)(?::\s*(.*))?$/))return this.begin('Error',m[1].split('.').pop(),m[2]||m[1],l);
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
 info(msg,sev='Info'){this.emit(finish({sev,type:sev==='Info'?'Session':'Process',msg,detail:[],src:'wrongfault',time:Date.now()}))}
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
   let n=0;this.timers.push(setInterval(()=>{n++;if(n<10||n%5===0)this.discover()},3000));this.discover();
  }}
 discover(){const t=this.t,c=[...(t.logs||[])],h=os.homedir();
  if(process.platform==='linux')try{for(const f of fs.readdirSync(`/proc/${t.pid}/fd`))try{const p=fs.readlinkSync(`/proc/${t.pid}/fd/${f}`);if(/\.(log|txt)$/.test(p)&&fs.statSync(p).isFile())c.push(p)}catch{}}catch{}
  const w=[];const walk=(d,n)=>{try{for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory()){if(n>0)walk(p,n-1)}else if(/^(Player|godot)\.log$/i.test(e.name)&&Date.now()-fs.statSync(p).mtimeMs<36e5)w.push(p)}}catch{}};
  [path.join(h,'.config/unity3d'),path.join(h,'.local/share/godot/app_userdata'),path.join(h,'AppData/LocalLow'),path.join(h,'AppData/Roaming/Godot/app_userdata')].forEach(d=>walk(d,3));
  const nm=s=>String(s).toLowerCase().replace(/[^a-z0-9]/g,''),me=nm(t.name+' '+t.title);
  const mine=p=>p.split(/[\\/]/).slice(0,-1).reverse().filter(d=>!/^logs?$/i.test(d)).slice(0,2).some(d=>{const k=nm(d);return k.length>=3&&(me.includes(k)||(nm(t.name).length>=3&&k.includes(nm(t.name))))});
  const ok=w.filter(mine);
  if(w.length>ok.length&&!this.skipNote){this.skipNote=1;this.info('Skipped '+(w.length-ok.length)+' log file(s) that may belong to other programs. Add a log path in Select Window to watch one anyway.')}
  c.push(...ok);
  if(/roblox/i.test(t.name+t.title))try{const d=path.join(process.env.LOCALAPPDATA||path.join(h,'AppData','Local'),'Roblox','logs');
   const f=fs.readdirSync(d).filter(n=>/\.log$/i.test(n)).map(n=>[n,fs.statSync(path.join(d,n)).mtimeMs]).sort((a,b)=>b[1]-a[1]);
   if(f[0]&&Date.now()-f[0][1]<36e5)c.push(path.join(d,f[0][0]))}catch{}
  c.forEach(f=>this.tail(f))}
 tail(f){if(this.files.has(f))return;let pos;try{pos=fs.statSync(f).size}catch{return}
  this.files.add(f);this.info('Tailing log: '+f);const feed=lines(new Parser(this.emit,path.basename(f)));
  this.timers.push(setInterval(()=>{try{const s=fs.statSync(f).size;if(s<pos)pos=0;if(s>pos){const fd=fs.openSync(f,'r'),b=Buffer.alloc(s-pos);fs.readSync(fd,b,0,b.length,pos);fs.closeSync(fd);pos=s;feed(b.toString())}}catch{}},500))}
 stop(){this.dead=true;this.timers.forEach(clearInterval);
  if(this.proc&&!this.proc.killed){if(process.platform==='win32')spawn('taskkill',['/pid',String(this.proc.pid),'/t','/f']);else this.proc.kill()}}
}
module.exports={Tracker,Parser};
