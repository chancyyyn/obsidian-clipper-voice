# Obsidian Clipper Voice · 安装与开发

[返回使用指南](../README.md) · [下载预编译版](https://github.com/chancyyyn/obsidian-clipper-voice/releases/tag/v1.6.5)

## 常驻版安装

已经下载 `Obsidian-Clipper-Voice-1.6.5-macOS-arm64-unsigned.zip` 时，无需安装 Node.js 或编译源码。解压后按以下步骤操作。

在「终端」输入 `cd `（末尾留一个空格），将包含 `host.plist` 和 `extension.plist` 的文件夹拖入终端，再按回车。运行下面的命令。

```sh
security find-identity -v -p codesigning
```

在结果中找到自己的 Apple Development 身份，复制该行开头的 40 位证书指纹。若没有有效身份，请先在 Xcode 的账号设置中配置开发证书，或改用下方的临时版。

### 签名并验证

将第一行引号里的提示文字替换成上一步的指纹。以下命令只操作当前解压目录里的副本。先签内嵌 Safari 扩展，再签主应用。请保留两个 plist 文件，它们声明运行所需的权限。

```sh
SIGNING_IDENTITY='替换为你的证书指纹'
app='Obsidian Clipper Voice.app'
codesign --sign "$SIGNING_IDENTITY" --timestamp=none --entitlements extension.plist "$app/Contents/PlugIns/Voice.appex" &&
codesign --sign "$SIGNING_IDENTITY" --timestamp=none --entitlements host.plist "$app" &&
codesign --verify --deep --strict --verbose=2 "$app"
```

确认验证成功再安装。如果签名失败，核对证书、私钥和当前目录。需要重试时可重新解压，使用干净的副本。

### 在 Safari 中启用

1. 将签名后的 `Obsidian Clipper Voice.app` 放入「应用程序」并打开。
2. 点「打开 Safari 扩展设置」，勾选 **Obsidian Clipper Voice**，按需允许访问目标网站。刷新已打开的网页。
3. 打开视频，在 Safari 工具栏点扩展。只用网页剪藏或原生字幕时无需填写转写密钥。

启用后可关闭应用窗口，请保留「应用程序」中的 App。若 macOS 阻止运行，请核对签名，或从源码在自己的 Mac 上构建。无需关闭系统安全保护。

## 从源码构建

在仓库根目录启动终端。构建 Safari 扩展资源需要 Node.js 和 npm。要生成常驻版 App，还需要 Python 3、macOS Command Line Tools 和自己的 Apple 开发签名身份。

```sh
cd clipper-fusion
npm ci
npm run build:safari
```

扩展资源输出到 `dist_safari/`，临时版 ZIP 输出到 `builds/`。想用临时版时，到这里就可以跳到下一节。要继续构建常驻版，在同一目录运行以下命令。

```sh
python3 macos/build.py
```

脚本会按本机架构编译，最后一行打印临时构建目录。把终端切换到该目录，按上面的「签名并验证」操作。每次构建都会生成新的文件夹。不要把发布用的 ZIP、私钥或证书存入源码目录。

## 临时版安装

1. 在 Safari → 设置 → 高级中启用网页开发者功能。
2. 进入设置的「开发者」页，选择「添加临时扩展」，选择构建出的 `dist_safari/` 文件夹或 `builds/obsidian-clipper-voice-1.6.5-safari.zip`。
3. 在「扩展」页启用 **Obsidian Clipper · 转写试用版**，按需允许访问网站，刷新目标网页。

请区分临时版资源包和 Releases 中的 macOS 应用包。临时版在重启 Safari 后可能需要重新添加。它与常驻版的设置相互独立。

## 维护

在 `clipper-fusion/` 下可以运行类型检查。

```sh
./node_modules/.bin/tsc --noEmit --module ES2020
```

| 路径 | 用途 |
| --- | --- |
| [src/voice/](src/voice/) | 视频识别、音频处理、转写进度与弹窗交互 |
| [src/core/popup.ts](src/core/popup.ts) | 把字幕与转写结果填入剪藏模板 |
| [macos/](macos/) | macOS 应用、内嵌扩展和本地打包脚本 |
| [LICENSE](LICENSE) | 上游项目的 MIT 许可 |
