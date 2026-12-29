# Obsidian Clipper Voice 1.6.5

基于本地 Obsidian Clipper 1.6.3 和「文案提取」的音频处理代码。剪藏、转写和编辑都在 Safari 工具栏弹窗里完成。只有点「添加到 Obsidian」时才按原剪藏流程打开 Obsidian。

## macOS 常驻版（推荐）

按下方「本地构建」说明完成签名后，将 `Obsidian Clipper Voice.app` 放入「应用程序」。首次使用时打开应用，点「打开 Safari 扩展设置」，勾选 Obsidian Clipper Voice。按需允许访问要剪藏的网站，刷新已打开的页面。启用后可以退出应用，保留「应用程序」中的 App 即可。无需每次重新加载临时扩展。

常驻版有独立的扩展标识，请重新配置笔记库和密钥。使用旧版的自定义模板时，可以从旧版导出再导入。使用常驻版时可停用同功能的临时版，避免重复按钮和快捷键冲突。

仓库仅提供源码。请使用自己的开发证书签名，妥善保管本机安装包和签名材料。

## 临时版安装（开发调试）

1. 打开 Safari → 设置 → 高级，启用「显示网页开发者功能」。
2. 在设置的「开发者」页点「添加临时扩展」，选择构建后生成的 `builds/obsidian-clipper-voice-1.6.5-safari.zip`。如果选择框只接受文件夹，选择本目录的 `dist_safari`。
3. 在「扩展」中启用「Obsidian Clipper · 转写试用版」，按需允许访问当前网站和音视频所在网站，刷新已经打开的视频页。
4. 第一次保存前核对笔记库、模板和文件夹。试用版独立加载，不自动迁移旧扩展里的设置和自定义模板。可用原 Clipper 的导出和导入功能迁移模板。

这是未签名的临时扩展，重新启动 Safari 后可能需要重新添加。它沿用原 Clipper 的网页访问权限，能在你允许的网站上读取页面。无需启动独立的转写软件。

## 用法

- **B 站**　打开目标分 P，点工具栏里的试用版。有字幕时直接填入 Bilibili Video 模板，保留原语言选择和时间戳。没有读到字幕时可点「读取音频」。
- **小红书和抖音**　打开具体视频后再点插件。若没有读到音源，播放几秒后点「重新读取」。若有多个来源，请先试听，核对是否为当前作品。图文和普通文章沿用网页剪藏。
- **本地音视频**　在已识别的视频页点转写栏的「设置」→「本地文件」。支持当前浏览器可解码、大小不超过 256 MB 的音视频。YouTube 可用原生字幕，无字幕时仅支持选本地文件转写。

「读取音频」会先在本机处理音轨。填入硅基流动 API Key 后，点「开始转写」才会将音频按每段最多 10 分钟发送给硅基流动的 SenseVoiceSmall，可能产生费用。停止后已提交的请求仍可能计费。仅处理你有权发送的内容。

看到「已交给后台」后可以关闭弹窗，回到同一视频打开插件查看结果。Safari 可能暂停长任务，若提示中断，在同一次浏览器会话中重新读取相同音频并继续。进度和转写结果仅留在扩展会话中，退出浏览器前记得保存结果。

## 在本机记住密钥

从 1.6.4 升级后，请在视频页打开转写栏的「设置」，填入一次硅基流动 API Key 并点「保存」。直接点「开始转写」也会保存新填的密钥。以后显示「已保存到本机」时可直接使用，输入框不会显示旧密钥。要替换密钥，输入新值后点「更新」。点「清除」可移除本机保存的值。

密钥存放在当前扩展的本地存储，未使用 macOS 钥匙串，不写入笔记或模板。普通重启后，只要 Safari 保留该扩展的本地数据就能继续使用。卸载、清除扩展数据或重新加载为不同的临时扩展后，可能需要重新填写。请仅在自己信任的设备上保存。

## 自定义模板

在正文中使用 `{{transcript}}` 放置字幕或转写文字，`{{transcript_source}}` 标明来源。另有 `{{platform}}` 和 `{{video_duration}}`。没有字幕占位符时，默认在笔记末尾补上文字。已有 B 站模板里的 `{{bilibili_transcript_timestamped}}` 也能接收 AI 纯文本，不生成虚构时间戳。

## 本地构建

在本目录运行 `npm ci`、`npm run build:safari`，扩展目录和压缩包分别输出到 `dist_safari/` 和 `builds/`。类型检查可用 `./node_modules/.bin/tsc --noEmit --module ES2020`。原项目授权见 [LICENSE](LICENSE)。

在 macOS 上构建常驻版时，先构建 Safari 资源，再运行 `python3 macos/build.py`。该脚本使用 Command Line Tools，在独立临时目录生成应用和权限文件，最后输出构建路径。进入该路径，将 `SIGNING_IDENTITY` 设为本机有效的开发证书标识，先签内嵌扩展，再签主程序。

```sh
app="Obsidian Clipper Voice.app"
codesign --force --sign "${SIGNING_IDENTITY:?}" --timestamp=none --entitlements extension.plist "$app/Contents/PlugIns/Voice.appex"
codesign --force --sign "$SIGNING_IDENTITY" --timestamp=none --entitlements host.plist "$app"
codesign --verify --deep --strict --verbose=2 "$app"
```
