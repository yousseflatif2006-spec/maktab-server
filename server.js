import express from 'express';import cors from 'cors';import multer from 'multer';import sharp from 'sharp';
import {spawn} from 'child_process';import fs from 'fs/promises';import path from 'path';import os from 'os';import crypto from 'crypto';
const app=express(),PORT=process.env.PORT||8080,KEY=process.env.ANTHROPIC_API_KEY,MODEL=process.env.MODEL||'claude-sonnet-5-5';
app.use(cors());app.use(express.json({limit:'1mb'}));app.use(express.static('public'));
const up=multer({dest:os.tmpdir(),limits:{fileSize:25e6,files:7}});
// حد بسيط: ٣٠ طلب في الساعة لكل جهاز (بدّله بحسابات مستخدمين لاحقًا)
const hits=new Map();
const limit=(req,res,next)=>{const k=req.ip,now=Date.now(),a=(hits.get(k)||[]).filter(t=>now-t<36e5);if(a.length>=30)return res.status(429).json({error:'وصلت للحد المسموح. جرّب بعد ساعة.'});a.push(now);hits.set(k,a);next()};
const run=(cmd,args)=>new Promise((ok,no)=>{const p=spawn(cmd,args);let o='',e='';p.stdout.on('data',d=>o+=d);p.stderr.on('data',d=>e+=d);p.on('close',c=>c?no(new Error(e.slice(-400))):ok(o))});
// ===== اشتراك Pro: كود خاص لكل إيميل + باسورد المالك =====
app.set('trust proxy',1);
const SECRET=process.env.PRO_SECRET||'',ADMIN=process.env.ADMIN_CODE||'',REVOKED=(process.env.REVOKED||'').toLowerCase().split(',').map(x=>x.trim());
const norm=e=>String(e||'').trim().toLowerCase();
const mk=e=>crypto.createHmac('sha256',SECRET).update(norm(e)).digest('hex').slice(0,10).toUpperCase();
const same=(a,b)=>{a=Buffer.from(String(a));b=Buffer.from(String(b));return a.length===b.length&&crypto.timingSafeEqual(a,b)};
const tries=new Map();
const locked=req=>(tries.get(req.ip)||0)>=20;
const fail=req=>{tries.set(req.ip,(tries.get(req.ip)||0)+1);setTimeout(()=>{const n=(tries.get(req.ip)||1)-1;n>0?tries.set(req.ip,n):tries.delete(req.ip)},36e5)};
const LOCK={ok:false,error:'محاولات غلط كتير. جرّب بعد ساعة.'};
app.post('/api/pro',(req,res)=>{
 if(!SECRET||!ADMIN)return res.status(500).json({ok:false,error:'السيرفر مش متظبط.'});
 if(locked(req))return res.status(429).json(LOCK);
 const{email,code}=req.body||{},e=norm(email),c=String(code||'').trim();
 if(same(c,ADMIN))return res.json({ok:true,admin:true});
 if(!e||REVOKED.includes(e)||!same(c.toUpperCase(),mk(e))){fail(req);return res.json({ok:false,error:'الكود أو الإيميل غلط.'})}
 res.json({ok:true})});
app.post('/api/issue',(req,res)=>{
 if(locked(req))return res.status(429).json(LOCK);
 const{admin,email}=req.body||{};
 if(!ADMIN||!same(admin||'',ADMIN)){fail(req);return res.status(403).json({error:'مش مسموح.'})}
 if(!norm(email))return res.status(400).json({error:'اكتب الإيميل.'});
 res.json({code:mk(email)})});
// ===== نهاية جزء Pro =====
app.get('/health',(_,r)=>r.json({ok:true,ai:!!KEY}));
app.post('/api/write',limit,async(req,res)=>{
 const prompt=String(req.body.prompt||'').slice(0,2000);
 if(!KEY)return res.status(500).json({error:'مفتاح الكتابة الذكية مش متضاف على السيرفر.'});
 try{const r=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',headers:{'content-type':'application/json','x-api-key':KEY,'anthropic-version':'2023-06-01'},body:JSON.stringify({model:MODEL,max_tokens:800,messages:[{role:'user',content:prompt}]})});
  const d=await r.json();if(!r.ok)throw new Error(d.error?.message||'خطأ');res.json({text:d.content.map(c=>c.text||'').join('')})}
 catch(e){res.status(502).json({error:'الكتابة ما تمتش. جرّب تاني.'})}});
