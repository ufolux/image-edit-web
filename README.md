# image-edit-web

图片快修：在浏览器里裁剪、调色、标注和打码的轻量工具。图片只在本机处理，不会上传到任何服务器。

## 功能

| 工具 | 说明 |
| --- | --- |
| 打开 | 拖入、粘贴截图或选择文件。支持 JPG、PNG、WebP 和浏览器能解码的其他格式，照片按 EXIF 方向自动转正 |
| 裁剪 | 自由或固定比例，左右转 90°、翻转、±30° 拉直（自动裁掉露白的角） |
| 调色 | 5 种滤镜，亮度、对比度、饱和度、色温 |
| 标注 | 文字、箭头、方框、画笔。可再次选中，移动、改色或删除 |
| 打码 | 马赛克、模糊、纯色。导出时写进像素 |
| 尺寸 | 按像素或百分比缩放 |
| 导出 | PNG、JPG、WebP，可调质量并预览文件大小。重新编码，不带拍摄地点等信息 |

撤销和重做、双指缩放、键盘快捷键、深色模式、中英文界面都已支持。

暂不支持：图层、批量处理、HEIC（Safari 以外的浏览器）。

## 架构

- **按需加载**：首页约 12 KB（gzip）。编辑器和 [Fabric.js](https://fabricjs.com/)（MIT）约 100 KB，选图时才下载。WebP 编码器 [@jsquash/webp](https://github.com/jamsinclair/jSquash)（Apache-2.0）约 130 KB，只有 Safari 导出 WebP 时才下载。
- **不损失画质**：裁剪、旋转、拉直和缩放记成一个“原图到当前画面”的矩阵，每次都从原图重画一次。反复操作不会越改越糊，历史记录也几乎不占内存。
- **预览和导出分开**：屏幕上用缩小的预览图，导出时按原尺寸重新计算。
- **打码**：把画面切成格子，每格只留平均色，再把这张小图画进打码框。被遮住的细节不进入导出的文件。

```
index.html           页面结构和图标
src/main.ts          首页：选图、粘贴、语言，按需加载编辑器
src/core/            纯计算：几何、调色、打码、历史，不依赖页面，有单元测试
src/io/              读图、导出、画布大小限制
src/editor/stage.ts  画布：显示、标注、手势、历史、按原尺寸渲染
src/editor/crop.ts   裁剪框
src/editor/app.ts    工具栏、选项面板和导出窗口
src/i18n/            界面文字
e2e/                 真实浏览器测试
```

**加一种语言**：照 `src/i18n/zh.ts` 的键新建一个文件，在 `src/i18n/index.ts` 登记一行。单元测试会检查有没有漏翻。

**图片大小上限**：苹果手机和平板约 1678 万像素（旧版 iOS 单张画布的上限），其他设备 5000 万像素。更大的图会先缩小并提示。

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
