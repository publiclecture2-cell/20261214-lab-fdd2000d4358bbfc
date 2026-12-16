const age=28800;
const keyPattern=/^(?:(?:upload|export)\/[a-f0-9-]{36}|seed\/card-[1-4][.]jpg)$/;
const sql=(env,q,...args)=>env.DB.prepare(q).bind(...args);
async function hash(text){
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)));
  return Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('');
}
function equal(a,b){
  if(a.length!==b.length)return false;
  let diff=0;
  for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}
function reply(body,type,status=200,headers={}){
  return new Response(body,{status,headers:{
    'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'self'; img-src 'self' blob:; frame-ancestors 'self'; object-src 'none'; base-uri 'none'; form-action 'self'",...headers
  }});
}
const json=(body,status=200,headers)=>reply(JSON.stringify(body),'application/json; charset=utf-8',status,headers);
function cookie(req,token,max){
  return 'dongne_admin='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+max+
    (new URL(req.url).protocol==='https:'?'; Secure':'');
}
async function readBytes(req,limit){
  if(Number(req.headers.get('content-length'))>limit)throw new RangeError();
  const reader=req.body?.getReader(), chunks=[];
  let total=0;
  if(!reader)return new Uint8Array();
  for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    total+=value.length;
    if(total>limit){await reader.cancel();throw new RangeError();}
    chunks.push(value);
  }
  const bytes=new Uint8Array(total);
  let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  return bytes;
}
const readJSON=async(req,limit)=>JSON.parse(new TextDecoder().decode(await readBytes(req,limit)));
async function login(req,env){
  const now=Date.now(),window=Math.floor(now/600000);
  const client=req.headers.get('CF-Connecting-IP')||'local';
  const result=await sql(env,'INSERT INTO login_limits VALUES(?,?,1) ON CONFLICT(client,window) DO UPDATE SET attempts=attempts+1 RETURNING attempts',client,window).first();
  if(result.attempts>10)return json({error:'로그인 시도가 너무 많습니다. 잠시 뒤 다시 시도해 주세요.'},429);
  const {password}=await readJSON(req,4096);
  if(typeof password!=='string'||!env.ADMIN_PASSWORD_SHA256||!equal(await hash(password),env.ADMIN_PASSWORD_SHA256))return json({error:'비밀번호를 확인해 주세요.'},401);
  await sql(env,'DELETE FROM login_limits WHERE window<?',window-2).run();
  await sql(env,'DELETE FROM sessions WHERE expires<=?',now).run();
  const token=(crypto.randomUUID()+crypto.randomUUID()).replaceAll('-','');
  await sql(env,'INSERT INTO sessions VALUES(?,?)',await hash(token),now+age*1000).run();
  return json({ok:true},200,{'Set-Cookie':cookie(req,token,age)});
}
async function activeSession(req,env){
  const token=req.headers.get('Cookie')?.match(/(?:^|;\s*)dongne_admin=([a-f0-9]{64})(?:;|$)/)?.[1];
  if(!token)return null;
  const digest=await hash(token);
  return (await sql(env,'SELECT expires FROM sessions WHERE token_hash=? AND expires>?',digest,Date.now()).first())?digest:null;
}
function validDeck(d){
  if(!d||typeof d.title!=='string'||d.title.length>350||typeof d.source!=='string'||d.source.length>1800||
    (d.source&&!/^https?:\/\//i.test(d.source))||!Array.isArray(d.cards)||d.cards.length!==4)return false;
  return d.cards.every(c=>c&&/^[\w-]{1,60}$/.test(c.id)&&/^#[\da-f]{6}$/i.test(c.background)&&
    Array.isArray(c.layers)&&c.layers.length<=30&&c.layers.every(l=>{
      if(!l||!['text','image'].includes(l.kind)||![l.x,l.y,l.w,l.h].every(Number.isFinite)||
        l.x<0||l.y<0||l.w<45||l.h<45||l.x+l.w>1080.001||l.y+l.h>1350.001)return false;
      return l.kind==='image'?typeof l.key==='string'&&keyPattern.test(l.key):
        typeof l.text==='string'&&l.text.length<=2500&&/^#[\da-f]{6}$/i.test(l.color)&&
        ['serif','sans','mono'].includes(l.font)&&Number.isFinite(l.size)&&l.size>=12&&l.size<=220&&
        [400,700,900].includes(l.weight)&&['left','center','right'].includes(l.align);
    }));
}
function imageType(b){
  if(b.length<12)return '';
  if([137,80,78,71,13,10,26,10].every((v,i)=>v===b[i]))return 'image/png';
  if(b[0]===255&&b[1]===216&&b[2]===255)return 'image/jpeg';
  const h=new TextDecoder().decode(b.slice(0,12));
  return h.startsWith('RIFF')&&h.endsWith('WEBP')?'image/webp':'';
}
async function asset(req,env,path){
  const url=new URL(req.url);
  url.pathname=path;
  const f=await env.ASSETS.fetch(new Request(url));
  return reply(f.body,f.headers.get('Content-Type')||'application/octet-stream',f.status);
}
async function route(req,env){
  const path=new URL(req.url).pathname, method=req.method;
  if(path==='/admin/')return new Response(null,{status:302,headers:{Location:'/admin'}});
  if(path==='/'){
    const url=new URL(req.url);
    url.pathname='/index.html';
    return env.ASSETS.fetch(new Request(url,req));
  }
  if(!(/^\/admin(?:$|[-/])/.test(path)))return env.ASSETS.fetch(req);
  if(!['GET','HEAD'].includes(method)&&req.headers.get('X-Dongne-Admin')!=='1')return json({error:'요청을 확인할 수 없습니다.'},403);
  if(path==='/admin-api/login'&&method==='POST')return login(req,env);
  const token=await activeSession(req,env);
  if(path==='/admin'&&method==='GET')return asset(req,env,token?'/admin-assets/editor.html':'/admin-assets/login.html');
  if(path.startsWith('/admin-assets/')&&method==='GET'){
    if(['/admin-assets/style.css','/admin-assets/login.js'].includes(path)||
       (token&&['/admin-assets/editor.js','/admin-assets/seed.json'].includes(path)))return asset(req,env,path);
    return json({error:'찾을 수 없습니다.'},404);
  }
  if(!token)return json({error:'관리자 로그인이 필요합니다.'},401);
  if(path==='/admin-api/logout'&&method==='POST'){
    await sql(env,'DELETE FROM sessions WHERE token_hash=?',token).run();
    return json({ok:true},200,{'Set-Cookie':cookie(req,'',0)});
  }
  if(path==='/admin-api/deck'){
    if(method==='GET'){
      const row=await sql(env,"SELECT content FROM decks WHERE id='main'").first();
      return json(row?JSON.parse(row.content):null);
    }
    if(method==='PUT'){
      const deck=await readJSON(req,500000);
      if(!validDeck(deck))return json({error:'카드 문구 또는 배치 형식이 올바르지 않습니다.'},400);
      await sql(env,"INSERT INTO decks VALUES('main',?) ON CONFLICT(id) DO UPDATE SET content=excluded.content",JSON.stringify(deck)).run();
      return json({ok:true});
    }
    if(method==='DELETE'){
      await sql(env,"DELETE FROM decks WHERE id='main'").run();
      return json({ok:true});
    }
  }
  if(['/admin-api/media','/admin-api/export'].includes(path)&&method==='POST'){
    const bytes=await readBytes(req,8*1024*1024), type=imageType(bytes);
    const exporting=path.endsWith('/export');
    if(!type||(exporting&&type!=='image/png'))return json({error:'PNG, JPEG 또는 WebP 이미지가 필요합니다.'},415);
    const key=(exporting?'export/':'upload/')+crypto.randomUUID();
    await env.MEDIA.put(key,bytes,{httpMetadata:{contentType:type}});
    return json({key},201);
  }
  if(path.startsWith('/admin-api/files/')&&method==='GET'){
    const key=path.slice('/admin-api/files/'.length);
    if(keyPattern.test(key)){
      const file=await env.MEDIA.get(key);
      if(file)return reply(file.body,file.httpMetadata.contentType);
    }
  }
  return json({error:'찾을 수 없습니다.'},404);
}
export default {async fetch(req,env){
  try{return await route(req,env);}
  catch(error){
    if(error instanceof RangeError)return json({error:'요청 용량이 너무 큽니다.'},413);
    if(error instanceof SyntaxError)return json({error:'요청 형식이 올바르지 않습니다.'},400);
    console.error(error);return json({error:'서버에서 요청을 처리하지 못했습니다.'},500);
  }
}};
