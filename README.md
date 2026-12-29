# AI Image Generator — SillyTavern 生图扩展（精简版）

只要生图。基于 [sooya7/st-ai-image](https://github.com/sooya7/st-ai-image) 最新版裁剪：去掉了配音、视频，只保留生图、图库和设置。

## 功能

- **AI 回复完自动出图** — AI 回复里出现 `[image]画面描述[/image]` 标签时，回复结束自动生成，不用按按钮（可在生图页关掉「AI 回复完自动出图」）。思维链里的示例标签不触发；打开旧聊天不会把历史标签全画一遍。
- **图片不丢** — 生成后自动上传到酒馆服务器 `user/images` 并写回聊天记录，关窗口、换浏览器、换设备打开都还在，不会变回按钮。
- **AI 自动带标签** — 注入系统提示词，让 AI 在回复里自己写 `[image]` 标签（提示词可改、注入位置和深度可调）。
- **手动生图** — 在面板「生图」页输入描述生成，或一键从当前楼层生成。
- **图库** — 当前聊天的图片自动归档，可查看、下载、删除、清空；旧版浏览器图库在「旧版未归属」里找回。
- **多接口** — 自动识别（填地址和 Key 就行，各中转站走 OpenAI 兼容）、OpenAI Images、Chat 生图、Gemini 原生、NovelAI、MiniMax、阿里云百炼、Stability、Pollinations、AI Horde、fal、Replicate、ComfyUI、SD WebUI。每个接口各记各的地址、Key、模型；API 预设、模型列表、画师串、ComfyUI 工作流库都在。

## 预填配置

默认已预填：

- API 地址：`https://apist.cc.cd/v1`
- 模型：`mimi`
- API Key：**留空，自己填**

如果你之前装过旧版/完整版，原有配置（地址、Key、模型、预设、图库）会直接沿用，不会被预填覆盖——存储键和字段名都没改。

## 安装

手动安装（装这个精简版就用这个）：

1. 解压 zip，把里面的 `st-ai-image` 文件夹放进酒馆的 `data/<用户>/extensions/`（仅当前用户）或 `public/scripts/extensions/third-party/`（全局）。
2. **不要和旧版/完整版同时保留两份**：先删掉或停用原来的那份，再放这一份，否则两个扩展会打架。如果原来就是同名文件夹，直接覆盖/替换即可。
3. 刷新酒馆。魔杖菜单 → **AI 生图** 打开面板，填 API Key 即可（旧配置在的话 Key 也在）。

## 使用

1. 生图页确认地址、模型，填 API Key。
2. 正常聊天即可：AI 回复带 `[image]` 标签时自动出图并存好。
3. 历史消息里还没生成的按钮，点一次生成，之后就存住了。

## 开发

```bash
npm test
```

## License

MIT（上游仓库 README 声明）
