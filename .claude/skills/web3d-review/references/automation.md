# 用脚本打标记

给人用的界面你已经看到。这一页写给需要自己驱动界面的 agent。

## 端口与开关

默认端口 4173。换端口用环境变量，不要改脚本：

```bash
WEB3D_PORT=4181 WEB3D_OPEN=0 bash "$HOME/.agents/skills/web3d-review/bin/web3d" view model.glb
```

`WEB3D_OPEN=0` 关掉自动开浏览器。端口被别的进程占着时 `view` 会直接报错并告诉你换端口，不会抛一段 EADDRINUSE 堆栈。

其它环境变量：`WEB3D_ROOT` 换安装目录，`BLENDER_PATH` 指定 Blender 可执行文件。

## 先把视口钉死

画布铺满整个视口，视口像素和页面像素一一对应。**换了窗口尺寸，同一块表面的像素坐标就变了。** 脚本里先固定视口，坐标才有意义：

```
set viewport 1280 800
open http://127.0.0.1:4181/index.html
```

## 等页面真的加载完

不要靠 sleep。页面加载完模型后会写两个标记：

```js
document.body.dataset.ready        // '1'
window.__web3d                     // { ready: true, asset, triangles, marks, mode }
```

轮询第一个就够了。

## 改成新的模型

重新导出覆盖原来的 glb 就行，不用重启服务，也不用重跑 `view`。服务端发现源文件比副本新会自己同步，页面每两秒查一次版本，变了就在原地换模型。相机位置和视场不动，标记也不动。

`window.__web3d.reloads` 记了换过几次，可以拿来断言：

```js
JSON.stringify(window.__web3d)
// {"ready":true,"asset":"planter.glb","triangles":6030,"marks":2,"mode":"annotate","reloads":1}
```

开着 Draco 压缩时（`current.json` 里的 `opt` 非空）例外：压缩文件不会自动重生，改完要重新跑一次 `view`。

## 固定机位

不要模拟拖拽来对齐参考图。用 URL 的 `?view=front|back|left|right|above|below|three_quarter`，或在页面 ready 后调用：

```js
window.__web3d.setView('left')
```

需要与外部渲染严格同机位时用：

```js
window.__web3d.setCamera([eyeX, eyeY, eyeZ], [targetX, targetY, targetZ], fov)
window.__web3d.draw()
```

`setCamera` 会处理 OrbitControls 的待阻尼状态；不需要直接访问它的内部字段。`bounds()` 可读取模型中心和尺寸。

## 打一个标记

一条标记等于一次单击加一次提交。位移超过 4px 算旋转，不算点击；按住多久都算点击，没有时间上限。

```
mouse move <x> <y>
mouse down
mouse up                     # 命中表面才弹输入框
fill #composer-text "<建议原文>"
click #composer-save         # 写入磁盘
```

`<x> <y>` 是视口像素，原点在左上角，不用再算什么画布偏移。

页面默认就是标注模式。如果上一个操作切到了观察模式，先点一下左边的按钮：

```
click #mode-annotate
```

观察模式下点表面什么都不会发生，脚本很容易在这里默默跑空。

## 命中判断和材料确认

输入框打开后，`#composer-coords` 里是这行文本：

```
world -0.03749, 0.13662, -0.05335
face 262 · Terracotta · PROP-planter-mesh
```

第二行有材质名。**保存之前就能确认有没有打偏**，不用先落盘再删。盆沿和土面颜色接近时，靠这个字段判断，别靠肉眼估像素。

这个节点是给脚本看的，用了 `sr-only` 裁到 1×1，人看不到。`textContent` 照常读。

落在背景上什么都没发生。没有提示，没有 console 输出，没有标记。判断是否命中只能读页面状态：

```js
document.getElementById('composer').classList.contains('open')
```

`#composer-coords` 在未命中时保留上一次的值，不要拿它当断言。

## eval 要和 batch 分开

`eval` 只接受表达式，不接受函数字面量。传 `() => ({...})` 会返回一个序列化后的空对象，`success: true`，不报错。

还有一点：把 `eval` 夹在 `batch` 里会让整批命令在后续步骤报 `active page became unverified`。`eval` 单独调用一次，其余动作再用 batch。

```js
JSON.stringify({
  open: document.getElementById('composer').classList.contains('open'),
  coords: document.getElementById('composer-coords').textContent,
  marks: window.__web3d.marks,
})
```

保存是否成功，看 `window.__web3d.marks` 加一。页面不再显示能看到的计数了。

## 先看清场景再点

盲点很容易打在盆沿而不是土面，因为颜色接近。先跑一遍：

```bash
bash "$HOME/.agents/skills/web3d-review/bin/web3d" objects
```

它列出每个 primitive 的材质和面数。注意三个名字后缀：一个 glTF primitive 在 three.js 里会变成一个 mesh，叫 `<节点>-mesh`、`<节点>-mesh_1`、`<节点>-mesh_2`。所以标记里的 `object` 字段只适合定位，**认部件要认 `material`**。

## 截图命令

agent-browser 的 `screenshot` 吃位置参数，不认 `--path`。写成 `screenshot /tmp/x.png`，否则它会回一句 `Element not found: --path`，把人往选择器的方向带。

## 删除与收尾

改一条已存在的标记不要新建一条。页面上点卡片就是重新编辑，脚本直接打接口：

```bash
curl -X PATCH http://127.0.0.1:4181/api/annotations \
  -H 'content-type: application/json' \
  -d '{"asset":"model.glb","id":"a2","text":"新的原话"}'
```

点位、局部截图、`id` 都不变，只改 `text` 和 `updatedAt`。

删除走接口，不要手改 JSON：

```bash
curl -X DELETE "http://127.0.0.1:4181/api/annotations?asset=model.glb&id=a2"
```

评审结束后：

```bash
bash "$HOME/.agents/skills/web3d-review/bin/web3d" stop
```
