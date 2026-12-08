# 日麻教练（Riichi Mahjong Coach）

一个**离线可用**的日麻训练 App，把「练习 + 讲解 + 复盘」做在一起。

> 手机上已经打好包的 APK 可直接安装，无需联网、无需注册。

作者：**MaySyt**

---

## 功能

### 练题（10 种练法）

| 练法 | 说明 |
|---|---|
| 🀄 进攻（牌效） | 这手牌打哪张？比进张数、好形进张 |
| 🛡️ 防守 | 有人立直，打哪张最安全？现物 / 筋 / 危险度，并给出**兜牌**建议（1~2 向听且有安全牌时） |
| 🧮 算点 | 这手牌几番几符多少点？显示役种明细 |
| 🤝 鸣牌 | 别人打出这张，吃碰还是过？ |
| 🎧 听牌质量 | 这手牌听几张？两面 / 嵌张 / 边张 / 单骑 |
| 📣 立直判断 | 该立直还是暗听？给出理由 |
| 💎 打点 | 哪一手牌更值钱？ |
| 🀫 副露进攻 | 已经鸣过牌，接下来怎么打 |
| 🔁 错题重练 | 把做错的题重新做一遍，答对自动移出错题池 |
| 🔥 效率训练 | 自己摸牌打牌，一巡一巡连打，逐巡评分 |

### 模拟对局

- **四麻 / 三麻**两种模式
- 其他玩家由 AI 操控（按牌效打牌、听牌时会立直；**有押引判断**：按向听/手牌价值/立直家数/巡目/点况决定推进、守备还是弃和；**会在有役路线时吃碰杠**，无役不收）
- 你可以**吃、碰、杠（明杠/暗杠/加杠）、过**，三麻支持**拔北**
- 能荣和时会先问你：**荣和** 或 **见逃**（见逃记同巡振听，立直中还会成立立直振听）
- 立直、一发、振听（舍牌/同巡/立直）、食替、赤宝牌、里宝牌、杠宝牌、本场、供托、连庄、流局罚符、四家立直、四杠散了、九种九牌、四风连打、流局满贯、抢杠、包牌（大三元/大四喜）、岭上牌池都已实现
- **天和 / 地和**：庄家配牌即和、闲家第一巡自摸都能正常判出役满（开局有人吃碰杠后不再成立）
- **人和**：RCR 2016 的 5 番役，默认关闭，设置页「三麻规则 → 启用人和」里可以打开（天凤 / 雀魂段位场没有此役）
- **三麻拔北宝牌**：拔掉的每张北都算 1 张宝牌计入番数；三麻的 1m 宝牌指示牌对应的宝牌是 9m（不是 2m）
- **燕返**：立直宣言牌被别人荣和时，立直不成立，立直棒退回宣言者，结束面板会专门讲解这一步为什么没有立直
- **三麻自摸结算可切换**：自摸损 / 千点加符 / 丸取 / 丸取2（北家折半）/ 折半支付（默认，即闲家与庄家各付一半）/ 庄家 3 倍支付，设置页里改，四麻不受影响
- 多人同时和牌、庄家连庄、途中流局连庄按雀魂规则结算
- 终局结算：**八连庄**（庄家连续和牌 8 次即终局）、**西入延长战**（半庄打完南场后无人达到返点就继续打西场）、**击飞**，结束时给出**顺位表**（持有点 + 顺位马，四麻 +15/+5/−5/−15，三麻 +15/+5/−15）

### 教学（分四个阶段，12 章）

学习页一次只展开一个阶段，点开章节看正文，一章一个「列表面板」，不再把所有内容堆在一起：

| 阶段 | 章节 | 内容 |
|---|---|---|
| 🌱 入门 | 牌型与基本概念 / 对局流程与终局 | 牌的种类、和牌形状、摸打顺序、流局与终局 |
| 📗 初级 | 牌效率 / 役种总览 / 1 番役 | 五块法、好形、全部 1 番役 |
| 📘 中级 | 2~6 番役 / 防守读牌 / 吃碰杠 | 常见中高番、安全度排序、鸣牌取舍 |
| 📕 高级 | 番符计算 / 立直与燕返 / 三麻要点 / 役满 | 符数表、立直博弈、三麻结算、全部役满 |

每章都带**牌例**（真实牌图）、**查表**（番数 / 符数 / 罚符）、**提示框**和**手绘 SVG 示意图**（安全度梯度、牌山与王牌布局、三麻座位）。

### 其他

