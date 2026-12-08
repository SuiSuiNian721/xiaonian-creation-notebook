export class SkinError extends Error {
  constructor(status,message){super(message);this.name='SkinError';this.status=status;}
}

export function fields(value,allowed,label='请求'){
  if(!value||typeof value!=='object'||Array.isArray(value))throw new SkinError(400,`${label}必须是 JSON 对象。`);
  if(Object.keys(value).some(key=>!allowed.includes(key)))throw new SkinError(400,`${label}包含不支持的字段。`);
  return value;
}

export function text(value,label,max,{empty=false,trim=true}={}){
  if(typeof value!=='string'||value.length>max||value.includes('\0'))throw new SkinError(400,`${label}必须是长度不超过 ${max} 的文字。`);
  const result=trim?value.trim():value;
  if(!empty&&!result)throw new SkinError(400,`${label}不能为空。`);
  return result;
}

export function identifier(value,label='标识'){
  if(typeof value!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value))throw new SkinError(400,`${label}格式无效。`);
  return value;
}
