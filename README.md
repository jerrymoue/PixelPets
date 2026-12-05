# 萌宠图鉴 · 走路养大它（PixelPets）

一款星露谷像素风格的电子宠物养成游戏：把每天的步数兑换成代币，用来孵化、喂养、陪伴你的宠物，看它从幼年一路长到成熟。

- Windows 桌面版：[PixelPets-Windows-v3.0.zip](./PixelPets-Windows-v3.0.zip)
- 安卓安装包：[PixelPets-v3.0.apk](./PixelPets-v3.0.apk)

![中华田园猫](assets/pets/tabby_adult.jpg)
![柯基](assets/pets/corgi_adult.jpg)
![大熊猫](assets/pets/panda_adult.jpg)
![羊驼](assets/pets/alpaca_adult.jpg)

## 作品简介

### 核心玩法

- **走路养宠**：今日步数按比例兑换代币，代币用于商店购买、孵化宠物蛋与解锁场景。
- **18 个真实品种**：猫、犬、兔、仓鼠、刺猬、龙猫、玄凤鹦鹉、柯尔鸭、大熊猫、小香猪、羊驼等，分为普通 / 稀有 / 史诗三档，部分品种通过成就或稀有蛋解锁。
- **3 个成长阶段**：幼年（Lv.1–2）、成长（Lv.3–5）、成熟（Lv.6+），每个阶段都有独立的像素立绘、待机/奔跑/进食/睡觉动画与睡眠形态，不是简单缩放。
- **互动与养成**：喂食、玩耍、抚摸、睡觉，宠物有饱食度、心情、清洁度、精力等状态，会随时间和场景变化。
- **商店与背包**：食物 / 玩具 / 护理三类道具，购买后进入背包，使用后作用于当前伙伴。
- **图鉴与成就**：孵化收集、步数坚持、互动次数等成就，达成后解锁专属奖励品种。
- **冒险探索**：派出宠物限时冒险，按钮实时倒计时，归零后可领取奖励。
- **三种场景**：草地、海边、星空各有专属像素装饰与互动加成（夜间有额外增益）。
- **账号与好友**：注册后分配唯一数字编号（从 100000 起），可通过编号添加好友，拜访好友宠物、喂食玩耍、收发消息与通知。

### 技术实现

| 部分 | 说明 |
| --- | --- |
| 客户端 | 单文件 `index.html`，原生 HTML/CSS/JavaScript，Canvas 绘制像素精灵，无需构建与外部依赖 |
| 安卓壳 | 原生 WebView 工程（`android/`），不依赖 Gradle，`build.ps1` 用 aapt2 + d8 + apksigner 直接出包 |
| 服务端 | `server/server.js`，纯 Node.js 零第三方依赖，数据保存在同目录 `data.json` |
| 存档 | 客户端使用 localStorage 本地保存，离线可玩；账号与社交功能需连接服务端 |
| 美术 | 星露谷风格像素立绘，18 个品种 × 3 个成长阶段，另含睡眠与多套动作帧 |

## 项目结构

```text
index.html                 游戏主程序（HTML + CSS + JS 单文件）
assets/pets/               宠物像素素材（18 品种 × 成长阶段 / 睡眠形态）
server/server.js           社交与账号服务端（Node.js，零依赖）
android/                   Android 壳工程与打包脚本
  build.ps1                一键打包 APK
  app/src/main/            AndroidManifest、Java、图标等源码
windows/                   Windows 桌面版（WebView2 + WinForms）
  PixelPets.cs             桌面窗口入口
  build.ps1                一键编译并打包 zip
PixelPets-v3.0.apk         最新安卓安装包
PixelPets-Windows-v3.0.zip 最新 Windows 桌面版
```

## 安装教程

### 方式一：Windows 桌面版（推荐，免安装）

1. 下载 `PixelPets-Windows-v3.0.zip` 并解压到任意文件夹。
2. 双击 `PixelPets.exe` 即可运行，存档保存在 `%LOCALAPPDATA%\PixelPetsDesktop`。
3. 需要 Microsoft Edge WebView2 Runtime（Windows 10 / 11 一般已自带）。

### 方式二：安卓手机安装

1. 手机浏览器打开 <https://jerrymoue.github.io/PixelPets/PixelPets-v3.0.apk>，或在仓库首页下载 `PixelPets-v3.0.apk`。
2. 系统提示时允许「安装未知来源应用」。
3. 安装完成后打开即可，首次启动无需联网也能玩（社交功能需联网）。

> 安卓版本要求：Android 5.0 及以上。

### 方式三：本地运行与二次开发

静态页面需要通过 HTTP 服务访问，不要直接双击 `index.html`（`file://` 下部分功能会被浏览器限制）：

```bash
# 在项目根目录，任选一种
python -m http.server 8080
# 或
npx serve .
```

然后访问 <http://localhost:8080>。

启动社交服务端（账号、好友、聊天、通知依赖它）：

```bash
cd server
node server.js
```

- 默认端口 `3000`，数据写入 `server/data.json`。
- 客户端中的服务端地址由 `index.html` 里的 `SOCIAL_API` 配置，默认指向已部署的线上服务。

重新打包安卓 APK：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File android\build.ps1
```

打包脚本会先自动把根目录的 `index.html` 与 `assets/` 复制进 APK，再生成图标并签名。脚本顶部写死了本机的 JDK 与 Android SDK 路径，换机器时按实际情况修改；需要 JDK、Android SDK Platform 35 与 build-tools 34.0.0。版本号以 `android/app/src/main/AndroidManifest.xml` 中的 `android:versionCode` / `android:versionName` 为准。

## 已知限制

- 存档保存在本机浏览器（localStorage）或 App 内，换设备不会自动同步。
- 在线页面为 HTTPS，而默认社交服务端是 HTTP，浏览器会以「混合内容」为由拦截；若要在网页版使用好友/聊天，需要为服务端配置 HTTPS 域名或反向代理。
- 宠物图片为 AI 辅助生成后整理，风格统一但非专业美术资源。

## 版本

当前仓库对应 **v3.0**（versionCode 13）。
