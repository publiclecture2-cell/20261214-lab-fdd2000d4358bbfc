const $ = id => document.getElementById(id);
const maxWidth=1080,maxHeight=1350;
const preview=$('preview');
const notice=message=>{$('notice').textContent=message;};
const fonts={serif:'"Noto Serif CJK KR",serif',sans:'"Noto Sans CJK KR",sans-serif',mono:'monospace'};
const history=[], images=new Map();
const fields=['text','font','size','color','weight','align','x','y','w','h'];
let deck, cardIndex=0, layerIndex=0, gesture, uploadMode='add', revision=0;
const card=()=>deck.cards[cardIndex];
const layer=()=>card().layers[layerIndex];

function checkpoint(){
  history.push({deck:structuredClone(deck),cardIndex,layerIndex});
  if(history.length>60)history.shift();
  $('undo').disabled=false;
}
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));

function fitLayer(l){
  l.w=clamp(l.w,45,maxWidth);
  l.h=clamp(l.h,45,maxHeight);
  l.x=clamp(l.x,0,maxWidth-l.w);
  l.y=clamp(l.y,0,maxHeight-l.h);
}
function textBox(text,y,size,weight){
  return {kind:'text',text,x:80,y,w:920,h:180,size,color:'#202943',font:'sans',weight,align:'left'};
}
function blank(){
  return {title:'',source:'',cards:Array.from({length:4},()=>({
    id:crypto.randomUUID(),background:'#fff8eb',layers:[textBox('제목',140,88,900),textBox('본문',380,46,400)]
  }))};
}

async function api(path,method='GET',payload){
  const headers={'X-Dongne-Admin':'1'};
  const blob=payload instanceof Blob;
  if(payload!==undefined)headers['Content-Type']=blob?payload.type:'application/json';
  const res=await fetch('/admin-api/'+path,{method,headers,body:payload===undefined?undefined:blob?payload:JSON.stringify(payload)});
  if(res.status===401){location.replace('/admin');throw Error('관리자 로그인이 필요합니다.');}
  if(!res.ok)throw Error((await res.json()).error||'요청을 완료하지 못했습니다.');
  return res.json();
}
function getImage(key){
  if(!images.has(key)){
    const img=new Image();
    img.src='/admin-api/files/'+key;
    images.set(key,img.decode().then(()=>img).catch(error=>{images.delete(key);throw error;}));
  }
  return images.get(key);
}

