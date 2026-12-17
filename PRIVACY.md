# Privacy Policy / 隐私政策

Last updated: 2026-12-17

## 中文说明

**sshpad** 是一款纯本地运行的 Chrome 扩展，不收集、不上传、不共享任何用户数据。

### 1. 数据收集与网络传输
- 本扩展**不收集任何个人身份信息、浏览历史或使用统计**；终端输出内容仅在您主动点击「录制」或「导出终端缓冲」时于本地内存中临时收集，若弹出保存窗口则临时缓存在扩展自身域 IndexedDB（`sshpad-pending-saves`）中，并在保存完成或关闭弹窗后立即清理，**绝不上传或经过任何外部服务器**。
- 本扩展**不发起任何外部网络请求**，不包含第三方统计、广告、遥测脚本，也不加载任何远程代码；在您已授权的 Luna 页面中，「快捷连接终端」与「屏幕主机标识」仅复用当前已登录会话向该 JumpServer 同源接口（`/api/v1/perms/users/self/assets/`）只读预加载或查询您有权限访问的资产列表与元数据。

### 2. 本地数据存储
- 您添加的授权站点地址、命令库、分组配置、排序、编辑记录、屏幕主机标识偏好、本地主机备注与录制偏好均仅保存在浏览器本地的 `chrome.storage.local` 中（本地主机备注按站点隔离）。
- 命令栏分组折叠状态与快捷连接的最近资产 ID 列表仅以不透明 ID 形式保存在当前 JumpServer 页面域的 `localStorage` 中，不包含密码、凭据或命令正文。
- 如您在设置页或保存弹窗中选择了「固定保存目录」，对应的目录句柄（`FileSystemDirectoryHandle`）仅存储在扩展自身域的 IndexedDB（`sshpad-fs`）中，网页脚本无法访问。
- 扩展将 `chrome.storage.local` 的访问级别设置为 `TRUSTED_CONTEXTS`，网页端的内容脚本无法直接读取原始存储数据。
- 录制的终端输出仅写入您显式授权的本地目录或通过浏览器的本地下载保存为文件。
- 您可以随时在扩展设置页删除命令、站点或清除固定目录，或卸载扩展以彻底清除所有本地数据。

### 3. 权限使用说明
- **`storage`**：在浏览器本地保存您的站点授权记录、命令库与自定义排序。
- **`scripting`**：仅在您显式授权的 JumpServer Luna 页面注入命令栏界面与终端会话状态探针，并在您点击快捷命令按钮时向当前确认的 SSH 会话提交命令。
- **`optional_host_permissions`（`https://*/*`、`http://*/*`）**：JumpServer 通常为私有化部署，域名和端口各不相同。扩展仅在您于设置页主动添加并通过 Chrome 原生弹窗确认授权后，才会在对应站点生效；未授权站点不会注入任何脚本。

### 4. 联系方式
如有隐私或安全相关问题，请通过开源仓库联系我们：
https://github.com/penn0312/sshpad

---

## English

**sshpad** is a strictly local Chrome extension. It does not collect, transmit, sell, or share any user data.

### 1. Data Collection & Network Activity
- sshpad **does not collect** any personally identifiable information, browsing history, or analytics/telemetry data. Terminal output is captured in local memory strictly when you explicitly click Record or Export Buffer; when a save popup is needed, it is temporarily cached in the extension's own IndexedDB (`sshpad-pending-saves`) and deleted immediately once saved or when the popup closes—it is **never transmitted to any external server**.
- sshpad makes **zero external network requests**, includes no third-party trackers or ads, and loads no remote code. On user-authorized Luna pages, Quick Connect and Host Identity preloads/queries only the authorized JumpServer origin's own `/api/v1/perms/users/self/assets/` endpoint using your existing logged-in session to read permitted asset metadata.
- Collapsed group states and recent Quick Connect asset IDs are stored locally in the JumpServer page's `localStorage` as opaque IDs without secrets or command contents.

### 2. Local Storage
- Your authorized JumpServer site origins, command libraries, group selections, ordering, local edits, host display preferences, per-site local host notes, and recording preferences are stored exclusively on your device using `chrome.storage.local`.
- If you configure a fixed recording directory, its `FileSystemDirectoryHandle` is stored solely inside the extension's own IndexedDB (`sshpad-fs`) and is never exposed to web pages.
- Storage access is restricted to `TRUSTED_CONTEXTS` so untrusted page scripts cannot read raw storage entries.
- Recorded terminal logs are written only to the local directory you select or saved via a local browser download.
- You can delete any saved sites, commands, or directory handles in the extension's Options page at any time, or uninstall the extension to remove all local data.

### 3. Permissions
- **`storage`**: Persists your authorized sites, command libraries, and preferences locally in `chrome.storage.local`.
- **`scripting`**: Dynamically registers and injects the command bar UI and a MAIN-world session probe strictly on user-authorized JumpServer Luna pages, and submits commands to the verified active SSH session when you click a button.
- **`optional_host_permissions` (`https://*/*`, `http://*/*`)**: JumpServer instances are self-hosted on private domains and ports. Site access is requested per origin only when you explicitly add a site in the Options page and approve Chrome's permission prompt. No scripts run on unauthorized sites.

### 4. Contact
If you have questions about this privacy policy, please open an issue or security advisory at:
https://github.com/penn0312/sshpad
