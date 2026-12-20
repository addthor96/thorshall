'use strict';

// Only the owner handler reads these records. Keep artwork and the destination
// outside the site bundle, trial settings, API reports and exported snapshots.
const key=id=>'artwork/'+id;
const MAX_IMAGE=256*1024;
const MAX_POST=2*MAX_IMAGE+8192;
const check=ok=>{if(!ok)throw Error('Invalid banner');};
function destination(s){
  check(typeof s==='string'&&/^https:\/\/playrainbet\.com\/[a-z0-9_-]{4,80}$/.test(s));
  return s;
}
function picture(bytes,w,h){
  check(bytes.length>=32&&bytes.length<=MAX_IMAGE);
  // Render only the expected raster formats. Never serve an uploaded document.
  let mime,width,height;
  if(bytes.toString('hex',0,16)==='89504e470d0a1a0a0000000d49484452'){
    mime='image/png';width=bytes.readUInt32BE(16);height=bytes.readUInt32BE(20);
  }else{
    check(bytes.toString('latin1',0,4)==='RIFF'&&bytes.readUInt32LE(4)+8===bytes.length&&
      bytes.toString('latin1',8,16)==='WEBPVP8 '&&bytes.toString('hex',23,26)==='9d012a');
    mime='image/webp';width=bytes.readUInt16LE(26)&16383;height=bytes.readUInt16LE(28)&16383;
  }
  check([1,2].some(scale=>width===scale*w&&height===scale*h));
  return 'data:'+mime+';base64,'+bytes.toString('base64');
}
function readRecord(item){
  check(Number.isSafeInteger(item.version)&&item.version>0);
  return {version:item.version,url:destination(item.url),
    desktop:picture(Buffer.from(item.desktop,'base64'),728,90),
    mobile:picture(Buffer.from(item.mobile,'base64'),320,100)};
}
async function load(store,id){
  try{
    const item=await store.get(key(id));
    return item===null?null:readRecord(item);
  }catch{return {unavailable:true}}
}
async function save(request,store,id){
  check(request.body&&Number(request.headers.get('content-length')||0)<=MAX_POST);
  const reader=request.body.getReader(),chunks=[];
  let size=0;
  for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    size+=value.length;
    if(size>MAX_POST){await reader.cancel();throw Error('Upload too large')}
    chunks.push(value);
  }
  const form=await new Response(Buffer.concat(chunks),{headers:{
    'Content-Type':request.headers.get('content-type')}}).formData();
  const field=name=>{check(form.getAll(name).length===1);return form.get(name)};
  check(field('action')==='banner'&&[...form.keys()].length===5);
  const version=field('version');
  const file=async name=>{
    const image=field(name);
    check(image?.size>0&&image.size<=MAX_IMAGE);
    return Buffer.from(await image.arrayBuffer()).toString('base64');
  };
  const item={version:Number(version)+1,url:destination(field('destination')),
    desktop:await file('desktop'),mobile:await file('mobile')};
  readRecord(item);
  await store.update(key(id),old=>{
    check(String(old===null?0:old.version)===version);
    return item;
  });
}
module.exports={load,save};