function linesFor(ctx,text,width){
  const lines=[];
  for(const line of text.split('\n')){
    let pending='';
    for(const part of line.split(/(\s+)/)){
      if(ctx.measureText(pending+part).width<=width){pending+=part;continue;}
      if(pending.trim()){lines.push(pending.trimEnd());pending='';}
      for(const letter of part.trimStart()){
        if(pending&&ctx.measureText(pending+letter).width>width){lines.push(pending);pending='';}
        pending+=letter;
      }
    }
    lines.push(pending.trimEnd());
  }
  return lines;
}
function drawText(ctx,l){
  let size=l.size,lines;
  while(size>=1){
    ctx.font=l.weight+' '+size+'px '+fonts[l.font];
    lines=linesFor(ctx,l.text,l.w);
    if(lines.length*size*1.23<=l.h)break;
    size-=size>24?2:1;
  }
  ctx.fillStyle=l.color;ctx.textBaseline='top';ctx.textAlign=l.align;
  const x=l.x+(l.align==='center'?l.w/2:l.align==='right'?l.w:0);
  lines.forEach((line,num)=>ctx.fillText(line,x,l.y+num*size*1.23,l.w));
}
function drawImage(ctx,l,img){
  const scale=Math.min(l.w/img.naturalWidth,l.h/img.naturalHeight);
  const w=img.naturalWidth*scale,h=img.naturalHeight*scale;
  ctx.drawImage(img,l.x+(l.w-w)/2,l.y+(l.h-h)/2,w,h);
}
async function draw(canvas,c,selected=-1,strict=false){
  const ticket=canvas===preview?++revision:0;
  const media=await Promise.all(c.layers.map(l=>l.kind==='image'?getImage(l.key).catch(error=>{if(strict)throw error;return null;}):null));
  if(ticket&&ticket!==revision)return;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle=c.background;ctx.fillRect(0,0,maxWidth,maxHeight);
  c.layers.forEach((l,i)=>{
    if(l.kind==='text')drawText(ctx,l);
    else if(media[i])drawImage(ctx,l,media[i]);
  });
  const l=c.layers[selected];
  if(l){
    ctx.strokeStyle='#225aac';ctx.lineWidth=4;ctx.strokeRect(l.x,l.y,l.w,l.h);
    ctx.fillStyle='#225aac';ctx.fillRect(l.x+l.w-27,l.y+l.h-27,27,27);
  }
}
function paint(){void draw(preview,card(),layerIndex);}
function syncPanel(){
  const selected=layer();
  $('layer').replaceChildren(...card().layers.map((l,i)=>new Option(l.kind==='image'?'이미지 '+(i+1):(l.text.split('\n')[0].slice(0,32)||'글자'),i)));
  $('layer').selectedIndex=layerIndex;
  $('background').value=card().background;
  $('text-fields').hidden=selected?.kind!=='text';
  $('geometry').hidden=!selected;
  $('remove').disabled=!selected;
  $('replace').disabled=selected?.kind!=='image';
  for(const f of fields)if(selected&&f in selected)$(f).value=selected[f];
}
function refresh(){
  $('article-title').value=deck.title;
  $('article-source').value=deck.source;
  $('cards').replaceChildren(...deck.cards.map((_,i)=>{
    const button=document.createElement('button');
    button.textContent=(i+1)+'장';button.setAttribute('aria-pressed',String(i===cardIndex));
    button.onclick=()=>{cardIndex=i;layerIndex=0;refresh();};
    return button;
  }));
  $('earlier').disabled=cardIndex===0;$('later').disabled=cardIndex===3;
  $('undo').disabled=!history.length;
  syncPanel();paint();
}
function reorder(delta){
  checkpoint();
  const target=cardIndex+delta;
  [deck.cards[cardIndex],deck.cards[target]]=[deck.cards[target],deck.cards[cardIndex]];
  cardIndex=target;refresh();
}
function point(event){
  const bounds=preview.getBoundingClientRect();
  return {x:(event.clientX-bounds.left)*maxWidth/bounds.width,y:(event.clientY-bounds.top)*maxHeight/bounds.height};
}
preview.onpointerdown=event=>{
  const p=point(event);
  const l=layer();
  const resize=l&&Math.abs(p.x-l.x-l.w)<44&&Math.abs(p.y-l.y-l.h)<44;
  if(!resize){
    layerIndex=card().layers.findLastIndex(l=>p.x>=l.x&&p.x<=l.x+l.w&&p.y>=l.y&&p.y<=l.y+l.h);
    syncPanel();paint();
  }
  if(!layer())return;
  gesture={p,initial:{...layer()},layer:layer(),resize,recorded:false};
  preview.setPointerCapture(event.pointerId);
};
preview.onpointermove=event=>{
  if(!gesture)return;
  const {p,initial,resize,layer:l}=gesture, end=point(event);
  const dx=Math.round(end.x-p.x),dy=Math.round(end.y-p.y);
  if(!dx&&!dy&&!gesture.recorded)return;
  if(!gesture.recorded){checkpoint();gesture.recorded=true;}
  if(resize){
    l.w=clamp(initial.w+dx,45,maxWidth-l.x);l.h=clamp(initial.h+dy,45,maxHeight-l.y);
  }else{
    l.x=clamp(initial.x+dx,0,maxWidth-l.w);l.y=clamp(initial.y+dy,0,maxHeight-l.h);
  }
  for(const f of ['x','y','w','h'])$(f).value=l[f];
  paint();
};
preview.onlostpointercapture=()=>{gesture=null;};

