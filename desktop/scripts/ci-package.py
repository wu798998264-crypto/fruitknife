import hashlib, json, os, shutil, subprocess, sys, tarfile, tempfile, zipfile
from pathlib import Path
project=Path(__file__).resolve().parents[1]
version=json.loads((project/'package.json').read_text(encoding='utf-8'))['version']
build=project/'build/windows'
tools=project/'runtime/tools'
baseline=Path(os.environ['RUNNER_TEMP'])/'fruitknife-3.1.6-win.zip'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
assert sha(baseline)=='41d75fbe3568973bf6b0e7ad6d20ce2192573be7750a138d7bf4b3d5c9e40d88'
if sys.argv[1]=='prepare':
    tools.mkdir(parents=True,exist_ok=True)
    with zipfile.ZipFile(baseline) as z:
        entry=next(i for i in z.infolist() if i.filename.endswith('/ffmpeg.exe'))
        (tools/'ffmpeg.exe').write_bytes(z.read(entry))
    tgz=next(Path(os.environ['RUNNER_TEMP']).glob('ffprobe-installer-win32-x64-5.1.0.tgz'))
    with tarfile.open(tgz) as t:(tools/'ffprobe.exe').write_bytes(t.extractfile('package/ffprobe.exe').read())
    assert sha(tools/'ffmpeg.exe')=='e9fd5e711debab9d680955fc1e38a2c1160fd280b144476cc3f62bc43ef49db1'
    assert sha(tools/'ffprobe.exe')=='f28c4751e7367205267025aaf0fcfc921e34d9b7edaa46bd9c8abaf367fc9051'
    print('PASS exact media tool hashes')
    sys.exit()
portable=build/'portable/水果刀';public=build/'publish'
portable.mkdir(parents=True,exist_ok=False);public.mkdir(exist_ok=True)
shutil.copytree(build/'dist/win-unpacked',portable/'封面下载版')
with zipfile.ZipFile(baseline) as z:
    old=next(i for i in z.infolist() if i.filename.endswith('.exe') and i.file_size==532992)
    prefix=old.filename.rsplit('/',1)[0]+'/'
    for entry in z.infolist():
        if entry.is_dir() or not entry.filename.startswith(prefix):continue
        name=entry.filename[len(prefix):]
        if entry==old:name='水果刀.exe'
        elif not(('/' not in name and name.endswith('.dll')) or name.startswith(('data/','licenses/'))):continue
        dest=portable/name
        assert dest.resolve().is_relative_to(portable.resolve())
        dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(z.read(entry))
subprocess.run([r'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe','/nologo','/target:winexe','/reference:System.Windows.Forms.dll',f'/win32icon:{project / "build-resources/app_icon.ico"}',f'/out:{portable / "启动水果刀.exe"}',str(project/'scripts/launcher.cs')],check=True)
(portable/'开始使用.txt').write_text(f'水果刀{version}\n完整解压后运行 启动水果刀.exe。原播放器保留在 水果刀.exe。\n升级前备份，勿覆盖或删除userdata。封面下载支持五档；缺档报错。\n批量下载按文件夹收录；清除下载记录不会删除本机文件。\n',encoding='utf-8-sig')
files=[]
for p in sorted(portable.rglob('*')):
    if not p.is_file():continue
    rel=p.relative_to(portable)
    assert not any(n.lower() in ('userdata','cache','cookies','profiles') for n in rel.parts)
    assert p.suffix.lower() not in ('.mp4','.log','.part','.ready')
    files.append({'path':rel.as_posix(),'bytes':p.stat().st_size,'sha256':sha(p)})
with zipfile.ZipFile(public/f'fruitknife-{version}-win.zip','w',zipfile.ZIP_DEFLATED,compresslevel=5) as z:
    for p in portable.rglob('*'):
        if p.is_file():z.write(p,p.relative_to(portable.parent).as_posix())
with zipfile.ZipFile(public/f'fruitknife-{version}-runtime-win.zip','w',zipfile.ZIP_DEFLATED,compresslevel=5) as z:
    for name in ['ffmpeg.exe','ffprobe.exe','NOTICE.txt']:z.write(tools/name,'tools/'+name)
    z.write(project/'LICENSE','LICENSE')
shutil.copyfile(build/f'dist/fruitknife-{version}-windows-x64-setup.exe',public/f'fruitknife-{version}-windows-x64-setup.exe')
assets=[{'name':p.name,'size':p.stat().st_size,'sha256':sha(p)} for p in public.iterdir() if p.suffix in ('.exe','.zip')]
(public/'SHA256SUMS.txt').write_text(''.join(a['sha256']+'  '+a['name']+'\n' for a in assets),encoding='ascii')
(public/'package-audit.json').write_text(json.dumps({'passed':True,'assets':assets,'files':files,'userDataIncluded':False},ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'passed':True,'assets':assets}))
