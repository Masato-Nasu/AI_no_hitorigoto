import {onRequestPost} from '../functions/api/intuition.js';
export default {async fetch(request){
 const mode=request.headers.get('X-Test-Mode'),realFetch=globalThis.fetch;let calls=0;
 globalThis.fetch=async(url,init)=>{
  calls++;const r=new Request(url,init);
  if(r.redirect!=='manual'||r.url!=='https://api.openai.com/v1/responses'||r.headers.get('Authorization')!=='Bearer fixture-only-key-123456789')throw Error('Unsafe request');
  if(mode==='redirect')return new Response('private fixture',{status:302,headers:{Location:'https://example.invalid/'}});
  if(mode==='error')return Response.json({error:{message:'private fixture'}},{status:401});
  return Response.json({output_text:'{"en":"small thought","ja":"小さな思考"}'});
 };
 try{const r=await onRequestPost({request});return Response.json({status:r.status,calls,body:await r.json(),location:r.headers.get('Location')});}
 finally{globalThis.fetch=realFetch;}
}};