- 🔍 **手牌分析**：输入一手牌，列出所有打法的向听数与进张数
- 📊 **统计**：正确率、平均丢张、错题归因、分模式统计、每日打卡
- 📜 **牌谱导入**：粘贴 mjai 事件牌谱（NDJSON、JSON 数组或 `{"log":[...]}` 单行导出均可），自动找出打亏的牌
- ⚙️ **设置**（按功能分五组）：
  - **外观**：深夜 / 浅色 / 牌桌绿 / 暖木四套主题、强调色、背景图与压暗、牌面大小、减少动效
  - **对局规则**：三麻自摸六种口径、人和、切上满贯、双倍役满、流局满贯、禁止食替、AI 出牌速度
  - **练习**：启动默认页（可直接进任意练法或模拟对局）、每天目标题数、音效
  - **数据**：导出 / 导入 JSON 备份、清空练习记录、全部重置
  - **关于**：版本与规则说明

---

## 评分机制

打一张牌会得到 0~100 分与等级：

| 等级 | 分数 | 含义 |
|---|---|---|
| S 最优 | 100 | 与最优一致 |
| A 正着 | 85~99 | 并列或只差 1 张进张 |
| B 小劣 | 70~84 | 差 2~4 张进张 |
| C 劣手 | 50~69 | 差 5~9 张进张 |
| D 重失误 | <50 | 差 10 张以上，或**退向** |

打错还会额外扣分：
- 打掉宝牌：每张 -8 分
- 拆掉役牌对子：每组 -6 分

---

## 技术实现

- **纯前端**：HTML + 原生 JS（ES Module），无框架、无构建步骤
- **Android 壳**：单 Activity + WebView，把 `file:///android_asset` 映射到虚拟 HTTPS 源
- **完整离线**：所有计算在本地完成，不联网

### 引擎

