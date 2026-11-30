import {createHash,randomUUID} from 'node:crypto';
import {lstat,mkdir,readdir,readFile,realpath,rename,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';
import type {DesignerChange} from '../../shared/designer.js';

const skipped=new Set(['.designer','installed.ts']);
const forbidden=new Set(['.git','.codex','.agents','node_modules']);
const maxFileBytes=2*1024*1024,maxTotalBytes=24*1024*1024;
type Files=Map<string,Buffer>;
export async function scanPlugins(root:string):Promise<Files>{
  const files:Files=new Map();let total=0;
  async function visit(directory:string,prefix:string){
    for(const entry of await readdir(directory,{withFileTypes:true})){
      if(skipped.has(entry.name))continue;
      if(forbidden.has(entry.name))throw new Error(`Designer does not allow configuration or dependency directories: ${prefix+entry.name}`);
      const relative=prefix+entry.name,filename=path.join(directory,entry.name),info=await lstat(filename);
      if(info.isSymbolicLink()||(!info.isDirectory()&&!info.isFile()))throw new Error(`Unsupported plugin path: ${relative}. Symlinks and special files are not allowed in Designer.`);
      if(info.isDirectory()){await visit(filename,relative+'/');continue;}
      if(info.nlink!==1)throw new Error(`Hard-linked plugin files cannot be edited in Designer: ${relative}`);
      if(info.size>maxFileBytes||(total+=info.size)>maxTotalBytes)throw new Error('Designer plugin workspace exceeds its size limit.');
      files.set(relative,await readFile(filename));
    }
  }
  const info=await lstat(root);if(!info.isDirectory()||info.isSymbolicLink())throw new Error('Designer needs a real plugin directory.');
  await visit(root,'');return files;
}
const equal=(a:Files,b:Files)=>a.size===b.size&&[...a].every(([file,bytes])=>b.get(file)?.equals(bytes));
const preview=(bytes?:Buffer)=>bytes&&bytes.length<=64000&&!bytes.includes(0)?bytes.toString('utf8'):undefined;
export class DesignerWorkspace {
  private constructor(readonly root:string,readonly directory:string,private baseline:Files){}
  static async create(pluginsRoot:string){
    const root=await realpath(pluginsRoot),baseline=await scanPlugins(root);
    const staging=path.join(root,'.designer');
    await mkdir(staging,{recursive:true,mode:0o700});
    const info=await lstat(staging);if(info.isSymbolicLink()||!info.isDirectory())throw new Error('Designer staging directory must not be a symlink.');
    const directory=path.join(staging,randomUUID(),'plugins');await mkdir(directory,{recursive:true,mode:0o700});
    for(const [file,bytes] of baseline){await mkdir(path.dirname(path.join(directory,file)),{recursive:true});await writeFile(path.join(directory,file),bytes);}
    return new DesignerWorkspace(root,await realpath(directory),baseline);
  }
  private compare(staged:Files):DesignerChange[]{
    return [...new Set([...this.baseline.keys(),...staged.keys()])].sort().flatMap(file=>{
      const before=this.baseline.get(file),after=staged.get(file);
      if(before?.equals(after??Buffer.alloc(0))&&after)return [];
      return [{path:file,kind:!before?'add':!after?'delete':'update',before:preview(before),after:preview(after),bytes:after?.length??0} as DesignerChange];
    });
  }
  private reviewFiles(staged:Files){const hash=createHash('sha256');for(const [file,bytes] of [...staged].sort(([a],[b])=>a.localeCompare(b))){hash.update(file);hash.update('\0');hash.update(createHash('sha256').update(bytes).digest());}return {changes:this.compare(staged),changeToken:hash.digest('hex')};}
  async review(){return this.reviewFiles(await scanPlugins(this.directory));}
  async changes(){return (await this.review()).changes;}
  async apply(expectedToken:string,validate?:(files:Files)=>Promise<void>):Promise<number>{
    const staged=await scanPlugins(this.directory),live=await scanPlugins(this.root);
    if(!equal(live,this.baseline))throw new Error('Plugins changed outside Designer. Your staged edits are preserved; start a new chat after saving/copying them to refresh the workspace.');
    const review=this.reviewFiles(staged);
    if(review.changeToken!==expectedToken)throw new Error('Staged changes changed since review. Review them again before applying.');
    installedSource([...staged.keys()]);
    await validate?.(staged);
    const changes=this.compare(staged),written:string[]=[];
    const replace=async(file:string,bytes:Buffer)=>{
      const target=path.join(this.root,file);await mkdir(path.dirname(target),{recursive:true});
      const parent=await realpath(path.dirname(target));
      if(parent!==this.root&&!parent.startsWith(this.root+path.sep))throw new Error('Plugin destination escaped the plugin directory.');
      const temporary=target+'.designer-'+randomUUID()+'.tmp';
      try{await writeFile(temporary,bytes,{flag:'wx'});await rename(temporary,target);}finally{await rm(temporary,{force:true});}
    };
    try{
      for(const change of changes){
        written.push(change.path);
        const bytes=staged.get(change.path);
        if(bytes)await replace(change.path,bytes);else await rm(path.join(this.root,change.path));
      }
      await discoverPlugins(this.root);
      this.baseline=staged;
      return changes.length;
    }catch(error){
      for(const file of written.reverse()){const bytes=live.get(file);if(bytes)await replace(file,bytes);else await rm(path.join(this.root,file),{force:true});}
      await discoverPlugins(this.root);throw error;
    }
  }
  async close(){await rm(path.dirname(this.directory),{recursive:true,force:true});}
}
export async function discoverPlugins(root:string){
  await writeFile(path.join(root,'installed.ts'),installedSource(await readdir(root)));
}
export function installedSource(files:string[]){
  const names=files.filter(name=>!name.includes('/')&&name.endsWith('.plugin.ts')).sort();
  if(names.some(name=>!(/^[a-z0-9][a-z0-9._-]*\.plugin\.ts$/i).test(name)))throw new Error('Plugin entry filenames must contain only letters, numbers, dots, hyphens or underscores.');
  const imports=names.map((name,index)=>`import plugin${index} from './${name.replace(/\.ts$/,'.js')}';`);
  const source='// Generated by scripts/discover-plugins.mjs; do not edit.\nimport type { ScenePlugin } from "./types.js";\n'+imports.join('\n')+'\nexport const installedPlugins: ScenePlugin[] = ['+names.map((_,i)=>`plugin${i}`).join(', ')+'];\n';
  return source;
}
