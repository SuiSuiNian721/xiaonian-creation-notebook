import {build} from 'esbuild';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
await mkdir('lib',{recursive:true});
for(const entry of ['host','server'])await build({entryPoints:[resolve(`plugins/dsh-drawing/src/${entry}.mjs`)],outfile:resolve(`lib/${entry}.mjs`),bundle:true,platform:'node',format:'esm',target:'node24',external:['@deepseek-ai/*'],banner:{js:"import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);"}});
