# ∞ / ASH

两段竖屏录制的交互式前端复刻。封面保留扫描线撕裂、条码、下沉的代码印纹和蓝色指纹。进入 ASH 后，同一套光学渲染器展开第二段录制中的虹彩波面。

本作品由 `feat/visual-clarity` 的 `f5a7e39` 收录到 `main`，后续在 `works/001-ash/` 维护。封面及 ASH 的明暗光场均采用原片宽度，装饰指纹与 ∞ 重新绘制。想看差别，可按原尺寸查看波峰、日志、条码和图标的局部截图。[清晰化前后无损对照](docs/clarity-comparison.png)

黑白切换使用连续扫屏和可反向的短叠化。三倍屏模拟中，封面的切换平均帧率从 36.2 提升到 59.6 FPS。[帧率与连切压力实测](docs/motion-performance.md)

「暮霞 / DUSK」提供独立的互动入口。粉色波峰从炭黑印版的撕边掠过，银白日志映在石墨暗纹上，下缘网点逐渐融入纸面。打开 `dusk.html` 可切换 Dark / Dusk，点击指纹可查看完整的 ASH 天空。[打开暮霞](dusk.html) · [60 FPS 双场景实录](docs/dusk-motion.mp4) · [两页样张与色板](docs/pink-sky.md)

[![打开 60 FPS 亮暗切换实录，左为封面，右为 ASH](docs/motion-poster.webp)](docs/motion-60fps.mp4)

黑白实录为 1164 × 1128、60 FPS。前半段按参考片自动转暗，后半段演示手动切换和快速反向。每个场景占 576 像素宽。[播放 60 FPS 实录](docs/motion-60fps.mp4) · [清晰化阶段与原片的逐帧对照](docs/reference-comparison.webp) · [前一轮浅色调色记录](docs/daylight-comparison.webp)

## 打开与操作

直接用浏览器打开本目录的 [index.html](index.html)。以下命令均在 `works/001-ash/` 下运行。也可以运行 `python -m http.server 8000 --bind 127.0.0.1`，访问 `http://127.0.0.1:8000/`。所有字体使用系统等宽字体，运行时的图像和脚本均随作品提供。

| 操作 | 结果 |
| --- | --- |
| 点击封面的蓝色指纹 | 进入 ASH。左上返回箭头可回到封面。 |
| 点击 Dark 或 Light | 固定当前场景的明暗。重播后恢复原片时序。 |
| 点击 ASH 右下指纹 | 从浅色起点重播第二段。 |
| 打开 Menu 或底部加号 | 暂停、继续或重播。拖动底线可停在指定位置。 |
| 键盘 D、R、空格 | 切换明暗、重播、暂停或继续。Esc 关闭菜单。 |

默认铺满窗口。打开 `index.html?frame=video#cover` 或 `index.html?frame=video#ash` 可使用录制的竖屏取景与黑边。参数 `t=7.1` 可停在第 7.10 秒，`theme=light` 或 `theme=dark` 可固定主题。系统开启“减少动态效果”时，页面以静帧进入。

## 动效实现

`field.js` 选择相邻原尺寸采样，`surface.js` 管理交替使用的光场画布、固定星图、纸面和过渡余像。显示帧之间由浏览器合成透明度。封面逐行更新墨层边界扫过的物理像素。每六帧组成一个高清分页，按需载入，最多保留三个高清分页。加载中或分页缺失时，同一时间点的 224 像素图集提供预览。`app.js` 控制时间线与交互。

两段光场分别按原片的色散与移动速度采样。封面约在 4.37 秒开始扫屏，4.57 秒转暗。ASH 在 4.33 秒切换。原片结束后，深色光场往返流动。视频只展示了部分交互，复刻将指纹、菜单和底栏用于场景导航与回放。

浅色模式会追踪原片波峰，沿其法线展开冷暖色边与六道细折射纹。移动高光的位置与光场一起采样，浏览器据此点亮波峰附近已有的星点。想单独观看浅色循环，可打开 `index.html?theme=light#cover` 或 `index.html?theme=light#ash`。

运行页面无需安装依赖。若要从原始 MP4 重新生成纹理，准备 FFmpeg、NumPy、Pillow、SciPy，然后运行 `python tools/sample_reference.py 封面.mp4 ASH.mp4`。脚本接收本地文件路径。仓库中保存的是处理后的美术素材。

## 浏览器验收

可用 Node.js、`playwright-core` 和 Chromium 重跑验收。在这些工具已就绪的环境运行 `node tools/check.cjs`。如使用自选的 Chromium，可用环境变量 `CHROMIUM_EXECUTABLE` 指定可执行文件。附加一个目录参数即可保存对照用截图，例如 `node tools/check.cjs ./screenshots`。

使用支持 `libx264` 的 FFmpeg，可运行 `node tools/record-preview.cjs docs/motion-60fps.mp4 --switch-demo` 重录页首实录。直接运行 `node tools/record-preview.cjs` 则导出 15 FPS WebP，需要 `libwebp_anim` 编码器。性能基准另用真实时钟执行，命令见 [实测说明](docs/motion-performance.md)。

要重录浅色对照，将初版提交 `de41082` 的页面和素材放入另一个目录，再运行 `node tools/record-preview.cjs --compare-light 旧版目录`。两侧浏览器使用同一时钟，先播放封面，再播放 ASH。

测量方式、各时间点的色差及接续状态见 [交接文档](HANDOFF.md)。
