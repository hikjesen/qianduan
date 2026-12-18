# 前端作品集

[本地展览首页](index.html) · [开发约定](AGENTS.md)

每件作品都是独立的前端项目。下载或克隆仓库后，直接在浏览器打开根目录的 `index.html`，即可从目录进入任一作品。当前三件作品均可离线运行。GitHub 文件页用于看源码，点下方实录可以查看动效。

| 编号 | 作品 | 视觉与交互 | 入口 |
| --- | --- | --- | --- |
| 001 | [∞ / ASH](works/001-ash/) | 指纹转场、扫描线撕裂、虹彩光场 | [黑白实录](works/001-ash/docs/motion-60fps.mp4) · [暮霞实录](works/001-ash/docs/dusk-motion.mp4) · [交接记录](works/001-ash/HANDOFF.md) |
| 002 | [万目 / Myriad Eyes](works/002-myriad-eyes/) | 黑白排线、眨眼群像、本地图片制版 | [双幅实录](works/002-myriad-eyes/docs/two-prints.mp4) · [创作手记](works/002-myriad-eyes/notes.html) · [独立示例](works/002-myriad-eyes/starter.html) |
| 003 | [六翼 / Seraph](works/003-seraph/) | 六翼错相扇动、八芒星开合、点按暂停 | [动画入口](works/003-seraph/index.html) · [组件源码](works/003-seraph/seraph.js) · [复用说明](works/003-seraph/README.md) |

<p>
  <a href="works/001-ash/"><img src="works/001-ash/docs/motion-poster.webp" width="45%" alt="ASH 封面和虹彩光场"></a>
  <a href="works/002-myriad-eyes/"><img src="works/002-myriad-eyes/assets/figure.webp" width="24.5%" alt="万目"></a>
  <a href="works/002-myriad-eyes/starter.html"><img src="works/002-myriad-eyes/docs/valley.webp" width="24.5%" alt="独立山景"></a>
</p>

## 使用与复用

- **预览**　也可以在根目录运行 `py -m http.server 8000 --bind 127.0.0.1`，访问 [本地目录页](http://127.0.0.1:8000/)。macOS 和 Linux 可用 `python3` 代替 `py`。
- **单独使用**　复制对应的 `works/编号-名称/` 目录即可。暮霞沿用 ASH 的渲染器，在 `001-ash/dusk.html` 打开。万目的程序化山景只需 `starter.html`、`press.js` 和 `landscape.js`。
- **旧链接**　根目录的 `dusk.html` 以及带 `#cover`、`#ash`、`?theme=`、`?t=` 等场景参数的旧地址会转入 001。普通根地址展示作品目录。

## 继续开发

`main` 收录完成的作品。新作品从最新主线开短期分支，例如 `work-004`。多个对话同时开发时，各自使用独立的 Git worktree。完成后合回主线，作品目录长期保留。

每件作品的运行环境、素材、验收工具和复现步骤都留在自己的目录中。验收步骤分别见 [ASH](works/001-ash/README.md)、[万目](works/002-myriad-eyes/README.md) 和 [六翼](works/003-seraph/README.md)。

最初的 ASH 仓库历史保留在主线上。需要对照归档前的完整版本时，可查看 [014b7f4](https://github.com/hikjesen/qianduan/tree/014b7f4)。
