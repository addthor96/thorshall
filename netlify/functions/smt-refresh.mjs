import {getStore} from '@netlify/blobs';
import storage from '../lib/smt/storage.cjs';
import site from '../lib/smt/site.cjs';

export const config={schedule:'17 */6 * * *'};
export default async function handler(request,context){
  const options={env:process.env,production:(context?.deploy?.context||process.env.CONTEXT)==='production',
    connect:()=>storage.openStore(getStore)};
  try{await site.refresh(options)}catch{throw Error('Campaign refresh unavailable. Check the last saved report.')}
}
