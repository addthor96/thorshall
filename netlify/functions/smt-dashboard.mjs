import {getStore} from '@netlify/blobs';
import storage from '../lib/smt/storage.cjs';
import cfg from '../lib/smt/config.cjs';
import site from '../lib/smt/site.cjs';

export const config={path:['/7smt-dashboard','/admin/7smt'],
  rateLimit:{windowLimit:30,windowSize:60,aggregateBy:['ip','domain']}};
export default async function handler(request,context){
  const options={env:process.env,production:(context?.deploy?.context||process.env.CONTEXT)==='production',
    connect:()=>storage.openStore(getStore)};
  // One-time production migration. The binding is fixed by the existing
  // campaign configuration. Request data never enters the record.
  const url=new URL(request.url);
  if(options.production&&url.origin===cfg.ORIGIN&&request.method==='GET'&&
     [cfg.PATH,cfg.ADMIN].includes(url.pathname)){
    if(url.search)return new Response(null,{status:303,headers:{Location:url.pathname,'Cache-Control':'private, no-store'}});
    if(url.pathname===cfg.PATH&&!request.headers.get('cookie')?.includes('th_stats_session=')){
      const res=await site.handle(request,options);
      if(res.status!==200)return res;
      try{
        const storage=options.connect(), key='binding/soccermatchtoday';
        await storage.update(key,old=>old===null?{id:cfg.campaign.id}:undefined);
        if((await storage.get(key))?.id!==cfg.campaign.id)return res;
        const html=await res.clone().text();
        return new Response(html.replace('Private report · Session expires after four hours',
          'Read-only report · Sessions expire after four hours'),{headers:res.headers});
      }catch{return res}
    }
  }
  return site.handle(request,options);
}
