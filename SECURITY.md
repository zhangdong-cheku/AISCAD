# 安全策略 / Security Policy

## 支持版本
仅最新发布版本接受安全修复。

## 报告漏洞
请通过 https://mooc2.ai 联系我们，请勿公开披露细节，我们将尽快确认并修复。请附：版本号（`AISCAD.exe --version`）、复现步骤、影响范围。

## 已有防护
纯进程内 WebView2 虚拟主机与消息桥接（无本地 HTTP 监听端口，锁定 `https://aiscad.local` 源）、路径读取沙箱、请求体 256 MB 上限、Job Object 进程与内存约束、发布版默认关闭 DevTools。

## 校验下载
发布包旁附带 `SHA256SUMS.txt`：
`Get-FileHash .\AISCAD_*.zip -Algorithm SHA256`，与清单比对。

## 关于 SmartScreen
当前版本尚未进行代码签名，Windows 可能提示“未知发布者”。请仅从官方渠道下载并校验 SHA-256。