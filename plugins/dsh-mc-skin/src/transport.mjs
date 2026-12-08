import {SkinError} from '../../../modules/mc-skin/contracts.mjs';

export const MAX_REQUEST_BYTES=12*1024*1024;

async function readRequest(request){
  if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw new SkinError(415,'请求需要 JSON 数据。');
  if(Number(request.headers.get('content-length'))>MAX_REQUEST_BYTES)throw new SkinError(413,'上传请求超过大小限制。');
  const reader=request.body?.getReader();if(!reader)throw new SkinError(400,'请求内容不能为空。');
  let length=0;const chunks=[];
  try{
    while(true){const {value,done}=await reader.read();if(done)break;length+=value.length;if(length>MAX_REQUEST_BYTES){await reader.cancel();throw new SkinError(413,'上传请求超过大小限制。');}chunks.push(value);}
  }finally{reader.releaseLock();}
  let input;try{input=JSON.parse(Buffer.concat(chunks,length).toString('utf8'));}catch{throw new SkinError(400,'请求不是有效的 JSON。');}
  if(!input||Array.isArray(input)||typeof input!=='object'||typeof input.action!=='string'||input.action.length>40||Object.keys(input).some(key=>!['action','value'].includes(key)))throw new SkinError(400,'请求动作或字段无效。');
  return input;
}

export function skinRequestHandler(controller){
  return async request=>{
    try{
      const input=await readRequest(request);
      request.signal.throwIfAborted();
      const value=await controller.dispatch(input.action,input.value??{},request.signal);
      return Response.json(value,{headers:{'cache-control':'no-store'}});
    }catch(error){
      const known=error instanceof SkinError;
      return Response.json({error:known?error.message:request.signal.aborted?'请求已取消。':'皮肤服务处理失败，请重试。'},{status:known?error.status:request.signal.aborted?409:500,headers:{'cache-control':'no-store'}});
    }
  };
}
