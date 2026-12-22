import {getStore} from '@netlify/blobs';
import storage from '../lib/smt/storage.cjs';
import site from '../lib/smt/site.cjs';

export const config={path:['/t7smt-dashboard','/t7smt-dashboard/setup','/T7-dashboard','/t7-dashboard','/7smt-dashboard','/r/:key/7smt'],
  rateLimit:{windowLimit:18,windowSize:60,aggregateBy:['ip','domain']}};
export default async function handler(request,context){
  const options={env:process.env,production:(context?.deploy?.context||process.env.CONTEXT)==='production',
    connect:()=>storage.openStore(getStore)};
  return site.handle(request,options);
}
