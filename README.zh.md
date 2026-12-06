# MyFonts

在 DeepSeek Harness 里直接从图片识别字体，使用 Monotype 的
[WhatTheFont](https://www.myfonts.com/pages/whatthefont/) 服务——MyFonts 公开页面背后的同一个服务。不需要 API 密钥，不需要账号，也不需要给图片准备公网地址。

![「字体」标签页：上传的横幅、两段文字区域、四个 MyFonts 字体家族及字样和置信度](assets/preview.png)

## 功能

| 入口 | 作用 |
|---|---|
| `myfonts_identify` 工具 | 模型发一张带文字的图片——logo、截图裁切、招牌照片——拿回找到的文字区域，以及按置信度排序的 MyFonts 字体家族，含字样和链接。 |
| `/font` 命令 | 对磁盘上已有的图片重跑一次，不经过模型。 |
| 「字体」标签页 | 右侧栏面板：拖入文件或从剪贴板粘贴（⌘V），在文字区域之间切换，打开字样和字体页面。再次回到标签页时会恢复工作区上一次的结果。 |
| 工作区存储 | `.dsh/myfonts/last.json`——标签页、命令和工具读同一份结果，面板和对话不会对不上。 |

标签页界面跟随浏览器语言（英文、俄文、中文）。

## 安装

在仓库目录里：

```sh
dsh plugin --profile desktop add link:"$(pwd)"
```

或把目录复制进 profile，在 **Plugins → Bundles** 里作为 bundle 添加。bundle 补丁插入一条 Host 行（`myfonts`）和 `package.json` 里声明的客户端模块（`dsh.client`）。没有依赖、没有安装脚本、没有二进制——插件就是四个 JavaScript 文件。

安装后重启 DeepSeek Harness：路由和标签页在启动时注册。

## 使用

在对话里：

```
识别这张图里的字体：design/hero.png
这张图用的是什么字体？https://example.com/sign.jpg
identify the font: logo.png #0
```

工具参数：

| 参数 | 含义 |
|---|---|
| `image` | 相对工作区路径、绝对路径、`http(s)` 地址，或 `data:image/…;base64,…` |
| `region` | 只识别一个文字区域，索引来自上一次调用的结果；省略时取最大的几个区域 |
| `maxRegions` | 省略 `region` 时识别几个最大区域：1–8，默认 3 |
| `limit` | 返回几个字体家族：1–20，默认 5 |
| `minConfidence` | 丢弃低于该置信度的匹配（0–1），例如 `0.6` |

不经过模型：

```
/font banner.png
/font logo.png #2
/font sign.jpg limit=10 confidence=0.6
```

标签页里：拖入图片，等文字区域出现为标签按钮，点一下就只识别那个区域，点「字体页面 ↗」打开整个家族，点「购买 ↗」打开商店页面。字样图片走插件自己的路由，所以面板不需要访问图片 CDN。

## 识别原理

插件访问的是公开页面用的同一组三个接口：

1. `POST https://fi-api.monotype.com/autocrop`——找出图片中的文字区域，返回边框、识别出的文字和图片 `md5`。
2. `POST https://fi-api.monotype.com/v1/prediction`——针对一个注解索引返回最多 100 个字体样式标识及各自己置信度。
3. `POST https://search-myfonts-api.monotype.com/v1/myfonts-search`——MyFonts 背后的 Algolia 索引，把标识解析成带名称、字体厂商、字样和价格的家族。

数字标识按 `font_data.pim_style_id` 匹配，40 位十六进制标识按 `font_data.visual_hash` 匹配。同一家族的多个字重合并成一张卡片，因为人能打开的是家族页面；列表按置信度排序。

有两件事插件会明确说出来——工具输出和标签页里都有：百分比是服务对这些文字区域的置信度，不是保证命中；而且只有 MyFonts 字库里的字体才找得到，免费字体和定制字体常常不在其中。数字的含义和失败时怎么读，见 [docs/DETAIL.zh.md](docs/DETAIL.zh.md)。

## 数据与网络

离开本机的：被识别的图片本身——base64 发给 `fi-api.monotype.com` 做裁切和预测，仅此而已。字体页面和字样图片只在标签页或工具真正需要时才请求。

留在本机的：工作区里的 `.dsh/myfonts/last.json`（文件名、尺寸、区域、匹配、耗时）和 Host 进程内存中的字样缓存。插件不保存上传文件、账号或令牌；也没有需要配置的东西。

服务就是 Monotype 公开页面背后的那一个：不发送密钥，也不需要密钥。它不是带兼容性承诺的公开 API，因此对方改动可能让识别失效——那时插件会报告 HTTP 错误，而不是瞎猜。MyFonts、WhatTheFont 和 Monotype 是 Monotype Imaging Inc. 的商标；本插件与其没有隶属关系。

## 安全

- **没有凭据。** 没有可存的东西，也没有可泄露的东西；插件碰不到账号。
- **只服务本机路由。** 三个 `/api/myfonts/*` 路由只回应回环地址的连接，要求 `Host` 头指向本端口且为回环名，拒绝跨站抓取上下文，写请求要求同源 `Origin`。
- **不是开放代理。** `/api/myfonts/specimen` 只接受路径——从不接受主机名——并且拒绝任何不是 `/...` 或含 `..` 的值。
- **输入有上限。** 图片上限 12 MiB，请求体上限 22 MiB，一次识别最多 8 个区域、每个区域 100 个样式。
- **没有安装脚本、shell 和依赖。** 四个 `.js` 文件加一个清单。

## 要求

- DeepSeek Harness `>= 0.2.2-rc.1`，带右侧栏和命令注册表（桌面 profile 都有）。
- Host 侧 Node.js 22 或更新。
- 能访问 `fi-api.monotype.com`、`search-myfonts-api.monotype.com` 和 `cdn.myfonts.net`。

## 开发

```sh
npm test               # 离线：格式嗅探、存储、防护、语法、打包
npm run test:live      # 对 test/fixtures/banner.png 做一次真实识别
npm run verify         # 发布检查清单（清单、本地化、文档、CI）
```

`test/fixtures/banner.png` 是 900×260 的「Sunshine Bakery」，使用 Abril Fatface。`npm run test:live -- 路径/图片.png --region 1 --limit 10` 可以跑你自己的图片。

## 许可证

MIT © 2026 maxisoft-git。插件不包含 Monotype 的代码、字体或数据；它像浏览器页面那样调用其公开接口。
