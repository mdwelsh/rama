import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {access,copyFile,mkdtemp,realpath,rm,writeFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {applicationToolNames} from '../../shared/application-tools.js';

const exec=promisify(execFile);
export type RunnerEvent={type:string;item?:{id:string;type:string;text?:string;command?:string;server?:string;tool?:string;changes?:{path:string;kind:string}[]};error?:{message:string};message?:string};
export interface DesignerRunner {run(prompt:string,signal:AbortSignal):AsyncIterable<RunnerEvent>;close():Promise<void>;}
type Thread={runStreamed(input:string,options:{signal:AbortSignal}):Promise<{events:AsyncIterable<RunnerEvent>}>};
type Sdk={Codex:new(options:{codexPathOverride:string;env:Record<string,string>;config:Record<string,unknown>;configOverrides:string[]})=>{startThread(options:Record<string,unknown>):Thread}};
export const instructions=`You are Rama Designer, a local scene-plugin author. You may read/write ONLY the provided staged plugins directory. It is a copy of Rama's src/plugins. Do not access parent directories, home files, credentials, shell networking, or unconfigured external tools. Changes are reviewed and published by Rama's Apply button. Read README.md and types.ts for the plugin API. Create independent *.plugin.ts entry points; use TypeScript, local helpers and relative imports. Keep module top levels free of DOM work. Use playback timestamps for deterministic animation. Color-only renderers use sceneFrame() defaults; only shaders with a second occupancy output set writesMask:true. Preserve unrelated plugins and settings. Do not edit installed.ts (Rama generates it), configuration, dot directories, or the stage boundary. Do not install dependencies or run project-level build scripts: those are outside your permissions. Finish with a concise summary of changed files and any validation still needed.`;

export type RamaMcp={url:string;token:string};
export function designerConfig(directory:string,mcp?:RamaMcp){
  return {
    config:{default_permissions:'rama-designer',approval_policy:'never',web_search:'disabled',project_doc_max_bytes:0,
      developer_instructions:instructions+(mcp?' You also have the explicitly authorized rama MCP tools for live application state and controls. Call get_application_state and get_scene to resolve references like "this scene". Use the originating browser only. Application actions are immediate and autosave; staged source changes still require Apply. Read a fresh revision before mutations. Do not edit project files or invent tool names.':''),history:{persistence:'none'},cli_auth_credentials_store:'file',
      features:{apps:false,plugins:false,hooks:false,codex_hooks:false,multi_agent:false,computer_use:false,browser_use:false,js_repl:false,shell_snapshot:false},
      shell_environment_policy:{inherit:'none',set:{PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8'}},
      permissions:{'rama-designer':{network:{enabled:false}}},
    },
    // Raw TOML preserves dots in absolute path keys; structured SDK overrides flatten keys.
    configOverrides:[`permissions.rama-designer.filesystem={":minimal"="read",${JSON.stringify(directory)}="write"}`,
      mcp?`mcp_servers={rama={url=${JSON.stringify(mcp.url)},bearer_token_env_var="RAMA_MCP_TOKEN",http_headers={"X-Rama-Client"="1"},enabled_tools=${JSON.stringify(applicationToolNames)},default_tools_approval_mode="auto",required=true}}`:'mcp_servers={}'],
  };
}
async function binaryPath(){
  const candidates=process.env.RAMA_CODEX_PATH?[process.env.RAMA_CODEX_PATH]:(process.env.PATH??'').split(path.delimiter).map(directory=>path.join(directory,process.platform==='win32'?'codex.exe':'codex'));
  for(const candidate of candidates)try{await access(candidate,constants.X_OK);return await realpath(candidate);}catch{/* Try the next PATH entry. */}
  throw new Error('Codex CLI was not found. Install Codex, run codex login, then restart Rama.');
}
async function loadSdk():Promise<Sdk>{
  const name='@openai/codex-sdk';
  try{return await import(name) as Sdk;}catch{throw new Error('Designer needs @openai/codex-sdk. Run npm install, then restart Rama.');}
}
export async function designerAvailable(){try{await loadSdk();await binaryPath();return '';}catch(error){return error instanceof Error?error.message:String(error);}}

export async function createDesignerRunner(directory:string,signal:AbortSignal,mcp?:RamaMcp):Promise<DesignerRunner>{
  if(!['darwin','linux'].includes(process.platform))throw new Error('Designer is disabled on this platform until its restricted filesystem sandbox can be verified.');
  const sdk=await loadSdk(),binary=await binaryPath();
  const home=await mkdtemp(path.join(os.tmpdir(),'rama-codex-'));
  const env:Record<string,string>={PATH:process.env.PATH??'/usr/bin:/bin',HOME:os.homedir(),CODEX_HOME:home,LANG:'en_US.UTF-8'};
  const policy=designerConfig(directory,mcp);
  if(mcp)env.RAMA_MCP_TOKEN=mcp.token;
  try{
    const version=await exec(binary,['--version'],{env,timeout:10000,signal});
    const match=/codex-cli (\d+)\.(\d+)\.(\d+)/.exec(version.stdout);
    if(!match||(+match[1]===0&&+match[2]<172))throw new Error('Designer requires Codex CLI 0.172.0 or newer for restricted filesystem profiles.');
    // The runtime may authenticate; sandboxed agent commands cannot read this home.
    if(process.env.OPENAI_API_KEY)env.CODEX_API_KEY=process.env.OPENAI_API_KEY;
    else{
      const source=path.join(process.env.CODEX_HOME??path.join(os.homedir(),'.codex'),'auth.json');
      try{await copyFile(source,path.join(home,'auth.json'));await import('node:fs/promises').then(fs=>fs.chmod(path.join(home,'auth.json'),0o600));}
      catch{throw new Error('Sign in to Codex first: codex -c cli_auth_credentials_store=\'"file"\' login. Then restart Rama.');}
    }
    const probeSecret=path.join(home,'permission-probe-secret'),probeOutside=path.join(home,'permission-probe-write'),probeInside=path.join(directory,'.rama-sandbox-probe');
    await writeFile(probeSecret,'disposable sandbox probe',{mode:0o600});
    const filesystem=policy.configOverrides[0];
    const args=['sandbox','--include-managed-config','-C',directory,'-P','rama-designer','-c','default_permissions="rama-designer"','-c',filesystem,'-c','permissions.rama-designer.network.enabled=false','--','/bin/sh','-c',
      'set -eu; printf allowed > "$1"; /bin/cat "$1" >/dev/null; if /bin/cat "$2" >/dev/null 2>&1; then exit 41; fi; if (printf forbidden > "$3") 2>/dev/null; then exit 42; fi; printf RAMA_SANDBOX_OK',
      'rama-probe',probeInside,probeSecret,probeOutside];
    try{
      const result=await exec(binary,args,{env,cwd:directory,timeout:15000,signal,maxBuffer:64000});
      if(!result.stdout.includes('RAMA_SANDBOX_OK'))throw new Error('Sandbox probe did not complete.');
    }catch{throw new Error('Designer could not verify plugin-only filesystem isolation. No Codex session was started. Check that the Codex sandbox is supported on this laptop.');}
    finally{await rm(probeInside,{force:true});await rm(probeSecret,{force:true});await rm(probeOutside,{force:true});}
    // SDK invokes `exec`; enforce clean config/rules even if staged code creates local configuration.
    const launcher=path.join(home,'codex-designer');
    const quoted="'"+binary.replaceAll("'","'\\''")+"'";
    await writeFile(launcher,`#!/bin/sh\ncommand="$1"\nshift\nexec ${quoted} "$command" --ignore-user-config --ignore-rules --strict-config "$@"\n`,{mode:0o700});
    const client=new sdk.Codex({codexPathOverride:launcher,env,...policy});
    const thread=client.startThread({workingDirectory:directory,skipGitRepoCheck:true,approvalPolicy:'never',webSearchMode:'disabled'});
    return {async *run(prompt,signal){const {events}=await thread.runStreamed(prompt,{signal});for await(const event of events)yield event;},async close(){await rm(home,{recursive:true,force:true});}};
  }catch(error){await rm(home,{recursive:true,force:true});throw error;}
}
