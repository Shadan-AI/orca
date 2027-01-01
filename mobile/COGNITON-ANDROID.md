# 智元世界 Android 独立发行

## Android 0.0.77（41） · 2027 年 1 月 1 日

[官网下载 APK](https://cogniton.shadanai.com/help/downloads/Cogniton-World-0.0.77.apk) · [GitHub 下载 APK](https://github.com/Shadan-AI/orca/releases/download/cogniton-android-v0.0.77/Cogniton-World-0.0.77.apk) · [校验文件](https://cogniton.shadanai.com/help/downloads/Cogniton-World-0.0.77.apk.sha256) · [查看发布日志](https://cogniton.shadanai.com/help/releases/android-0.0.77/)

打开绿色嫩芽图标的「智元世界」。在同一局域网的电脑上进入 Orca「设置 → 移动端」，用手机扫描二维码或粘贴配对码。核对设备和权限后连接。请勿将配对码交给其他人。

APK 大小为 133,251,398 字节，SHA-256 为 `1d0b383a3b665ce946ac8029e6abd3345dc3e0f4721f7f32e6d6a25e10c3e9ae`。支持 arm64-v8a、armeabi-v7a、x86 和 x86_64。

[Android 15 模拟器验收](https://github.com/Shadan-AI/orca/actions/runs/53096607916)通过了安装包校验、全新安装、首次启动和返回前台检查。截图来自未配对的中文环境。

## 下载其他版本

在 [GitHub Releases](https://github.com/Shadan-AI/orca/releases) 选择以 `cogniton-android-v` 开头的版本，下载 `Cogniton-World-版本号.apk` 和同名的 `.sha256` 文件。在下载目录执行 `shasum -a 256 -c *.apk.sha256`。安装后扫描 Orca 桌面端配对二维码。保留了 `orca://` 配对协议，若和社区版同时安装，请选择智元世界打开链接。

应用标识为 `com.shadanai.cogniton.world`。应用内 Android 更新检查使用本仓库的独立发行标签。当前未配置该包的 Firebase 项目，远程推送不可用。图标来自智元世界 Web 的绿芽标志。

## 维护者操作

1. 在 `mobile/app.json` 同时递增 `expo.version` 和 `expo.android.versionCode`。版本号使用三个十进制整数，以点分隔。
2. 推送到 `Shadan-AI/orca` 的 `cogniton-android` 分支，或在 Actions 中手动运行「智元世界 Android」。构建使用 Node 24、pnpm 12.18.0、JDK 17。Gradle 编译通用 APK 后，独立任务检查包名、版本和应用名，重新签名并校验证书。只分发 `cogniton-world-android` 中的成品。
3. 新版本自动创建 GitHub 预发行版。同版本再次构建不会替换已发布附件。未接入 Google Play。保留上游 PR 检查和主分支 lint，其余上游工作流归档在 `.github/upstream-workflows/`，避免触发社区发布任务。
4. 在 Actions 运行「智元世界 Android 安装验收」，填入版本号。检查独立签名、安装、首次启动和返回前台的结果。上传同一份签名 APK 与校验文件到官网候选目录，更新图文发布日志。验收通过且获准正式发布后，将预发行版转为正式版，核对官网下载摘要。

若编译成功后签名或发布中断，可在一天内手动运行并填写 `reuse_run` 为原推送构建的运行编号。只有同一仓库、同一分支且仅修改过工作流或本说明的版本才可复用，其他情况留空重新编译。

签名环境 `cogniton-android` 限同名分支使用。环境密钥 `WORLD_KEYSTORE` 为 Base64 编码的 PKCS12 文件，别名为 `cogniton-world`，口令来自 `WORLD_STORE_PASSWORD`。正式签名证书 SHA-256 为 `4caeb0859461da8055895bcf9bdea776d864e97425db3993b75da5268250f807`。仅使用相同密钥更新已安装版本，私钥和密码不得提交到 Git。

本地调试在 `mobile` 目录运行 `pnpm install --frozen-lockfile` 和 `pnpm exec expo prebuild --platform android --no-install`，再进入 `android` 运行 `./gradlew assembleRelease`。默认本地包使用调试签名，不能覆盖安装独立发行版。
