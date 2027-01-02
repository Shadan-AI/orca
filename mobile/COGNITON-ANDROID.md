# 智元世界移动端独立发行

## Android 0.0.80（45） · 2027 年 1 月 2 日

[官网下载 APK](https://cogniton.shadanai.com/help/downloads/Cogniton-World-0.0.80.apk) · [GitHub 下载 APK](https://github.com/Shadan-AI/orca/releases/download/cogniton-android-v0.0.80-build.45/Cogniton-World-0.0.80.apk) · [校验文件](https://cogniton.shadanai.com/help/downloads/Cogniton-World-0.0.80.apk.sha256)

Android 0.0.80（45）修复了使用手机号登录并通过智元世界中继连接后，打开 Chat 或 Terminal 会话时闪退、返回列表或没有反应的问题。标签页还在加载时，App 会保留本次选择。

下载 APK 覆盖安装 0.0.79。打开「手机号登录智元世界」，在「我的工作节点」选择在线电脑，进入项目后点选会话。原有扫码配对入口保留。

[安装与更新说明](https://cogniton.shadanai.com/help/releases/android-0.0.80/) · [签名构建](https://github.com/Shadan-AI/orca/actions/runs/53243767946) · [Android 15 安装与详情页检查](https://github.com/Shadan-AI/orca/actions/runs/53246770797)

APK SHA-256 `b2044ab17eac55c1327d4bcf560e29e71f179469603d0ca2253cf10160f8ec70`

APK 大小为 143,634,758 字节。模拟器使用离线演示节点打开详情页。会话切换与延迟加载通过本地模拟数据验证，本轮没有使用真实用户账号验证线上会话收发。

## Android 0.0.79（43） · 2027 年 1 月 1 日

[官网下载 APK](https://cogniton.shadanai.com/help/downloads/Cogniton-World-0.0.79.apk) · [GitHub 下载 APK](https://github.com/Shadan-AI/orca/releases/download/cogniton-android-v0.0.79/Cogniton-World-0.0.79.apk) · [校验文件](https://cogniton.shadanai.com/help/downloads/Cogniton-World-0.0.79.apk.sha256) · [查看发布日志](https://cogniton.shadanai.com/help/releases/android-0.0.79/)

本版修复了 0.0.78 手机号登录后打开桌面网页版工作台的问题。手机号登录、工作节点列表、项目列表、会话和文件浏览使用 React Native 移动端组件。

1. 首次使用，在电脑上用微信登录 [智元世界](https://cogniton.shadanai.com/world)，从「头像 → 账户」绑定手机号。已绑定的用户可以直接更新 APK。
2. 在手机首页或设置点「手机号登录智元世界」。用已绑定的手机号验证后，在「我的工作节点」选择在线电脑。保持电脑端 Cogniton Client 在线。中继支持手机与电脑使用不同网络。
3. 连接后选择项目和工作区。账号中继凭据只在内存中保留，重启应用或会话失效后请重新选择节点。退出智元世界会结束账号的中继连接。原有的桌面扫码和粘贴配对码入口保留，直接配对要求手机能访问对应地址。

APK 大小为 143,634,758 字节，SHA-256 为 `b2b467a792bfe7e6c0a2e16c9df1e2c44416f268a34dca02965f769447bdd16e`。

[签名与构建](https://github.com/Shadan-AI/orca/actions/runs/53146361225) · [Android 15 安装检查](https://github.com/Shadan-AI/orca/actions/runs/53149527873)。在全新模拟器上验证了安装、前后台切换、原生登录界面和返回。隔离联测使用模拟账号和实际中继代码、Orca 运行时，验证匿名拒绝、节点选择、握手、项目读取和撤销。未在真实手机上验证短信收取与生产中继下的会话收发。

## Android 0.0.78（42） · 2027 年 1 月 1 日

[官网下载 APK](https://cogniton.shadanai.com/help/downloads/Cogniton-World-0.0.78.apk) · [GitHub 下载 APK](https://github.com/Shadan-AI/orca/releases/download/cogniton-android-v0.0.78/Cogniton-World-0.0.78.apk) · [校验文件](https://cogniton.shadanai.com/help/downloads/Cogniton-World-0.0.78.apk.sha256) · [查看发布日志](https://cogniton.shadanai.com/help/releases/android-0.0.78/)

1. 首次使用，在电脑打开 [智元世界](https://cogniton.shadanai.com/world)，微信扫码注册或登录，输入手机号和短信验证码，点击「绑定并继续」。已绑定的账号会直接进入原页面。若曾跳过绑定，点头像，进入「账户 → 绑定手机号」，用同一个微信扫码确认即可。
2. 在手机首页或「设置」点「手机号登录智元世界」，输入刚绑定的手机号，获取短信验证码后登录。若刚完成绑定，可能需要等一分钟再获取下一条验证码。
3. 应用内会打开智元世界工作台。在工作台选择这个账号有权使用的在线工作节点。电脑需保持 Cogniton Client 在线。关闭工作台可回到原生配对页，关闭不会退出账号。
4. 如果提示号码被占用，请核对微信账号和号码。App 不会自动注册、合并账号或把其他账号的节点迁过来。

旧版本 0.0.77 仅支持电脑配对。新版继续保留原来的配对入口。使用智元世界中继时，手机和工作节点可以在不同网络。

APK 大小为 133,304,646 字节，SHA-256 为 `7c9b099e27dc32e15c7d3af7713ed472264e4ed5b0ec605214d9936d189348a7`。支持 arm64-v8a、armeabi-v7a、x86 和 x86_64。

[签名与构建](https://github.com/Shadan-AI/orca/actions/runs/53107440250) · [Android 15 安装与启动检查](https://github.com/Shadan-AI/orca/actions/runs/53108092600)。模拟器检查覆盖安装、首次打开、返回前台、打开短信登录表单和关闭后返回首页。真实短信收取、换号和节点访问需要用已授权的测试账号验证。

## 用 iPhone 测试

- **浏览器**。先在电脑上完成绑定。用 iPhone 的 Safari 无痕窗口打开[短信登录页](https://cogniton.shadanai.com/auth/login?phone=1&return=%2Fworld%23mode%3Dprofessional%26camera%3Dspace)，用同一个手机号验证，进入工作台后核对在线节点。这个步骤仅验证网页流程。
- **原生 App**。本仓库尚未分发 iOS 测试包。请使用 iOS 16.4 或更新版本的 iPhone，以及兼容当前 Expo 和 React Native 的 Xcode。用数据线连接设备，信任电脑并打开「设置 → 隐私与安全性 → 开发者模式」。在 Mac 上登录 Xcode 的 Apple 账号，在 mobile 目录运行 `pnpm install --frozen-lockfile` 和 `pnpm exec expo run:ios --device`，选择真机和签名团队。需要手动处理签名时，打开 ios 目录里的 .xcworkspace，在 Signing & Capabilities 中选择有权使用该标识的团队。真机安装后点「手机号登录智元世界」。
- **多人测试**。由有权限的开发团队将签名构建上传至 App Store Connect，通过 TestFlight 邀请测试者。Android APK 仅供 Android 安装。参阅 [Expo 本地构建](https://docs.expo.dev/guides/local-app-development/) 和 [TestFlight](https://developer.apple.com/testflight/)。

## Android 0.0.77（41） · 2027 年 1 月 1 日

[官网下载 APK](https://cogniton.shadanai.com/help/downloads/Cogniton-World-0.0.77.apk) · [GitHub 下载 APK](https://github.com/Shadan-AI/orca/releases/download/cogniton-android-v0.0.77/Cogniton-World-0.0.77.apk) · [校验文件](https://cogniton.shadanai.com/help/downloads/Cogniton-World-0.0.77.apk.sha256) · [查看发布日志](https://cogniton.shadanai.com/help/releases/android-0.0.77/)

打开绿色嫩芽图标的「智元世界」。在同一局域网的电脑上进入 Orca「设置 → 移动端」，用手机扫描二维码或粘贴配对码。核对设备和权限后连接。请勿将配对码交给其他人。

APK 大小为 133,251,398 字节，SHA-256 为 `1d0b383a3b665ce946ac8029e6abd3345dc3e0f4721f7f32e6d6a25e10c3e9ae`。支持 arm64-v8a、armeabi-v7a、x86 和 x86_64。

[Android 15 模拟器验收](https://github.com/Shadan-AI/orca/actions/runs/53096607916)通过了安装包校验、全新安装、首次启动和返回前台检查。截图来自未配对的中文环境。

## 下载其他版本

在 [GitHub Releases](https://github.com/Shadan-AI/orca/releases) 选择以 `cogniton-android-v` 开头的版本，下载 `Cogniton-World-版本号.apk` 和同名的 `.sha256` 文件。在下载目录执行 `shasum -a 256 -c *.apk.sha256`。需要直连时扫描 Orca 桌面端配对二维码。保留了 `orca://` 配对协议，若和社区版同时安装，请选择智元世界打开链接。

应用标识为 `com.shadanai.cogniton.world`。应用内 Android 更新检查使用本仓库的独立发行标签。当前未配置该包的 Firebase 项目，远程推送不可用。图标来自智元世界 Web 的绿芽标志。

## 维护者操作

1. 在 `mobile/app.json` 同时递增 `expo.version` 和 `expo.android.versionCode`。版本号使用三个十进制整数，以点分隔。
2. 推送到 `Shadan-AI/orca` 的 `cogniton-android` 分支，或在 Actions 中手动运行「智元世界 Android」。构建使用 Node 24、pnpm 12.18.0、JDK 17。Gradle 编译通用 APK 后，独立任务检查包名、版本和应用名，重新签名并校验证书。只分发 `cogniton-world-android` 中的成品。
3. 新版本自动创建 GitHub 预发行版。同版本再次构建不会替换已发布附件。未接入 Google Play。保留上游 PR 检查和主分支 lint，其余上游工作流归档在 `.github/upstream-workflows/`，避免触发社区发布任务。
4. 在 Actions 运行「智元世界 Android 安装验收」，填入版本号。检查独立签名、安装、首次启动和返回前台的结果。上传同一份签名 APK 与校验文件到官网候选目录，更新图文发布日志。验收通过且获准正式发布后，将预发行版转为正式版，核对官网下载摘要。

若编译成功后签名或发布中断，可在一天内手动运行并填写 `reuse_run` 为原推送构建的运行编号。只有同一仓库、同一分支且仅修改过工作流或本说明的版本才可复用，其他情况留空重新编译。

签名环境 `cogniton-android` 限同名分支使用。环境密钥 `WORLD_KEYSTORE` 为 Base64 编码的 PKCS12 文件，别名为 `cogniton-world`，口令来自 `WORLD_STORE_PASSWORD`。正式签名证书 SHA-256 为 `4caeb0859461da8055895bcf9bdea776d864e97425db3993b75da5268250f807`。仅使用相同密钥更新已安装版本，私钥和密码不得提交到 Git。

本地调试在 `mobile` 目录运行 `pnpm install --frozen-lockfile` 和 `pnpm exec expo prebuild --platform android --no-install`，再进入 `android` 运行 `./gradlew assembleRelease`。默认本地包使用调试签名，不能覆盖安装独立发行版。
