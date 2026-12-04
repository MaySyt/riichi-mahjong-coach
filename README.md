# 日麻教练（Riichi Mahjong Coach）

一个**离线可用**的日麻训练 App，把「练习 + 讲解 + 复盘」做在一起。

> 手机上已经打好包的 APK 可直接安装，无需联网、无需注册。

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
- 其他玩家由 AI 操控（按牌效打牌、会立直、会防守）
- 可以**吃、碰、杠、过**，三麻支持**拔北**
- 立直、振听、赤宝牌、里宝牌、本场、供托、连庄、流局罚符都已实现

### 教学

10 章基础知识：牌型、牌效率、役种大全（1 番 / 2~3 番 / 役满）、防守、鸣牌、算点、对局流程。

### 其他

- 🔍 **手牌分析**：输入一手牌，列出所有打法的向听数与进张数
- 📊 **统计**：正确率、平均丢张、错题归因、每日打卡
- 📜 **牌谱导入**：粘贴 mjai 格式牌谱，自动找出打亏的牌
- ⚙️ **设置**：主题配色、自定义背景、牌面大小、重置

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
├── efficiency.js       效率训练（连续摸打）
├── sim.js              模拟对局状态机
├── engines.js          可插拔评估引擎接口
├── lessons.js          教学内容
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
    ├── rules.js        规则集
    └── tiles.js        牌工具

android/                Android 壳
├── AndroidManifest.xml
└── src/com/dshgo/mahjongcoach/MainActivity.java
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

也可以直接双击 `app/index.html`（部分浏览器限制本地文件读取时需用上面的方式）

### 打包 Android APK

需要 JDK 11+ 与 Android SDK（build-tools 34、platform android-34）：

```bash
# 1. 编译资源
aapt2 compile --dir res -o build/res.zip
aapt2 link -o build/base.apk -I $ANDROID_HOME/platforms/android-34/android.jar \
  --manifest android/AndroidManifest.xml -A app --java build/gen build/res.zip

# 2. 编译 Java
javac -source 8 -target 8 -bootclasspath $ANDROID_HOME/platforms/android-34/android.jar \
  -classpath build/gen -d build/classes android/src/com/dshgo/mahjongcoach/*.java build/gen/**/*.java

# 3. 转 dex
d8 --min-api 24 --lib $ANDROID_HOME/platforms/android-34/android.jar \
   --output build/dex build/classes/**/*.class

# 4. 打包 + 签名
zip -j build/base.apk build/dex/classes.dex
zipalign -f -p 4 build/base.apk build/aligned.apk
apksigner sign --ks your.keystore --out app.apk build/aligned.apk
```

---

## 未实现的部分

诚实说明，以下规则**没有实现**：

- 四家立直、四杠散了（途中流局只做了四风连打与九种九牌）
- 抢杠、燕返（立直宣言牌放铳）
- 流局满贯
- 包牌（大三元 / 大四喜责任支付）
- 独立岭上牌池（现从主牌山补摸）
- 三麻自摸损的精确算法
- 立直后暗杠的听牌型限制
- 机器学习引擎（Mortal）接口已预留，但未接通推理服务

---

## 素材来源

- **牌面图**：[FluffyStuff/riichi-mahjong-tiles](https://github.com/FluffyStuff/riichi-mahjong-tiles)（CC0 公共领域）
- **牌理引擎**：[watchsatrl/riichi-dojo](https://github.com/watchsatrl/riichi-dojo)（MIT）

详见 [LICENSE](LICENSE) 与 [CREDITS.md](CREDITS.md)。

---

## 许可证

MIT
