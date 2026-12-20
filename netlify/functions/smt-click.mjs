import {getStore} from '@netlify/blobs';
import storage from '../lib/smt/storage.cjs';
import site from '../lib/smt/site.cjs';

export const config={path:'/go/soccermatchtoday'};
export default async function handler(request,context){
  const options={env:process.env,production:(context?.deploy?.context||process.env.CONTEXT)==='production',
    connect:()=>storage.openStore(getStore)};
  return site.redirect(request,context,options);
}
