# AISCAD 隐私说明 / Privacy Notice

**核心原则：本软件无遥测、无账号、无自动上传；您的模型与项目文件仅保存在本机。**

| 功能 | 是否联网 | 发送内容 | 目的地 |
|---|---|---|---|
| 建模 / 渲染 / 仿真 / 转换 | 否 | — | 纯进程内 WebView2 虚拟主机通信（零本地 HTTP 端口、拒绝外部源） |
| 本地 AI（llama-server） | 否 | — | 本机进程；首次“下载模型”才联网 |
| 下载本地 AI 组件/权重（用户点击触发） | 是 | 标准 HTTPS 下载请求（IP、UA） | github.com / huggingface.co / hf-mirror.com / modelscope.cn / ghfast.top / gh-proxy.com |
| 远程 AI（可选，用户自行配置） | 是 | 您的提示词及所附上下文 | 您填写的 OpenAI 兼容接口，由该服务商处理 |
| 联网零件搜索（可选） | 是 | 搜索关键词 | Bing、百度百科、360 百科、维基百科、博查 API（若已配置） |

- API Key 以**明文 JSON**保存于程序目录 `data/`（`ai-nanbeige.json`、`part-search-config.json`）；请勿在公共/共享电脑上保存，分享程序文件夹前务必删除 `data/`。
- 便携运行：设置、自动备份、日志均写入程序目录 `data/`，删除文件夹即彻底卸载（若启用“文件关联/快捷方式”，请先在软件内取消）。
- 如需完全离线：关闭 `data/features.json` 中的 `remoteAi` 与 `partWebSearch`。
- 联系：https://mooc2.ai