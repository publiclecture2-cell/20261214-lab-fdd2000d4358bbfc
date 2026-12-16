import {createServer} from 'node:http';
import {Readable} from 'node:stream';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import worker from './worker.mjs';

const root=new URL('./',import.meta.url);
const state=new URL('../.admin-state/',root);
const localFiles=new URL('media/',state);
await mkdir(localFiles,{recursive:true,mode:0o700});
const password=(await readFile(new URL('password.txt',state),'utf8')).trim();
const database=new DatabaseSync(fileURLToPath(new URL('cards.sqlite',state)));
database.exec(await readFile(new URL('schema.sql',root),'utf8'));
const DB={
  prepare(query){return {bind(...parameters){return {
    first:async()=>database.prepare(query).get(...parameters),
    run:async()=>database.prepare(query).run(...parameters)
  };}};}
};
const MEDIA={
  async get(key){
    try{
      if(key.startsWith('seed/')){
        const image=await readFile(new URL('../source-watch/card-news/backgrounds/'+key.slice(5),root));
        return {body:image,httpMetadata:{contentType:'image/jpeg'}};
      }
      const file=key.replaceAll('/','-');
      const [body,contentType]=await Promise.all([readFile(new URL(file,localFiles)), readFile(new URL(file+'.type',localFiles),'utf8')]);
      return {body,httpMetadata:{contentType}};
    }catch(error){if(error.code==='ENOENT')return null;throw error;}
  },
  async put(key,bytes,{httpMetadata}){
    const file=key.replaceAll('/','-');
    await writeFile(new URL(file,localFiles),bytes,{mode:0o600});
    await writeFile(new URL(file+'.type',localFiles),httpMetadata.contentType,{mode:0o600});
  }
};
const types={html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8',json:'application/json'};
const ASSETS={async fetch(req){
  const path=new URL(req.url).pathname;
  if(!/^\/admin-assets\/[\w.-]+$/.test(path))return new Response('Not found',{status:404});
  const name=path.split('/').pop();
  try{return new Response(await readFile(new URL('admin/'+name,root)),{headers:{'Content-Type':types[name.split('.').pop()]}});}
  catch(error){if(error.code==='ENOENT')return new Response('Not found',{status:404});throw error;}
}};
const env={DB,MEDIA,ASSETS,ADMIN_PASSWORD_SHA256:createHash('sha256').update(password).digest('hex')};
createServer(async (incoming,outgoing)=>{
  try{
    const headers=new Headers(incoming.headers);
    headers.delete('CF-Connecting-IP');
    const req=new Request(new URL(incoming.url,'http://localhost:8787'),{
      method:incoming.method,headers,
      ...(['GET','HEAD'].includes(incoming.method)?{}:{body:Readable.toWeb(incoming),duplex:'half'})
    });
    const res=await worker.fetch(req,env);
    outgoing.writeHead(res.status,Object.fromEntries(res.headers));
    if(res.body)Readable.fromWeb(res.body).pipe(outgoing);
    else outgoing.end();
  }catch(error){console.error(error);outgoing.writeHead(500);outgoing.end();}
}).listen(8787,'127.0.0.1');
