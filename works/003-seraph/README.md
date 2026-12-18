# 003 · 六翼 / Seraph

打开 [index.html](index.html) 即可离线播放。点按画面暂停或继续。键盘聚焦后可用空格或回车。开启系统“减少动态效果”时显示第一帧，点按可主动播放。页面隐藏、组件离开视口时停止绘制。

![六翼展开的单帧](docs/poster.webp)

## 嵌入其他页面

复制 [seraph.js](seraph.js) 即可。每个实例独立计时，容器默认是正方形，周期单位为秒。

```html
<script defer src="./seraph.js"></script>
<seraph-loop duration="4.004" style="width:min(100%,600px)"></seraph-loop>
```

脚本加载后可控制进度。属性 `paused` 指定从静止画面开始，`phase` 表示一圈内的位置，超出 0 到 1 的部分会自动折返到对应相位。

```js
const art = document.querySelector('seraph-loop');
art.pause();
art.phase = 0.5;  // 上翼竖起
art.duration = 8;
art.play();
```

## 打包和验证

在当前目录执行 `python3 tools/pack.py`，即可生成独立文件 Seraph.html。运行时只需支持 Canvas 2D 和 Web Components 的现代浏览器。设计依据与偏差见 [复刻笔记](docs/motion.md)。

如需运行绘图和组件测试，使用 Node.js 22 或更新版本，在临时环境安装 `@napi-rs/canvas` 后执行 `node tools/test.cjs Seraph.html`。测试使用模拟的宿主元素和时钟，检查两种尺寸、减少动态效果、暂停、调速、恢复、移除和周期回绕。

浏览器手动检查时，从根目录进入 003，分别用鼠标、触摸和键盘暂停。把窗口从竖屏调整为横屏，检查羽尖完整、画面居中。最后断网打开单文件，观察连续两圈的接缝。