const SIZE={'9:16':[720,1280],'1:1':[1080,1080],'16:9':[1280,720]};
const esc=s=>s.replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const rows=(t,n=22)=>{const r=[''];for(const w of t.split(' ')){const x=(r.at(-1)+' '+w).trim();if(x.length>n&&r.at(-1))r.push(w);else r[r.length-1]=x}return r};
function overlay(W,H,line,name,color,wm){
 const fs=Math.round(Math.min(W,H*.56)/11),rs=rows(line),y0=H*.76-(rs.length-1)*fs*.6;
 const t=(txt,x,y,s,w,a='middle',f='#fff')=>`<text x="${x}" y="${y}" font-family="Noto Sans Arabic" font-weight="${w}" font-size="${s}" fill="${f}" text-anchor="${a}" dominant-baseline="middle" direction="rtl">${esc(txt)}</text>`;
 return Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><rect y="${H*.64}" width="${W}" height="${H*.24}" fill="#000" fill-opacity=".55"/>${rs.map((r,i)=>t(r,W/2,y0+i*fs*1.2,fs,800)).join('')}${name?`<rect y="${H*.06}" width="${W}" height="${H*.085}" fill="${color}"/>`+t(name,W/2,H*.1025,H*.04,800):''}${wm?t('صُنع بـ مكتب المدير',W-20,H-24,W/26,700,'end'):''}</svg>`)}
const jobs=new Map();
app.post('/api/render',limit,up.fields([{name:'pics',maxCount:5},{name:'voice',maxCount:1}]),async(req,res)=>{
 const id=crypto.randomUUID(),dir=path.join(os.tmpdir(),'job-'+id);
 let lines;try{lines=JSON.parse(req.body.lines).map(s=>String(s).slice(0,120)).filter(Boolean).slice(0,12)}catch(e){}
 if(!lines?.length)return res.status(400).json({error:'اكتب الكلام الأول.'});
 jobs.set(id,{status:'working'});res.json({id});
 (async()=>{
  try{
   await fs.mkdir(dir);const [W,H]=SIZE[req.body.ratio]||SIZE['9:16'],pro=req.body.pro==='true',pics=req.files?.pics||[],voice=req.files?.voice?.[0];
   const color=/^#[0-9a-f]{6}$/i.test(req.body.color)?req.body.color:'#0d6b62',name=String(req.body.name||'').slice(0,40);
   let secs=Math.min(120,Math.max(5,+req.body.secs||20));
   if(voice)secs=Math.min(120,+(await run('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',voice.path])).trim()||secs);
   if(!pro)secs=Math.min(secs,30);
   const n=Math.max(pics.length,lines.length),each=secs/n,fr=Math.round(each*30),slides=[];
   for(let i=0;i<n;i++){
    const base=pics.length?sharp(pics[i%pics.length].path).rotate().resize(W,H,{fit:'cover'}):sharp({create:{width:W,height:H,channels:3,background:['#0d6b62','#b4531f','#4a2d8f','#1d5fa8'][i%4]}});
    const f=path.join(dir,`s${i}.png`);await base.composite([{input:overlay(W,H,lines[Math.min(i,lines.length-1)],name,color,!pro)}]).png().toFile(f);slides.push(f)}
   const out=path.join(dir,'out.mp4'),args=[];
   slides.forEach(f=>args.push('-framerate','30','-loop','1','-t',String(each),'-i',f));
   if(voice)args.push('-i',voice.path);
   const fl=slides.map((_,i)=>`[${i}:v]zoompan=z='1+0.12*on/${fr}':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:s=${W}x${H}:fps=30,setsar=1[v${i}]`).join(';')+`;${slides.map((_,i)=>`[v${i}]`).join('')}concat=n=${n}:v=1:a=0[v]`;
   args.push('-filter_complex',fl,'-map','[v]');if(voice)args.push('-map',`${n}:a`,'-c:a','aac','-shortest');
   args.push('-c:v','libx264','-pix_fmt','yuv420p','-preset','veryfast','-movflags','+faststart','-y',out);
   await run('ffmpeg',args);jobs.set(id,{status:'done',file:out});
   setTimeout(()=>{fs.rm(dir,{recursive:true,force:true});jobs.delete(id)},36e5);
  }catch(e){console.error(e.message);jobs.set(id,{status:'error'})}
  for(const f of Object.values(req.files||{}).flat())fs.rm(f.path,{force:true});
 })()});
app.get('/api/job/:id',(req,res)=>{const j=jobs.get(req.params.id);res.json({status:j?.status||'gone'})});
app.get('/api/video/:id',(req,res)=>{const j=jobs.get(req.params.id);j?.file?res.sendFile(j.file):res.status(404).end()});
app.listen(PORT,()=>console.log('up on '+PORT));
