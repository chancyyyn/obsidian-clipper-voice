# link2txt

`link2txt` 是一个本地工具：给它一个公开链接，它会优先提取网页正文或视频字幕；如果提取失败，就下载音频并调用转写 API，最后输出Markdown。你可以双击 macOS 小 App 使用，也可以走命令行。

## 安装

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -e .
```

还需要本机有 `ffmpeg`。当前这台机器已经检测到 `ffmpeg`。

## 配置 API Key

把 key 放到 `.env.local`，或放到系统环境变量里：

```bash
OPENAI_API_KEY=your_openai_key
SILICONFLOW_API_KEY=your_siliconflow_key
```

只有在网页正文和字幕都提取失败、需要音频转写时，才会读取对应 provider 的 key。

## 双击小 App

项目里已经带了一个 macOS 小 App：

```text
文案提取.app
```

直接双击它，会弹窗让你填写链接、选择 Markdown 输出位置、选择 OpenAI 或硅基流动、填写 API 地址和 API Key。API Key 只在本次运行中使用，不会写入文件。

现在的 App 是单窗口界面：所有内容在一个页面填写，运行时会在窗口下方实时显示进度日志，任务在后台执行，不会卡住你打开其他桌面程序。

如果是从 GitHub 新克隆项目，先安装依赖，再同步 App 运行环境：

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -e .
scripts/sync_app_runtime.sh
scripts/build_macos_app.sh
```

## 命令行使用

输出到指定文件：

```bash
link2txt "https://example.com/article-or-video" -o output.md
```

输出到目录，文件名自动使用网页或视频标题：

```bash
link2txt "https://example.com/article-or-video" -o ./texts
```

使用硅基流动：

```bash
link2txt "https://example.com/video" -o output.md --provider siliconflow
```

硅基流动语音转文本默认使用：

```text
https://api.siliconflow.cn/v1/audio/transcriptions
```

指定语言和模型：

```bash
link2txt "https://example.com/video" -o output.md --language zh --model gpt-4o-transcribe
```

不想把 API Key 写到文件里，可以运行时隐藏输入：

```bash
link2txt "https://example.com/video" -o output.md --ask-api-key
```

也可以手动指定 API 地址：

```bash
link2txt "https://example.com/video" -o output.md --ask-api-key --base-url "https://api.openai.com/v1/audio/transcriptions"
```

`--api-key` 也支持，但它可能留在终端历史里，所以只建议临时测试时用。

## 默认模型

- OpenAI：`gpt-4o-mini-transcribe`
- 硅基流动：`FunAudioLLM/SenseVoiceSmall`

硅基流动也可以手动指定 `TeleAI/TeleSpeechASR`：

```bash
link2txt "https://example.com/video" -o output.md --provider siliconflow --model TeleAI/TeleSpeechASR
```

## 处理顺序

1. 用 `trafilatura` 提取网页正文。
2. 用 `yt-dlp` 查找视频字幕，优先人工字幕，其次自动字幕。
3. 如果文本太短或没有提取到文本，就下载音频。
4. 用 `ffmpeg` 切成小段音频。
5. 调用 OpenAI 或硅基流动的转写接口，合并后写入 Markdown。

## 测试

无需额外测试框架，直接运行：

```bash
PYTHONPATH=src python3 -m unittest discover -s tests
```
