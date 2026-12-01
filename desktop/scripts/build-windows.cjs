// Public-source build; only explicit runtime/dependency inputs, never an installed user profile.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{createRequire}=require('node:module');
const project=path.resolve(__dirname,'..'),stage=path.resolve(process.env.FRUITKNIFE_BUILD_DIR||path.join(project,'build/windows'));
const tools=path.resolve(process.env.FRUITKNIFE_TOOLS_DIR||path.join(project,'runtime/tools'));
const req=process.env.FRUITKNIFE_BUILDER_ROOT?createRequire(path.join(process.env.FRUITKNIFE_BUILDER_ROOT,'package.json')):require;
const builder=process.env.FRUITKNIFE_BUILDER_ROOT?req(process.env.FRUITKNIFE_BUILDER_ROOT):require('electron-builder');
const pkg=JSON.parse(fs.readFileSync(path.join(project,'package.json'))),appDir=path.join(stage,'app');
if(fs.existsSync(stage))throw Error('Build directory already exists; choose a fresh FRUITKNIFE_BUILD_DIR');
fs.mkdirSync(appDir,{recursive:true});
const sourceFiles=['package.json','main.cjs','preload.cjs','worker.cjs','task-errors.cjs','task-records.cjs','download-media.cjs','renderer.js','index.html','style.css','LICENSE','THIRD-PARTY-NOTICES.md'];
for(const file of sourceFiles)fs.copyFileSync(path.join(project,file),path.join(appDir,file));
fs.cpSync(path.join(project,'vendor'),path.join(appDir,'vendor'),{recursive:true});
fs.mkdirSync(path.join(appDir,'node_modules'),{recursive:true});
const deps=process.env.FRUITKNIFE_MODULES_DIR||path.join(project,'node_modules');
for(const name of ['heic-decode','libheif-js','jpeg-js'])fs.cpSync(path.join(deps,name),path.join(appDir,'node_modules',name),{recursive:true});
for(const name of ['ffmpeg.exe','ffprobe.exe'])if(!fs.existsSync(path.join(tools,name)))throw Error('Missing public tool '+name);
// Scope Windows resource-write retries to this new build's executable only.
const editor=req('app-builder-lib/out/util/resEdit.js'),edit=editor.editWindowsResources;
editor.editWindowsResources=async options=>{
 const target=path.resolve(options.file);if(!target.startsWith(stage+path.sep))throw Error('Resource path outside build');
 const temporary=target+'.resource-edit';fs.copyFileSync(target,temporary);await edit({...options,file:temporary});
 for(let i=0;;i++){try{fs.renameSync(temporary,target);break;}catch(e){if(i>=7||!['EPERM','EACCES','EBUSY','UNKNOWN'].includes(e.code))throw e;await new Promise(r=>setTimeout(r,1000));}}
};
function manifest(root){const rows=[];function walk(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,entry.name),rel=path.relative(root,file).replaceAll('\\','/');if(entry.isSymbolicLink())throw Error('Unexpected symlink '+rel);if(entry.isDirectory())walk(file);else rows.push({path:rel,bytes:fs.statSync(file).size,sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')});}}walk(root);return rows;}
const sourceManifest=manifest(appDir);if(sourceManifest.some(x=>/(^|\/)(userdata|cache|cookies?|device\.json|state\.json|\.env)(\/|$)/i.test(x.path)))throw Error('Runtime data in source package');
fs.writeFileSync(path.join(appDir,'release.json'),JSON.stringify({version:pkg.version,containsUserData:false,builtAt:new Date().toISOString(),sourceFiles:sourceManifest.length}));
const config={appId:'com.fruitknife.covers',productName:'水果刀',asar:false,npmRebuild:false,electronVersion:'42.4.0',
 ...(process.env.FRUITKNIFE_ELECTRON_DIST?{electronDist:path.resolve(process.env.FRUITKNIFE_ELECTRON_DIST)}:{}),compression:'normal',
 directories:{app:appDir,output:path.join(stage,'dist'),buildResources:path.join(project,'build-resources')},
 files:['**/*','!node_modules/**/test/**','!node_modules/**/tests/**','!node_modules/**/examples/**'],
 extraResources:[{from:tools,to:'tools',filter:['ffmpeg.exe','ffprobe.exe','NOTICE.txt']}],
 win:{target:[{target:'nsis',arch:['x64']}],executableName:'水果刀封面下载',icon:path.join(project,'build-resources/app_icon.ico'),signAndEditExecutable:true},
 nsis:{oneClick:false,perMachine:false,allowElevation:false,allowToChangeInstallationDirectory:true,createDesktopShortcut:true,createStartMenuShortcut:true,shortcutName:'水果刀',uninstallDisplayName:'水果刀',deleteAppDataOnUninstall:false,runAfterFinish:false,artifactName:'fruitknife-${version}-windows-x64-setup.${ext}'},publish:null};
(async()=>{const artifacts=await builder.build({projectDir:stage,config,targets:builder.Platform.WINDOWS.createTarget('nsis',builder.Arch.x64),publish:'never'});
const built=artifacts.filter(f=>fs.existsSync(f)).map(f=>({file:f,bytes:fs.statSync(f).size,sha256:crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')}));
fs.writeFileSync(path.join(stage,'build-report.json'),JSON.stringify({version:pkg.version,artifacts:built,sourceManifest},null,2));console.log(JSON.stringify({stage,artifacts:built}));})().catch(e=>{console.error(e);process.exitCode=1;});
