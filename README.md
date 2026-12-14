# Consensus for Antigravity 2.1.1

独立维护的 Google Antigravity 插件。通过 [Consensus 官方 MCP](https://docs.consensus.app/consensus-mcp) 连接 Claude Code 使用的同一服务。插件按服务器实际返回的清单提供论文搜索、全文、引文图谱、研究线程、文献库和用量查询。可用工具和额度取决于账号。不会同步 Claude 的本地对话。

## Windows 安装

准备 Node.js 22 或更高版本和 Antigravity CLI。自动更新还需要 GitHub CLI（gh）登录有权读取此私有仓库的账号。GitHub 授权与 Consensus 登录彼此独立。若已从 GitHub 下载 ZIP，请完整解压，直接运行安装脚本。也可在 PowerShell 使用下列命令获取源码。

```powershell
gh auth login --hostname github.com --web
gh repo clone yudong820/consensus-antigravity
Set-Location consensus-antigravity
node .\maintain.cjs setup native
```

两种模式只选一种。无需 npm install。安装器会先校验安装包，若已有启用的同名全局插件，将先备份它，再尝试替换。安装后重启 Antigravity。

| 安装入口 | 登录方式 |
| --- | --- |
| Install-Native.cmd | 在 Customizations → Installed → MCP Servers 中找到 Consensus 的 research 服务，选择 Authenticate，按提示在浏览器授权。CLI 可从 /mcp 进入。 |
| Install-and-Login.cmd | 使用内置 OAuth 转接程序，在默认浏览器完成授权后自动检查工具并安装。等效命令为 `node maintain.cjs setup bridge`。 |

若原生模式无法完成回调，可切换到转接模式。后者需要浏览器可以访问本机 127.0.0.1 动态端口。安装目录内的 Login.cmd、Status.cmd、Logout.cmd 只管理转接程序。退出会删除本机缓存，远端授权可在 Consensus 管理。原生模式请使用 Antigravity 的 Sign out。

登录后可先询问「用 Consensus 的 get_usage 查看我的套餐和剩余额度」。仅能搜索不能证明已经登录。勿在聊天中分享验证码、令牌或密码。

## 自动更新和兼容性自检

安装器为当前用户启用 SessionStart 钩子。每次新会话在后台检查 Antigravity 版本、插件注册、启用状态、文件完整性、MCP 地址及脚本语法，并执行 agy plugin validate --strict。自检不会调用付费研究，也不能代替真实登录验证。要触发自动检查，请保持插件和钩子启用。仅直接导入源码目录不会初始化维护状态，请使用安装脚本。

每 24 小时最多自动查询一次此私有仓库的 GitHub Releases。只安装比当前版本新的正式版，保留原有登录模式。没有发布正式版时继续使用当前版本。普通 main 提交不会触发客户端升级。新版本在下次重启后生效。更新过程不需要将 GitHub 密钥写入插件。

程序固定仓库名和仓库 ID，按 GitHub 资产摘要核对 SHA-256，限制允许写入的文件路径，先在临时目录校验。检测到本地修改、凭据不足或网络异常时停止更新。安装失败时尝试从备份恢复。摘要用于检验传输完整性，仓库发布权限决定了更新代码的可信度。请限制可发布人员。

| 手动操作 | 在源码目录中执行 |
| --- | --- |
| 立即自检 | `node maintain.cjs doctor` |
| 检查并应用更新 | `node maintain.cjs update` |
| 暂停或恢复 | `node maintain.cjs pause` 或 `node maintain.cjs resume` |
| 恢复上一版并暂停升级 | `node maintain.cjs rollback` |

状态和备份保存在 `~/.consensus-antigravity/maintenance/`，查看 status.json 可定位错误。若客户端升级后完全无法加载插件，请直接在源码目录运行 Doctor.cmd。若尚未登录 gh，先用 gh auth status 检查。备份不会自动清理。回退到无维护功能的旧版本后，需重新安装 2.1 才能恢复维护功能。

## 发布新版本

1. 同步递增 plugin.json 和 package.json 的稳定版本号（例如 2.1.1）。运行 `npm test`，确认原生与转接模式均能登录及调用工具。
2. 审查并推送代码至 main。使用有发布权限的 GitHub CLI，在干净的仓库根目录执行 `node maintain.cjs publish`。首次发布可直接使用当前未发布版本号。
3. 命令会核对 main 提交，运行测试和两种模式的严格校验，创建草稿，核对两个 JSON 安装包的 SHA-256 后发布 GitHub Release。失败时检查草稿及 tag，避免复用已发布的版本。不要把下载的源代码 ZIP 直接当作更新资产。

测试使用模拟服务。转接版以 Node.js 内置模块实现 OAuth 动态注册、PKCE S256、令牌刷新、HTTP JSON 和请求内 SSE 响应转发。未提供独立的后台 SSE 订阅。Windows 使用 DPAPI 保护转接令牌，其他系统使用 0600 用户文件。转接授权文件为 `~/.consensus-antigravity/oauth-session.v1`。旧版 REST API 和公共索引服务未包含在这份在线版源码中。

[Antigravity 插件文档](https://antigravity.google/docs/build-plugins/) · [Consensus MCP](https://docs.consensus.app/consensus-mcp) · MIT
