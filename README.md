# image-edit-web

图片快修：在浏览器里裁剪、调色、标注和打码的轻量工具。图片只在本机处理，不会上传到任何服务器。

## 功能

| 工具 | 说明 |
| --- | --- |
| 打开 | 拖入、粘贴截图或选择文件。支持 JPG、PNG、WebP、HEIC 和浏览器能解码的其他格式，照片按 EXIF 方向自动转正 |
| 裁剪 | 自由或固定比例，左右转 90°、翻转、±30° 拉直（自动裁掉露白的角） |
| 透视 | 拖四个角，把斜着拍的文件、屏幕拉正。可选 A4 等比例，标注和打码跟着走 |
| 调色 | 5 种滤镜，亮度、对比度、饱和度、色温 |
| 标注 | 文字、箭头、方框、画笔。可再次选中，移动、改色或删除 |
| 贴纸 | 40 个表情，会自动递增的序号，也能放自己的图片或 logo，可调不透明度 |
| 打码 | 马赛克、模糊、纯色。导出时写进像素 |
| 美化 | 给截图加渐变、纯色或透明背景，调留白、圆角、阴影和成品比例 |
| 尺寸 | 按像素或百分比缩放 |
| 批量处理 | 一次选多张：统一缩放、换格式、加文字水印，打包成 ZIP 下载 |
| 拼图 | 多张图放进一张：按张数给出不同布局，拖分隔线调大小，拖动、缩放或交换图片，可调比例、间距、圆角和背景 |
| 拼长图 | 竖着或横着拼，可调顺序、间距和颜色，拼好后接着编辑 |
| 草稿 | 没改完的图片自动存在本机，导出后删除，最多留 3 天 |
| 导出 | PNG、JPG、WebP，可调质量并预览文件大小。重新编码，不带拍摄地点等信息 |

撤销和重做、双指缩放、键盘快捷键、深色模式、12 种语言（含从右到左的阿拉伯语）都已支持。

暂不支持：图层、自由变形。

## 架构

- **按需加载**：首页约 15 KB（gzip）。编辑器和 [Fabric.js](https://fabricjs.com/)（MIT）约 105 KB，选图时才下载。贴纸是微软的 [Fluent Emoji](https://github.com/microsoft/fluentui-emoji)（MIT），整组约 28 KB，打开贴纸面板时才下载。WebP 编码器 [@jsquash/webp](https://github.com/jamsinclair/jSquash)（Apache-2.0）约 130 KB，只有 Safari 导出 WebP 时才下载。HEIC 解码器 [libheif](https://github.com/strukturag/libheif)（经 [libheif-js](https://github.com/catdad-experiments/libheif-js)，LGPL-3.0）约 530 KB，只有浏览器自己打不开 HEIC 时才下载，在后台线程里运行。ZIP 用 [fflate](https://github.com/101arrowz/fflate)（MIT）。
- **不损失画质**：裁剪、旋转、拉直和缩放记成一个“原图到当前画面”的矩阵，每次都从原图重画一次。反复操作不会越改越糊，历史记录也几乎不占内存。
- **预览和导出分开**：屏幕上用缩小的预览图，导出时按原尺寸重新计算。
- **透视**：画布自己不会透视变换，所以矩阵扩成 3×3，按矩阵逐个像素从原图取样。之后的旋转、裁剪仍然合进同一个矩阵。打码框拉正后取外接范围，宁可多盖一点。
- **打码**：把画面切成格子，每格只留平均色，再把这张小图画进打码框。被遮住的细节不进入导出的文件。
- **拼图**：布局是一棵横竖切分的树，拖分隔线只改相邻两块的份量。预览用缩略图，完成时按原图重画，成品大小按原图清晰度决定，长边最多 4096。
- **草稿**：原图和编辑步骤存在浏览器的 IndexedDB。原图里可能有还没打码的内容，所以导出后就删，过了 3 天也会删。

```
index.html           页面结构和图标
src/main.ts          首页：选图、粘贴、语言、草稿，按需加载其他页面
src/core/            纯计算：几何、透视、调色、打码、美化、拼图布局、历史，不依赖页面，有单元测试
src/io/              读图、HEIC、导出、草稿、画布大小限制
src/editor/stage.ts  画布：显示、标注、手势、历史、按原尺寸渲染
src/editor/crop.ts   裁剪框，quad.ts 是透视的四个角
src/editor/stickers/ 贴纸图形和许可
src/editor/app.ts    工具栏、选项面板和导出窗口
src/multi/           批量处理、拼图和拼长图
src/i18n/locales/    界面文字，一种语言一个文件
e2e/                 真实浏览器测试
```

**加一种语言**：照 `src/i18n/locales/zh-CN.ts` 的键新建一个文件，在 `src/i18n/index.ts` 的 `LOCALES` 里加一行。单元测试会检查有没有漏翻。除简体中文外，其他语言还没有请母语者校对。

**图片大小上限**：苹果手机和平板约 1678 万像素（旧版 iOS 单张画布的上限），其他设备 5000 万像素。更大的图会先缩小并提示。

第三方软件和素材的许可见 [public/licenses.txt](public/licenses.txt)，也随网站一起发布。

## 本地运行

需要 Node.js 22 或更高版本。

```bash
npm install
npm run dev      # 开发服务器
npm test         # 单元测试
npm run build    # 类型检查并构建到 dist/
```

浏览器测试在每个 PR 上自动跑（Chrome、Safari 内核、Firefox，以及 iPhone 和安卓尺寸），截图可以在 Actions 里下载。本地跑要先装浏览器：

```bash
npx playwright install
BASE_PATH=/image-edit-web/ npm run build && npm run e2e
```

## 部署

推送到 `main` 后，`.github/workflows/deploy-pages.yml` 会测试、构建并发布到 GitHub Pages。第一次要手动开启：仓库的 Settings → Pages，把 Source 选成 **GitHub Actions**。

`dist/` 是纯静态文件，也可以放到其他静态托管。
