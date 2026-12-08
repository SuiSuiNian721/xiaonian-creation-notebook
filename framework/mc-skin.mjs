import { SkinService } from '../modules/mc-skin/service.mjs';
import { SqliteSkinRepository } from '../modules/mc-skin/repository.mjs';
import { SkinRuntime } from './mc-skin-runtime.mjs';

export class MinecraftSkin extends SkinService {
  constructor({store,dataDir,sharedAI,complete=sharedAI.complete.bind(sharedAI),pythonPath=''}){
    const runtime=new SkinRuntime({directory:dataDir,pythonPath,getPythonPath:()=>store.module('mc-skin').config.pythonPath||''});
    super({
      repository:new SqliteSkinRepository(store.db),dataDir,runtime,complete,
      getConfig:()=>store.module('mc-skin').config,
      resolveCharacter:id=>store.requireCharacter(id),
      emit:event=>store.event(event),
      registerAsset:asset=>store.db.prepare('INSERT OR IGNORE INTO assets VALUES(?,?,?,?,?,?)').run(asset.id,asset.kind,asset.name,asset.moduleId,asset.characterId,asset.ref),
      uploadUrl:id=>'/api/modules/mc-skin/uploads/'+id,
      fileUrl:(id,file)=>'/api/modules/mc-skin/files/'+id+'/'+file
    });
  }
}
