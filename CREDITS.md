# 素材与致谢

本项目在以下开源素材与代码的基础上完成。

## 1. 牌面图

**来源**：[FluffyStuff/riichi-mahjong-tiles](https://github.com/FluffyStuff/riichi-mahjong-tiles)
**许可证**：CC0 1.0 Universal（公共领域贡献）
**用途**：`app/tiles/` 下的 34 张牌面 PNG

```
This work is in the public domain.
For more information, visit https://creativecommons.org/publicdomain/zero/1.0/
```

CC0 允许无限制使用、修改、分发，无需署名。此处保留致谢。

## 2. 牌理引擎

**来源**：[watchsatrl/riichi-dojo](https://github.com/watchsatrl/riichi-dojo)
**许可证**：MIT
**用途**：`app/engine/` 下的向听、进张、和牌形、役种、符数、点数、振听、规则集模块

MIT 许可证原文见项目根目录 `LICENSE-riichi-dojo.txt`。

### 本项目的修改

在 riichi-dojo 引擎基础上，本项目：

- 新增 `shape.js`（好形进张判定）
- 重写了 `sim.js`（对局状态机）
- 其余模块保持原样或做小幅适配

## 3. 其他

无。本项目未使用其他第三方素材、字体或音乐。