for(const [id,field] of [['article-title','title'],['article-source','source']]){
  $(id).onfocus=()=>checkpoint();
  $(id).oninput=()=>{deck[field]=$(id).value;};
}
$('text').onfocus=()=>checkpoint();
$('text').oninput=()=>{if(layer()?.kind==='text'){layer().text=$('text').value;paint();}};
for(const field of fields.filter(f=>f!=='text')){
  $(field).onchange=()=>{
    if(!layer()||!$(field).reportValidity())return;
    checkpoint();
    layer()[field]=['size','weight','x','y','w','h'].includes(field)?Number($(field).value):$(field).value;
    fitLayer(layer());syncPanel();paint();
  };
}
$('background').onchange=()=>{checkpoint();card().background=$('background').value;paint();};
$('layer').onchange=()=>{layerIndex=Number($('layer').value);syncPanel();paint();};
$('earlier').onclick=()=>reorder(-1);
$('later').onclick=()=>reorder(1);
$('undo').onclick=()=>{const prior=history.pop();if(prior){({deck,cardIndex,layerIndex}=prior);refresh();notice('되돌렸습니다.');}};
$('new').onclick=()=>{checkpoint();deck=blank();cardIndex=layerIndex=0;refresh();notice('새 카드 4장을 만들었습니다.');};
$('import').onclick=async()=>{
  try{
    const res=await fetch('/admin-assets/seed.json');
    if(!res.ok)throw Error('기존 편집 원본을 읽지 못했습니다.');
    checkpoint();deck=await res.json();cardIndex=layerIndex=0;refresh();notice('기존 카드 4장을 불러왔습니다.');
  }catch(error){notice(error.message);}
};
$('add-text').onclick=()=>{
  if(card().layers.length>=30){notice('카드에 요소를 30개까지 넣을 수 있습니다.');return;}
  checkpoint();layerIndex=card().layers.push(textBox('새 문구',500,48,700))-1;syncPanel();$('text').focus();paint();
};
$('remove').onclick=()=>{if(layer()){checkpoint();card().layers.splice(layerIndex,1);layerIndex=0;syncPanel();paint();}};
for(const [id,mode] of [['add-image','add'],['replace','replace'],['flat','flat']]){
  $(id).onclick=()=>{uploadMode=mode;$('upload').click();};
}
$('upload').onchange=async()=>{
  const file=$('upload').files[0];
  $('upload').value='';
  if(!file)return;
  if(card().layers.length>=30&&uploadMode==='add'){notice('카드에 요소를 30개까지 넣을 수 있습니다.');return;}
  const target=card(),selected=layer(),mode=uploadMode;
  try{
    if(mode==='flat'&&file.type!=='image/png')throw Error('합쳐진 카드에는 PNG 파일을 선택해 주세요.');
    if(file.size>8*1024*1024)throw Error('이미지는 8MB까지 올릴 수 있습니다.');
    notice('이미지를 올리는 중입니다.');
    await createImageBitmap(file).then(bitmap=>bitmap.close());
    const {key}=await api('media','POST',file);
    if(!deck.cards.includes(target))return;
    checkpoint();
    if(mode==='replace'&&selected?.kind==='image')selected.key=key;
    else if(mode==='flat'){
      target.layers=[{kind:'image',key,x:0,y:0,w:maxWidth,h:maxHeight}];
      if(target===card())layerIndex=0;
    }else{
      target.layers.push({kind:'image',key,x:100,y:450,w:880,h:720});
      if(target===card())layerIndex=target.layers.length-1;
    }
    syncPanel();paint();notice('이미지를 올렸습니다. 저장하면 편집에 반영됩니다.');
  }catch(error){notice(error.message);}
};
$('save').onclick=async()=>{
  try{
    if(!$('article-source').reportValidity())return;
    await api('deck','PUT',deck);notice('편집 내용을 저장했습니다.');
  }catch(error){notice(error.message);}
};
$('delete').onclick=async()=>{
  if(!confirm('서버에 저장한 카드 4장의 편집 내용을 삭제할까요?'))return;
  try{await api('deck','DELETE');checkpoint();deck=blank();cardIndex=layerIndex=0;refresh();notice('저장본을 삭제했습니다.');}
  catch(error){notice(error.message);}
};
$('logout').onclick=async()=>{try{await api('logout','POST');location.replace('/admin');}catch(error){notice(error.message);}};
$('download').onclick=async()=>{
  const button=$('download');button.disabled=true;
  const number=cardIndex+1, snapshot=structuredClone(card());
  try{
    const canvas=document.createElement('canvas');
    canvas.width=maxWidth;canvas.height=maxHeight;
    await draw(canvas,snapshot,-1,true);
    const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if(!png)throw Error('PNG로 저장하지 못했습니다.');
    await api('export','POST',png);
    const address=URL.createObjectURL(png), link=document.createElement('a');
    link.href=address;link.download='dongne-card-'+number+'.png';link.click();
    setTimeout(()=>URL.revokeObjectURL(address),1000);
    notice('PNG를 보관하고 다운로드했습니다.');
  }catch(error){notice(error.message);}
  finally{button.disabled=false;}
};
api('deck').then(saved=>{deck=saved||blank();refresh();}).catch(error=>notice(error.message));
