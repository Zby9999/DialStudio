# Dialstudio

在页面旁边调节设计参数的工作台，从 DialKit 2.3.0 硬分叉而来。人拖动控件，agent 用命令改值，两者改的是同一份数据。

## Language

### 调节的对象

**Studio**:
一组放在一起比较的作品。其中的作品可以各是独立的小项目。单个项目没有 Studio，只有一个默认作品。
_Avoid_: Lab、工作区、项目集、画廊

**作品**:
一件被有意做出来、可以和其他作品并排比较的东西：一个页面地址加上自己的一套当前值，有自己的 Subject。两个作品可以是完全不同的小项目，也可以是同一份代码换了一套值。
_Avoid_: Version、变体、preset、方案、小项目、标签页

**Subject**:
画面上一个被独立调节的事物，例如海报的标题、背景、粒子。界面上呈现为侧栏左侧的一个首字母按钮（大分组）。
_Avoid_: 面板、panel、项目、大分组（大分组只是它的样子）

**Section**:
一个 Subject 内的一个调节方向，例如位置、颜色、动效。只有一层，不嵌套。
_Avoid_: folder、小分组、子分组

**控件**:
Section 里调节单个值（或一对值）的一行。
_Avoid_: 参数项、dial、选项

**成对控件**:
一行里并排调两个数值的控件，例如左右间距，或位置的 X、Y（各自的范围可以不同）。两个值各有自己的键名，组件直接取（`hero.padLeft`、`hero.padRight`），各有显示出来的名字（**值名**）。可以声明一把**锁**：锁定时两个值相等，锁的状态作为一个值存在成对控件自己的键名下（`hero.padding`），随当前值留存。不声明锁就没有锁按钮；有锁的成对控件两个值共用一个范围。在 Section 里占一个位置。它取代上游的二维拖拽控件 pad（pad 的移除见 #56）。
_Avoid_: 双滑杆、联动滑杆、pad、二维拖拽

**值名**:
成对控件里每个值显示出来的名字，画在它自己的短轨道里，长度上限比标签短。
_Avoid_: 子标签、part

**归档**:
Subject 的一种状态：它的值照常生效，但不出现在侧栏里，可以恢复。
_Avoid_: 关掉、隐藏、删除

### 名字

**键名 (Key)**:
控件或 Subject 的稳定英文标识，不显示给人看，改标签时它不变。
_Avoid_: id、名字

**标签 (Label)**:
The name shown in the interface, with a limit on how wide it is drawn. A Subject's label is English only (printable ASCII: letters, digits, spaces and keyboard punctuation), since the initials bar shows its first letter; every other label (a control's, a Section's, an option's, a value name) is Chinese by default.
_Avoid_: 名字、标题

**提示 (Hint)**:
对一个控件的补充说明，悬停时才显示。说明写在这里，不写进标签。
_Avoid_: 描述、备注

### 值

**默认值**:
作者为一个控件声明的值，是回撤的目标。agent 平时不改它。
_Avoid_: 初始值、基准值

**停顿**:
拖动滑杆经过默认值时，值在一小段指针行程内停在默认值上，越过后继续跟手。只属于拖动，键盘和输入数值没有。
_Avoid_: 吸附、磁吸、snap

**reset 按钮**:
没有轨道的控件在当前值不等于默认值时出现的按钮，点击回到默认值。等于默认值时不出现。
_Avoid_: 重置全部、恢复按钮

**当前值**:
一个控件此刻生效的值。每次改动都自动留存，不需要保存也不会丢。
_Avoid_: 已存值、persist 值

**退役值 (Retired value)**:
A tuned current value whose control left the code, kept under `retired` in the Subject's file with the default and declaration it had. It applies to nothing and is not shown in the sidebar; when the code declares a control of that key and type again, it becomes the current value again. An untouched value is not kept. Only `dialstudio discard` deletes one, so removing a control from the code never loses what was tuned.
_Avoid_: 留存值（留存 means a current value being kept）、已删除的值、回收站、归档（归档 is for Subjects）

**保存**:
把当前值定为新的默认值的显式操作，只在用户明确要求时发生。
_Avoid_: 提升为默认、固定下来、写回、烘焙

**颜色 token**:
页面根元素上值为颜色的 CSS 变量（如 `--brand`），颜色控件可以直接选它。选中后当前值是对它的**引用** `var(--brand)`，不是色值，token 的色值变了，用它的地方跟着变。Dialstudio 自己的 `--dial-*` 变量不算。
_Avoid_: 色板、调色板、主题色、颜色变量（变量不一定是颜色）

**Seed 变体**:
同一个作品只换 seed 得到的结果。不保存，只记住选中的 seed。
_Avoid_: 变体、作品

### 界面

**工作台**:
Dialstudio 包在页面外面的整个界面，由侧栏、舞台和舞台底部区域组成。
_Avoid_: Studio（Studio 特指一组作品）、面板、外壳

**标题栏**:
The row at the top of the sidebar (or of the floating panel when the page is opened directly) with the shown Subject's title and the toolbar buttons. It stays put when another Subject is chosen; the workbench's own replay button sits there for a page with replay only.
_Avoid_: header, 顶栏, 工具栏 (the toolbar is only the buttons in it)

**舞台 (Stage)**:
The area that shows the content being tuned, opposite the sidebar; it is the page's viewport. A page made for a fixed aspect (a 3:4 poster) declares it, and the stage keeps that aspect, centred, with the surround colour around it (#18). The aspect is the page's, not a Subject's value.
_Avoid_: 画布、预览区、主界面

**Multiview**:
把一个 Studio 里所有作品的封面摆在一张可平移缩放的画布上比较的模式。封面自动排列，不能手动摆放。层级在 Variants 之上。
_Avoid_: 画廊、标签栏

**Variants**:
在舞台底部用一条可滑动的轨道快速浏览当前作品的 Seed 变体的模式。
_Avoid_: 幻灯片、filmstrip

**封面**:
代表一个作品或一个 Seed 变体的缩略画面。
_Avoid_: 缩略图、截图

**播放条**:
The component at the bottom of the stage that plays, pauses, replays and shows progress. It appears only when the page has a clock (renders by time). A page with replay only has no play bar: replay is a button the workbench puts in its title bar (the sidebar row with the shown Subject's title and the toolbar; the floating panel's title bar when the page is opened directly), and a finished change in a Transition control replays once by itself. Playback lives only in these two places; playback buttons an agent declares itself are always refused.
_Avoid_: 时间轴（时间轴特指带轨道的完整形态）、进度条、播放按钮