牌理引擎（向听 / 进张 / 番符 / 役种判定）复用自 [riichi-dojo](https://github.com/watchsatrl/riichi-dojo)（MIT），并在此基础上新增：

- 好形进张判定（两面 / 嵌张 / 边张 / 单骑）
- 听牌质量评分
- 立直判断
- 防守安全性排序
- 对局状态机（立直锁牌、振听、食替、本场、供托等）

---

## 目录结构

```
app/                    Web 前端（可直接用浏览器打开 index.html）
├── index.html
├── styles.css          样式表（四套主题、分级教学列表）
├── main.js             主逻辑与界面
├── coach.js            教练层：评分、讲解、错题归因
├── quiz.js             牌效出题
├── scoreQuiz.js        算点出题
├── meld.js             鸣牌判断
├── meldedAttack.js     副露后进攻
├── tenpai.js           听牌质量
├── riichi.js           立直判断
├── valueQuiz.js        打点题
├── value.js            宝牌价值评估
├── defense.js          防守安全性
├── situation.js        场况判断
├── scoring.js          评分等级
├── replay.js           牌谱解析（mjai 格式）
├── rules/pushfold.js   AI 押引打分：推进 / 守备 / 弃和
├── efficiency.js       效率训练（连续摸打）
├── sim.js              模拟对局状态机
├── rules/              对局规则纯函数（可单测，不依赖状态）
│   └── claims.js       吃的三种取法、食替禁止集合
├── engines.js          可插拔评估引擎接口
├── lessons.js          教学内容 + 四阶段分级（LEVELS）
├── tiles/              34 张牌面图
└── engine/             牌理引擎
    ├── shanten.js      向听
    ├── waits.js        进张
    ├── agari.js        和牌形拆解
    ├── yaku.js         役种判定
    ├── fu.js           符数
    ├── score.js        点数
    ├── furiten.js      振听
    ├── shape.js        好形判定（新增）
    ├── rules.js        规则集（食替 / 三麻自摸 / 人和）
    └── tiles.js        牌工具

android/                Android 壳
├── AndroidManifest.xml
└── src/com/dshgo/mahjongcoach/MainActivity.java

tests/                  纯 node 测试脚本（无需依赖）
├── smoke.mjs           引擎加载冒烟
├── score.test.mjs      点数表对照
├── engine.test.mjs     役种 / 符数 / 向听 / 听牌
├── sim.test.mjs        无头对局不变量检查
├── sanma.test.mjs      三麻自摸六种口径 + 燕返
├── rules.test.mjs      规则纯函数（吃/食替/立直/杠/双立直）
├── sim-claims.test.mjs 吃碰杠立直规格测试（座次、食替、杠的张数、立直锁牌）
├── rcr.test.mjs        与 RCR 2016 条文对照
├── rules-extra.test.mjs 天和 / 地和 / 人和 / 拔北 / 终局
├── modules.test.mjs    练法模块出题与评分
└── ui.test.mjs         DOM 垫片下的界面流程
```

---

## 桌面版（Windows）

`desktop/` 目录用 Electron 打包成独立 `.exe`，双击即用，完全离线。

### 一键打包

1. 先装 [Node.js](https://nodejs.org/)（LTS 版，一路下一步）
2. 进入 `desktop` 文件夹，**双击 `build.bat`**
3. 等几分钟，输出在根目录的 `dist-desktop/` 里

首次会下载 Electron（约 100 MB）。国内网络慢的话：

```cmd
npm config set registry https://registry.npmmirror.com
set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
```

### 手动命令

```cmd
cd desktop
npm install
npm run build          # 生成安装包
npm run build:portable # 生成免安装便携版
npm start              # 开发模式直接运行
```

详细说明见 [desktop/README.md](desktop/README.md)。

---

## 构建

### 直接用浏览器

```bash
cd app
python3 -m http.server 8000
# 浏览器打开 http://localhost:8000
```

也可以用 `npx serve app`、`node desktop/lite/...`（见下）之类任意静态服务器。

> 注意：因为用到了 ES Module，**直接双击 `app/index.html` 在 Chrome / Edge 里会打不开**（浏览器禁止 `file://` 下加载模块）。桌面版和 APK 都是由本地 HTTP 服务提供的，不受影响。

### 打包 Android APK

一键脚本（会自动选 build-tools / platform、生成图标、签名并校验）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File android\build-apk.ps1
# 产物：dist\riichi-mahjong-coach.apk
```

> **签名密钥固定为 `android/riichi.keystore`（随仓库提供，密码 `riichi`，别名 `riichi`）。** 不要重新生成，否则已安装的用户无法覆盖升级，只能卸载重装。
>
> **不要重写 APK 里的条目来"修正"路径**：`resources.arsc` 必须是 STORED（不压缩）且 4 字节对齐，targetSdk ≥ 30 时 Android 会拒绝安装（`Failure [-124]`）。而 .NET 的 `ZipArchive` 即使传 `CompressionLevel.NoCompression` 也仍然写出 deflate，所以用 PowerShell 重打包一定坏。aapt2 写出的反斜杠路径改由 `MainActivity.openAsset()` 兜底（先按正斜杠找，失败再按反斜杠找）。

手动步骤（需要 JDK 8+ 与 Android SDK，本仓库实测 build-tools 36.0.0 + platform android-37.0）：

```bash
# 1. 编译资源
aapt2 compile --dir res -o build/res.zip
aapt2 link -o build/base.apk -I $ANDROID_HOME/platforms/android-37.0/android.jar \
  --manifest android/AndroidManifest.xml -A app --java build/gen build/res.zip

# 2. 编译 Java
javac -encoding UTF-8 -source 8 -target 8 -bootclasspath $ANDROID_HOME/platforms/android-37.0/android.jar \
  -classpath build/gen -d build/classes android/src/com/dshgo/mahjongcoach/*.java build/gen/**/*.java

# 3. 转 dex
d8 --min-api 24 --lib $ANDROID_HOME/platforms/android-37.0/android.jar \
   --output build/dex build/classes/**/*.class

# 4. 打包 + 签名
zip -j build/base.apk build/dex/classes.dex
zipalign -f -p 4 build/base.apk build/aligned.apk
apksigner sign --ks your.keystore --out app.apk build/aligned.apk
```

> Windows 上 `aapt2 -A app` 会把资源路径写成反斜杠（`assets/engine\agari.js`）。**不要去重写 zip 条目名**（见上面的说明，会破坏 `resources.arsc` 的 STORED 状态导致装不上），应用侧的 `MainActivity.openAsset()` 已经兼容两种写法。

### 打包桌面版（免安装 exe）

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File desktop\build-exe-lite.ps1
# 产物：dist\日麻教练-离线版.exe
powershell -NoProfile -ExecutionPolicy Bypass -File desktop\verify-exe.ps1   # 自检
```

它把 `app/` 打进 exe，运行时解到临时目录、用内置的 `TcpListener` 起一个本地 HTTP 服务，再用系统 Edge 的 `--app` 模式打开（不需要 Electron，也不需要联网）。

---

## 测试

纯 `node` 脚本，无需安装依赖（`tests/package.json` 只有 `{"type":"module"}`）：

```bash
node tests/smoke.mjs        # 引擎模块能否加载
node tests/score.test.mjs   # 点数表对照（78 项）
node tests/engine.test.mjs  # 役种 / 符数 / 向听 / 听牌（338 项）
node tests/sim.test.mjs     # 四麻·三麻无头对局（牌数守恒、点数守恒）
node tests/sanma.test.mjs   # 三麻自摸六种口径 + 燕返 + 拔北/不能吃/罚符（58 项）
node tests/modules.test.mjs # 各练法模块的出题与评分
node tests/rcr.test.mjs     # 对照 RCR 2016 条文检查立直/振听/双响/食替（29 项）
node tests/rules-extra.test.mjs # 天和/地和/人和、拔北宝牌、杠宝牌、AI 鸣牌、八连庄/西入、顺位（16 项）
node tests/rules.test.mjs   # 规则纯函数：吃的取法、食替、立直/暗杠/加杠的合法性与双立直边界（38 项）
node tests/pushfold.test.mjs # 押引打分：分档、单调性、听牌下限、安全牌排序、接进对局（25 项）
node tests/sim-claims.test.mjs  # 吃碰杠立直的规格测试：座次优先、食替、杠的补摸、立直锁牌（102 项）
node tests/ui.test.mjs      # 最小 DOM 垫片下跑通 8 种练法、错题重练、模拟对局与教学分级
```

`tests/ui.test.mjs` 用自写的极简 DOM 垫片加载 `app/main.js`，不需要 jsdom/浏览器。

打包产物也能自检（不需要真的打开窗口）：

```bash
powershell -NoProfile -ExecutionPolicy Bypass -File desktop\verify-exe.ps1
```

它运行 `build\exe-lite\selfcheck.exe --selfcheck <端口>`，在进程内自己请求 `/index.html`、`/main.js`、`/engine/yaku.js`、`/tiles/00.png` 等资源，检查状态码、MIME、404 与目录穿越防护，并断言打进去的 `sim.js` / `engine/rules.js` / `lessons.js` 里含有本轮新增的代码（`applyYanagiri`、`_tsumoPayMap`、`sanmaTsumo`、燕返文案），防止拿旧 `app.zip` 打包。

### 与 RCR 2016 的差异

本项目的默认规则是「雀姬 Sakura」风格。RCR 的 PDF 原版无法直接抓取，本项目对照的是 EMA 公布的 RCR 2016 英文正文（[分章全文](https://ooyamaneko.net/en/mahjong/bookcmp/view.php?book=RCR_2016&chap=)）与 [riichi.wiki 的 RCR 条目](https://riichi.wiki/EMA_Riichi_Competition_Rules)，`tests/rcr.test.mjs` 把能对上的条款都写成了断言。

**一致的部分**（有断言固定）：立直宣言牌被荣和则立直不成立（燕返）；立直后只能摸切；舍牌振听 / 同巡振听 / 立直振听；自摸本场每家 +100、荣和 +300（RCR 4.1）；门清荣和 30 符起、七对子 25 符、平和自摸 20 符；4 番 30 符不切上满贯；多家和牌时放铳者分别结算、每位赢家都拿本场；立直棒优先还给立直过的和牌者，其余归离放铳者最近的赢家。

**故意保留的差异**（都是「雀姬 / 天凤」的常见做法，RCR 2016 已经去掉或改掉）：

| 项目 | 本项目 | RCR 2016 |
| --- | --- | --- |
| 食替 | 禁止（不能打回刚鸣的那张及其筋） | 允许「any tile may be discarded by the caller」 |
| 双响 | 多家都结算（与 RCR 一致；天凤/WRC 是头跳） | 允许多家和牌 |
| 13 番以上 | 数え役满（役满） | 三倍满 |
| 赤宝牌 | 有（三张赤 5） | 2016 版已取消 |
| 途中流局 | 九种九牌 / 四风连打 / 四家立直 / 四杠散了 | 取消 |
| 流局满贯 | 有 | 取消 |
| 立直条件 | 点数必须 ≥ 1000 | 「may declare Riichi with any score」 |

想完全按 RCR 打，把 `app/sim.js` 里 `kuikaeForbidden` 的检查删掉、把 `app/engine/rules.js` 的 `kuitan` 之外的开关按上表调一下即可，测试里的对照断言会告诉你哪条变了。

---

## 未实现的部分

诚实说明，以下规则/功能**没有实现**：

- 牌谱只支持 mjai 事件格式，尚不支持天凤 / 雀魂的压缩数组格式
- AI 会押引（推进/守备/弃和三档），但仍是启发式打分，不做完整读牌；不会见逃，也不会为了形听放弃和了
- 机器学习引擎（Mortal）接口已预留，但未接通推理服务
- 桌面版没有做代码签名，Windows 首次运行会弹「未知发布者」
- APK 使用 debug 证书签名，自己装没问题，上架应用商店需要换正式 keystore

---

## 素材来源

- **牌面图**：[FluffyStuff/riichi-mahjong-tiles](https://github.com/FluffyStuff/riichi-mahjong-tiles)（CC0 公共领域）
- **牌理引擎**：[watchsatrl/riichi-dojo](https://github.com/watchsatrl/riichi-dojo)（MIT）

详见 [LICENSE](LICENSE) 与 [CREDITS.md](CREDITS.md)。

---

## 许可证

MIT
