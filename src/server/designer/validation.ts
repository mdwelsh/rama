import path from 'node:path';
import ts from 'typescript';
import {installedSource} from './workspace.js';

// Compile an immutable overlay with the trusted app configuration. Never run
// scripts, configuration, or executable code supplied by the staged workspace.
export async function validatePlugins(pluginsDirectory:string,files:Map<string,Buffer>){
  const root=path.resolve(pluginsDirectory),project=path.dirname(path.dirname(root));
  const configFile=path.join(project,'tsconfig.json');
  const config=ts.readConfigFile(configFile,ts.sys.readFile);
  if(config.error)throw new Error('Cannot read Rama TypeScript configuration. Plugin changes were not applied.');
  const parsed=ts.parseJsonConfigFileContent(config.config,ts.sys,project,{noEmit:true});
  if(parsed.errors.length)throw new Error('Cannot validate Rama TypeScript configuration. Plugin changes were not applied.');
  const overlay=new Map([...files].map(([name,bytes])=>[path.join(root,name),bytes.toString('utf8')]));
  overlay.set(path.join(root,'installed.ts'),installedSource([...files.keys()]));
  const inside=(filename:string)=>path.resolve(filename).startsWith(root+path.sep);
  const host=ts.createCompilerHost(parsed.options);
  const originalRead=host.readFile,originalExists=host.fileExists,originalDirectory=host.directoryExists;
  host.readFile=filename=>inside(filename)?overlay.get(path.resolve(filename)):originalRead(filename);
  host.fileExists=filename=>inside(filename)?overlay.has(path.resolve(filename)):originalExists(filename);
  host.directoryExists=directory=>inside(directory)?[...overlay.keys()].some(file=>file.startsWith(path.resolve(directory)+path.sep)):(originalDirectory?.(directory)??false);
  host.getSourceFile=(filename,languageVersion,onError)=>{
    try{const text=host.readFile(filename);return text===undefined?undefined:ts.createSourceFile(filename,text,languageVersion,true);}
    catch(error){onError?.(String(error));return undefined;}
  };
  const names=[...parsed.fileNames.filter(file=>!inside(file)),...[...overlay.keys()].filter(file=>/\.[cm]?tsx?$/.test(file))];
  const program=ts.createProgram(names,parsed.options,host);
  const errors=ts.getPreEmitDiagnostics(program).filter(error=>error.category===ts.DiagnosticCategory.Error);
  if(errors.length){
    const details=errors.slice(0,8).map(error=>{
      const location=error.file&&inside(error.file.fileName)?path.relative(root,error.file.fileName):'Plugin integration';
      return location+': '+ts.flattenDiagnosticMessageText(error.messageText,' ');
    });
    throw new Error('Plugin TypeScript validation failed. Staged edits are preserved.\n'+details.join('\n'));
  }
}
