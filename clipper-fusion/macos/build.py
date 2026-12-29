"""Build the local Safari host and extension with macOS Command Line Tools."""
import json
import platform
import plistlib
import shutil
import subprocess
import tempfile
from pathlib import Path

here = Path(__file__).resolve().parent
root = here.parent
web = root / 'dist_safari'
manifest = json.loads((web / 'manifest.json').read_text())
version = manifest['version']
name = 'Obsidian Clipper Voice'
identifier = 'com.chancyyyn.obsidianclipper.voice'
manifest.update(name=name, description='将网页、视频字幕和语音转写保存到 Obsidian。')
out = root.parent / '.build'
out.mkdir(exist_ok=True)
# Desktop sync may add FinderInfo to bundles, which breaks strict signing.
stage = Path(tempfile.mkdtemp(prefix='voice-macos-', dir='/private/tmp'))
tools = Path('/Library/Developer/CommandLineTools')
swift = [tools/'usr/bin/swiftc', '-sdk', tools/'SDKs/MacOSX.sdk',
         '-module-cache-path', out/'module-cache', '-target', platform.machine()+'-apple-macosx14.0',
         '-use-ld='+str(tools/'usr/bin/ld'), '-O', '-swift-version', '5']

def bundle(path, title, ext=False):
    contents = path / 'Contents'
    binary = contents / 'MacOS' / title
    binary.parent.mkdir(parents=True)
    resources = contents / 'Resources'
    info = dict(CFBundleIdentifier=identifier+('.Extension' if ext else ''),
                CFBundleName=title, CFBundleDisplayName=name, CFBundleExecutable=title,
                CFBundleShortVersionString=version, CFBundleVersion=version,
                CFBundleDevelopmentRegion='en', CFBundleInfoDictionaryVersion='6.0',
                CFBundlePackageType='XPC!' if ext else 'APPL',
                LSMinimumSystemVersion='14.0', CFBundleSupportedPlatforms=['MacOSX'])
    if ext:
        info['NSExtension'] = dict(NSExtensionPointIdentifier='com.apple.Safari.web-extension',
                                  NSExtensionPrincipalClass='ClipperVoiceExtension.SafariWebExtensionHandler')
        shutil.copytree(web, resources, copy_function=shutil.copyfile,
                        ignore=shutil.ignore_patterns('.DS_Store'))
        (resources/'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2))
        subprocess.run(swift+['-application-extension','-parse-as-library','-module-name','ClipperVoiceExtension',
                              '-Xlinker','-e','-Xlinker','_NSExtensionMain',
                              here/'SafariWebExtensionHandler.swift','-o',binary],check=True)
    else:
        info.update(CFBundleIconFile='AppIcon', NSPrincipalClass='NSApplication')
        resources.mkdir()
        shutil.copyfile(here/'AppIcon.icns',resources/'AppIcon.icns')
        subprocess.run(swift+[here/'main.swift','-o',binary],check=True)
    (contents/'Info.plist').write_bytes(plistlib.dumps(info))
    entitlements = {'com.apple.security.app-sandbox': True}
    if ext:
        entitlements['com.apple.security.network.client'] = True
    (stage/('extension.plist' if ext else 'host.plist')).write_bytes(plistlib.dumps(entitlements))

app = stage / (name+'.app')
bundle(app, name)
bundle(app/'Contents'/'PlugIns'/'Voice.appex', name+' Extension', True)
print(stage)
