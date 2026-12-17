# Chrome Web Store 上架指南

将 `sshpad` 上架到 [Chrome Web Store](https://chrome.google.com/webstore/devconsole) 仅需一次性支付 \$5 开发者注册费，复用与 Edge Add-ons 相同的 Manifest V3 安装包和 1280×800 截图。

## 1. 准备工作与打包

1. 登录 [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) 完成开发者账号注册（一次性 \$5）。
2. 本地生成商店安装包与最新截图：
   ```bash
   npm run package
   npm run docs:store
   ```
   安装包位于 `dist/sshpad-<version>.zip`（仅包含 `extension/` 目录，无源码外文件）。

## 2. 上传安装包与视觉素材

| 字段 | 仓库路径 | 规格说明 |
| --- | --- | --- |
| Package | `dist/sshpad-<version>.zip` | Manifest V3 压缩包 |
| Store icon | `extension/icons/icon128.png` | `128×128` PNG |
| Screenshot 1 | `docs/store/screenshot-1-terminal.png` | `1280×800` RGB PNG（无 Alpha） |
| Screenshot 2 | `docs/store/screenshot-3-quick-connect.png` | `1280×800` RGB PNG（无 Alpha） |
| Screenshot 3 | `docs/store/screenshot-4-host-display.png` | `1280×800` RGB PNG（无 Alpha） |
| Screenshot 4 | `docs/store/screenshot-2-options.png` | `1280×800` RGB PNG（无 Alpha） |

> 建议把终端全景（含红字水印与命令栏）放第 1 张，Alt+K 快捷连接放第 2 张，主机标识实时预览放第 3 张，命令库管理放第 4 张。

## 3. Store Listing（商店详情）

- **Category**：`Developer Tools`
- **Language**：建议主语言选 `Chinese (Simplified)` 或 `English`，同时在后台为 `zh_CN` 和 `en` 分别填写标题与说明。
- **Homepage URL**：`https://github.com/penn0312/sshpad`
- **Support URL**：`https://github.com/penn0312/sshpad/issues`

### 简体中文（zh-CN）
> **提示**：Chrome Web Store 会自动读取 `manifest.json` 中的 `name` 与 `description` 作为默认标题和摘要；如果想让商店搜索直接命中 `JumpServer`，可在打包前将 `manifest.json` 调整为 `"name": "sshpad - JumpServer Luna 终端增强"` 并增加 `"short_name": "sshpad"`。
- **详细描述**：直接复用 [publish-edge.md](publish-edge.md) 中的中文详细描述。

### English（en）
- **Description**：直接复用 [publish-edge.md](publish-edge.md) 中的英文详细描述。

## 4. Privacy Practices（隐私合规表单，可直接复制）

Chrome 商店对 `scripting` 和 `optional_host_permissions` 审核较严格，请按以下内容逐项填写：

### Single purpose description（单一用途说明）
```text
Enhance self-hosted JumpServer Luna web SSH terminals with a screen host identity banner/watermark, a grouped quick-command bar, an Alt+K quick-connect palette, and local terminal output recording/export, strictly on user-authorized JumpServer origins.
```

### Permission justifications（权限说明）

- **`scripting`**：
  ```text
  Dynamically registers and injects the command bar UI, host identity overlay, and MAIN-world Luna/KoKo session probe strictly on user-authorized self-hosted JumpServer "/luna" pages. No scripts are injected on unauthorized sites.
  ```
- **`storage`**：
  ```text
  Stores user-defined command libraries, authorized JumpServer origins, host display preferences, per-host local notes, and recording preferences locally via chrome.storage.local (TRUSTED_CONTEXTS). No data is transmitted to external servers.
  ```
- **Host permissions (`optional_host_permissions`: `https://*/*`, `http://*/*`)**：
  ```text
  JumpServer is self-hosted on private enterprise domains or LAN IPs/ports that cannot be enumerated ahead of time. Host access is requested strictly per-origin at runtime only after the user enters their JumpServer URL in the Options page and explicitly grants Chrome's permission prompt.
  ```
- **Remote code**：选择 **No, I am not using Remote code**（扩展全部代码均打包在扩展包内，无任何远程加载脚本）。

### Data usage（数据使用声明）
- **Does not collect or transmit user data**：勾选声明扩展不收集任何用户数据、不出售、不用于个性化广告。
- **Privacy policy URL**：`https://github.com/penn0312/sshpad/blob/main/PRIVACY.md`

## 5. Testing Instructions（审核测试说明，填在 Distribution / Review Notes）

```text
This extension works on self-hosted JumpServer Luna web terminals (v4.10.21) and requires zero external network requests.

To verify all features without access to a private JumpServer instance, this open-source repository includes standalone local HTML fixtures (tests/luna-fixture.html and tests/koko-fixture.html):
1. Clone https://github.com/penn0312/sshpad
2. Serve the tests/ directory locally (e.g. `python3 -m http.server 8000` inside `tests/`).
3. Open sshpad Options, authorize `http://127.0.0.1:8000`, and click "用示例命令库试用" (Load example library).
4. Visit `http://127.0.0.1:8000/luna-fixture.html` to test the host banner/watermark, grouped command bar, Alt+K Quick Connect palette, and terminal output recording/export.
```
