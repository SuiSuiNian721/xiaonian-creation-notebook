import * as mcp from '@deepseek-ai/dsh-mcp-client';
import z from '@deepseek-ai/schemastery';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

export const name='ai-future-drawing';
export const inject=['tools'];
export const Config=z.object({serviceUrl:z.string().default('http://127.0.0.1:8188'),comfyPath:z.string().default('')});
export async function apply(ctx,config={}){
  const profile=ctx.get('profileContext')?.dir;
  if(!profile)throw new Error('请在 DSH profile 中加载绘图插件。');
  await mcp.apply(ctx,{
    serverName:'future_drawing',transport:'stdio',command:process.execPath,
    args:[fileURLToPath(new URL('./server.mjs',import.meta.url))],cwd:profile,
    env:{ELECTRON_RUN_AS_NODE:'1',AI_FUTURE_DRAWING_CONFIG:JSON.stringify({dataDir:join(profile,'data/ai-future-drawing'),serviceUrl:config.serviceUrl||'http://127.0.0.1:8188',comfyPath:config.comfyPath||''})},
    toolCallTimeoutMs:180000,failOnStartupError:true,
  });
}
