---
name: web3d-review
description: 把 .blend 或 glb 变成可拖拽的本地网页，并让用户在 3D 表面打标记、写建议，标记的精确坐标和局部截图回读到文件供你读取。当用户说“把这个模型给我看看”“预览一下这个资产”“我在模型上标了几个点”“看看我标的建议”“这个 3D 哪里要改”时使用。也用于把渲染结果交给非技术同事做定点评审。不适合纯渲染出图、动画预览或批量资产处理。
---

# 3D 定点评审

一条命令把模型变成网页，用户在上面转、点、写，你读回坐标和原话。

## 流程

1. 装进当前项目（幂等，重复跑只会刷新查看页）：

```bash
bash "$HOME/.agents/skills/web3d-review/bin/web3d" init
```

完成标志：项目下出现 `.web3d/`，里面有 `public/`、`annotations/`、`server.mjs`。

2. 打开模型。传 `.blend` 会自动 headless 导出 glb，传 `.glb` 直接复制；有本地 gltf-transform 时顺手压一遍：

```bash
bash "$HOME/.agents/skills/web3d-review/bin/web3d" view path/to/model.blend
```

同时给了 `.blend` 和 `.glb` 时优先用 `.glb`，省一次导出。两者导出后同名（都是 `<名字>.glb`），标记也跟着这份名字走，换输入格式不会丢标记。

端口默认 4173，被占用就换：`WEB3D_PORT=4180`。不想让它自动开浏览器加 `WEB3D_OPEN=0`。

完成标志：终端打印 `viewer: http://127.0.0.1:4173/index.html`，浏览器打开后模型入画、屏幕中央的「载入中」消失。把 URL 原样告诉用户。

页面右上角两个按钮切模式：左边是标注，拖动旋转加点击打点；右边是观察，只能拖动旋转，点了不会新建标注。任何模式下都能点开已有标注。双击画布复位视角。

需要稳定机位时用 `?view=front|back|left|right|above|below|three_quarter`，例如 `http://127.0.0.1:4173/index.html?view=left`。页面加载后也可在控制台调用 `window.__web3d.setView('above')`。鸟类资产会从 `fam|bill|…` 材质确定头朝方向，不受模型偏航影响；其他模型使用标准 glTF 坐标。需要精确坐标时仍可用 `setCamera(eye, target, fov)`，可选第四参数 `up` 指定相机上方。

3. 用户要你代劳打点，或要先弄清场景里有哪些部件时，列一遍：

```bash
bash "$HOME/.agents/skills/web3d-review/bin/web3d" objects
```

输出每个 mesh 的材质和面数。知道材质名再去点，才分得清盆沿和土面。

4. 等用户标注。这期间不要猜他要说什么。

5. 读标记：

```bash
bash "$HOME/.agents/skills/web3d-review/bin/web3d" marks
```

完成标志：输出里每条标记都有 `建议`、`world`、`法线`、`对象`、`面`、`截图`。

6. 按标记改动模型。**每一条都要打开对应的 `截图` 看**，坐标只说明位置，截图才说明他说的是哪块表面。改完重新导出同名的 glb，页面两秒内自己换成新模型，相机停在用户原来的角度，标记也还在原位——不用重启服务，也不要让用户重新滚一遍。

自己用脚本驱动界面打点时，先读 `references/automation.md`。那里写了端口开关、点击阈值、DOM 断言和打空时的表现。

## 手绘风格资产

带色素分区的模型（材质名形如 `fam|blue|6BB4CE|356F87|1B4A54`）会自动走手绘管线，不需要额外参数：

- **三档硬色阶**：材质名里带亮/中/暗三个色，着色器按 N·L 选一档，不是把一个颜色乘系数
- **主光跟相机**：光位按相机重建，任何角度都能看到三档
- **描边**：取深度纹理做边缘检测，色 `#3A2A1E`
- **Kuwahara + 干笔**：一个自建后处理 pass，笔触贴图放 `public/textures/brush.png`

主光角度、档位阈值、描边宽度和强度都在 `public/index.html` 顶部的常量里。陪看的成品图放 `public/renders/`，页面左下角自动列出来。

### 性能

按需渲染：相机不动、没有换模型、没有新增标注时完全不重绘。评审盯着画面看的那几分钟，GPU 是闲的。拖动时有阻尼，靠 `controls` 的 `change` 事件续帧。

三档画质，URL 加 `?q=high|medium|low` 可强制。自动判档不看绝对毫秒，看每个降级动作能省多少：

| 档 | 法线层 | DPR 上限 | 内部折痕 |
| --- | --- | --- | --- |
| high | 有 | 2 | 0.85 |
| medium | 无 | 1.5 | 0.55 |
| low | 无 | 1 | 关 |

法线层要整场景再画一遍，实测只占 1–17% 帧时，几乎免费，所以默认永远留折痕。**分辨率不自动降**：dpr 2 的屏上砍到 1，画布被浏览器放大回 2 倍显示，整幅糊一层，看起来像模型变差了。慢机器要么显式 `?q=low`，要么**降抽稀比**——0.5 → 0.15 少 3.3 倍三角面，像素差异只有 0.4%。

`window.__web3d.bench(n)` 返回单帧毫秒数（用 `readPixels` 强制排空，`gl.finish()` 在 Metal 上不阻塞会给出假数）。`window.__web3d.applyQuality('low')` 可运行时切档。

## 读写规则

- `annotations/<asset>.json` 是唯一事实来源。要改内容走 `DELETE /api/annotations?asset=&id=` 重新打点，不要手改 JSON。
- 模型重导出后 `world` 可能微移，`local` 加 `triangle` 加 `barycentric` 才是同一表面点的稳定描述。要精确复现就用这三项。**但如果这次改动重建了那块表面的拓扑**（细分、重画、重新布线），`triangle` 和 `barycentric` 就指向别的三角��了，只剩 `world` 和 `local` 可用。标记本身按 `world` 定位，表面挪了几个毫米它就会浮起或陷进去，改完自己看一眼截图再交付。
- 一个资产一份 JSON，文件名跟着 glb 走。换模型等于换一份标记，这是有意的。
- 用户说“删掉第 2 个”时，按 `id` 删，不要按序号推断，序号会随删除变化。

字段含义见 `references/annotation-schema.md`。

## 收尾

评审结束跑 `web3d stop`，别让 4173 一直占着。用户还要继续看就留着。
