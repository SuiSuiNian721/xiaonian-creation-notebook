import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SkinRuntime as CoreSkinRuntime, localSkinDirectory, skillInstructions as readSkillInstructions } from '../modules/mc-skin/runtime.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export const skinSkillRoot=join(root,'integrations/minecraft-pixel-skin');
export const skinAdapter=join(root,'integrations/minecraft-skin/skin_adapter.py');

export { localSkinDirectory };
export class SkinRuntime extends CoreSkinRuntime {
  constructor(options){super({...options,skillRoot:skinSkillRoot,adapterPath:skinAdapter});}
}
export function skillInstructions(){return readSkillInstructions(skinSkillRoot);}
