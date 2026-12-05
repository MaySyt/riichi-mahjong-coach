# 日麻教练 —— Windows 桌面版

用 Electron 打包成独立的 `.exe`，双击即可运行，完全离线。

---

## 一、准备工作

### 安装 Node.js

1. 打开 <https://nodejs.org/>
2. 下载 **LTS 版本**（Windows 安装包 .msi）
3. 双击安装，一路「下一步」即可

装完后验证：打开「命令提示符」输入 `node -v`，能显示版本号就成功了。

---

## 二、打包

### 方式一：一键打包（推荐）

1. 进入仓库的 `desktop` 文件夹
2. **双击 `build.bat`**
3. 等待完成，会自动打开输出目录

首次打包会下载 Electron（约 100 MB），需要几分钟。

### 方式二：手动命令

```cmd
cd desktop
npm install
npm run build
```

### 方式三：免安装便携版

```cmd
cd desktop
npm install
npm run build:portable
```

生成的 `.exe` 不需要安装，双击就能用，可以放 U 盘里带走。

---

## 三、运行

打包完成后，在仓库根目录的 `dist-desktop/` 里：

- `日麻教练 Setup 1.0.0.exe` —— 安装包，双击安装
- 安装后桌面会出现「日麻教练」图标

**开发模式**（不打包，直接运行）：

```cmd
cd desktop
npm start
```

---

## 四、常见问题

### 打包时卡在下载 Electron

国内网络可能慢，设置镜像：

```cmd
npm config set registry https://registry.npmmirror.com
set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
```

然后重新运行 `build.bat`。

### 提示「找不到 app/index.html」

`desktop` 和 `app` 必须是**同级目录**（都在仓库根目录下）。检查一下目录结构：

```
riichi-mahjong-coach/
├── app/          ← 网页本体
├── android/      ← 安卓壳
└── desktop/      ← 本目录
```

### 打包失败，提示权限错误

用**管理员身份**运行命令提示符，再执行 `build.bat`。

### 杀毒软件报毒

Electron 打包的程序没有代码签名，部分杀毒软件可能误报。可以加入白名单，或自己用 `signtool` 签名。

---

## 五、目录结构

```
desktop/
├── package.json    打包配置
├── main.js         主进程（加载 app/ 目录）
├── preload.js      预加载（最小权限）
├── icon.png        应用图标
├── build.bat       Windows 一键打包
└── README.md       本文件
```

---

## 六、技术说明

- **纯离线**：不加载任何远程内容
- **安全配置**：`contextIsolation: true`、`nodeIntegration: false`
- **加载方式**：把 `app/` 目录映射到虚拟域名 `https://appassets.electron/`，保证 ES Module 正常加载
- **外部链接**：用系统默认浏览器打开
