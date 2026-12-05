# 标记数据结构

`annotations/<asset>.json`：

```json
{
  "asset": "prop.opt.glb",
  "annotations": [
    {
      "id": "a1",
      "text": "叶子边缘太尖，收一点圆角",
      "createdAt": "2026-11-04T16:21:37.981Z",
      "world": [-0.03749, 0.13662, -0.05335],
      "local": [-0.03749, 0.13662, -0.05335],
      "normal": [0.57277, 0.27424, 0.77248],
      "object": "PROP-planter-mesh",
      "material": "Terracotta",
      "faceIndex": 262,
      "triangle": [220, 136, 221],
      "barycentric": [0.23907, 0.04573, 0.7152],
      "uv": null,
      "camera": { "position": [0.88, 0.72, 1.01], "target": [0.0, 0.18, 0.0] },
      "crop": "shots/prop.opt.glb/a1.png"
    }
  ]
}
```

## 字段

`id` 标记编号。服务端分配，删了也不复用。

`text` 用户写的原话，一个字都不要改。

`createdAt` 首次保存的时间。编辑过的标记多一个 `updatedAt`，只改 `text` 时刷新。

`world` 场景世界坐标，单位米，Y 轴朝上。和相机无关，直接对应 glTF 里的位置。

`local` 命中点换算到所属 mesh 的局部坐标。父节点位移改了它也不变。

`normal` 命中面的世界空间法线。判断“这面朝哪”用它，别用 `world` 和模型中心去推。

`object` 三维场景里的 mesh 名。glb 导出后通常是 `<节点名>-mesh`。

`material` 命中三角面所属材质名。改起来往往先看这个。

`faceIndex` 三角面序号，用于定位。

`triangle` 该面的三个顶点索引。

`barycentric` 命中点在三角面内的重心权重，顺序对应 `triangle`。三者和起来等于 1。要在一个重导出、顶点顺序变了的模型上还原同一个点，用 `triangle` 和 `barycentric` 重算，比直接用 `world` 稳。

`uv` 命中点所在的 UV 坐标，模型没有 UV 时为 null。要在贴图上对应位置改，用这个。

`camera` 打点当时的相机位置和目标点。想把视角还原成他看到的那个角度，用这两个值。

`crop` 以标记为中心裁的 260×260 局部截图，十字线标的就是命中像素。它比坐标更能说明“这里”。

## 写入路径

查看页 `POST /api/annotations`，body 需要 `asset` 和 `text`，其余字段由页面填。服务端分配 `id`、落盘 JSON、把 `crop` 的 data URL 写成 png。

删除是 `DELETE /api/annotations?asset=<asset>&id=<id>`，同时删截图。

修改是 `PATCH /api/annotations`，body 需要 `asset`、`id`、`text`。点位、`crop`、`id` 不动，只改写 `text` 和 `updatedAt`。
