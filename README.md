<div align="center">

# OptiScope

**在本机观察一个优化模型如何从可行域走到解。**

A local workbench for visualizing optimization models, solver traces and branch-and-bound trees.

[项目主页](https://grx666-yy.github.io/OptiScope/) · [Windows 便携版](https://github.com/GRX666-yy/OptiScope/releases/latest) · [使用手册](GUIDE.md) · [接入求解器](SOLVERS.md) · [问题反馈](https://github.com/GRX666-yy/OptiScope/issues)

</div>

| 二维投影与当前切片 | 三维投影与顶点取值 |
| :---: | :---: |
| [![绿色多边形为投影，紫色虚线为切片](docs/projection-2d.png)](docs/projection-2d.png) | [![三维多面体与所选顶点的可行值](docs/projection-3d.png)](docs/projection-3d.png) |

点击一个分支节点，就能查看这一步新增的限制、松弛解和可行域。换一组坐标轴，可以观察同一个高维模型的不同侧面。OptiScope 把这些操作与求解事件、目标轨迹和变量表放在同一个工作台中，适合课堂演示、模型调试和算法对照实验。

## 快速开始

### Windows 桌面版

1. 在 [Releases](https://github.com/GRX666-yy/OptiScope/releases) 下载 **OptiScope-Windows-x64.zip**。请选这个文件，GitHub 自动生成的 Source code 压缩包只含源码。
2. 完整解压，双击 **OptiScope.exe**。便携版内置 Python、ALP-AWB3、OR-Tools 和 HiGHS。推荐 Windows 10 或 11 x64，运行环境见[桌面版说明](desktop/README.md)。
3. 打开 **整数规划 · 二维分支**，选择一个子节点，再点它的父节点。观察绿色可行域如何变化。这个例子的最优目标值是 **20**。

### 同时观察单纯形法和图解法

点击顶栏「单纯形法」，输入目标函数和约束。按左右方向键，或点击「播放」，逐步观察当前顶点、进基列、出基行和主元。选择「手选主元」尝试其他路径，或切换到对偶单纯形法。拖动二维约束边界，观察可行域、最优解和最终表一起更新。展开「灵敏度分析」查看影子价格及允许区间。[详细步骤与输入规则](GUIDE.md#单纯形法与图解法)

![单纯形法第二步，当前点为 (0, 6)，下一点为 (2, 6)](docs/simplex.png)

### 体验 ALP-AWB3

ALP-AWB3 为作者自研的用于低延迟多维背包优化求解器。

在「算例库」搜索 **ALP-AWB3**，试试 500 件物品、5 维资源、50 ms 限时，或 1000 件物品、5 维资源、200 ms 限时。点击「参数与规模」生成新模型，用「同题对比」查看 ALP-AWB3、OR-Tools CP-SAT 和 HiGHS 的求解结果。两个示例均为随机生成。限时指算法的求解预算，进程启动、校验和绘图也会占用时间。可行解不代表已证明最优。

![ALP-AWB3 公开合成示例的物品选择与五维资源占用](docs/alp-demo.png)

### 一键更新

从 v1.6.0 起，Windows 桌面版和便携版可在新版提醒条或「本机求解」中点击 **一键更新并重启**。程序自动下载正式包、校验并试启动新版。工作台恢复后才会关闭旧窗口。下次仍用原来的 OptiScope.exe 打开。

启动时及运行期间每 5 分钟检查一次 GitHub 正式版，可手动检查或关闭。v1.5.0 及更早版本需要先手动安装本版一次。仅在浏览器运行源码时，请通过 GitHub 更新源码。[配置、回退和空间要求](desktop/README.md#更新和回退)

### 从源码运行

在 Windows PowerShell 中使用 Python 3.14 x64。首次安装依赖需要联网。

```powershell
git clone https://github.com/GRX666-yy/OptiScope.git
cd OptiScope
py -3.14 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r desktop/requirements.txt
.\.venv\Scripts\python.exe -B app.py --open
```

源码可直接运行 18 个基础算例。在 Windows x64 的标准 CPython 3.14 环境中，运行 `.\.venv\Scripts\python.exe desktop/install_alp.py` 可从官方发行包提取并校验 ALP-AWB3 原生模块，重启后可用。已下载 ZIP 时，可将文件路径作为脚本参数供离线安装。

浏览器会打开本地工作台，默认地址为 `http://127.0.0.1:8765/`。再次启动可双击 `Start.cmd`。构建原生窗口和便携包请看[构建与验证](desktop/README.md#构建与验证)。

## 用四个变量理解切片和投影

[打开可交互示例](https://grx666-yy.github.io/OptiScope/#demo) 或下载 [projection-4.json](import-samples/projection-4.json)，在工作台选择 **导入模型**，再选择 `x` 和 `y` 两个坐标轴。

所有变量在 0 和 1 之间，模型有两条约束 $x+y\le w$、$z+w\le 1$。

| 操作 | 可以看到什么 |
| --- | --- |
| 切片 | 固定当前解里的 `z` 和 `w`。若 `w = 0`，可行域只剩原点 |
| 二维投影 | 允许 `z` 和 `w` 变化。得到 $x+y\le 1$ 的三角形，面积为 1/2 |
| 三维投影 | 选择 `x, y, z`。得到 $x+y+z\le 1$ 的四面体，体积为 1/6 |

整数模型显示**连续松弛域**。投影中的点可能无法补全为整数可行解。达到交互计算上限时，界面会标明内近似或提示范围未确定。[算法与显示边界](GUIDE.md#对比切片与投影)

## 模型与视图

| 模型 | 主要视图 | 试试这个操作 |
| --- | --- | --- |
| LP、IP、MILP | 可行域、分支树、系数矩阵 | 换轴、旋转、查看约束余量 |
| 任务分配、背包、装箱、N 皇后 | 成本矩阵、资源条、箱体、棋盘 | 点击物品查看资源占用 |
| 车间调度 | 机器甘特图 | 追踪同一作业经过的机器 |
| 最大流、最小费用流 | 有向网络与弧流量 | 对照流入与流出，查看最小割 |
| TSP、CVRP、VRPTW | 访问顺序、车辆载重、时间窗 | 选中车辆并追踪路线 |
| 割平面、设施选址、一维下料 | 逐轮割、Benders 分解、列生成 | 检查对偶值、上下界与新增列 |

| 作业在机器间的流转 | 车辆路线与载重 |
| :---: | :---: |
| ![选择工序后突出同一作业](docs/schedule.png) | ![按车辆分色的路线和载重](docs/routes.png) |

## 接入自己的模型与求解器

- **导入模型** 支持 JSON、MPS、OR-Tools MPModelProto、线性 MathOpt 和 CP-SAT。LP 文件由 HiGHS 读取。[同一模型的五种格式](import-samples/)可以用来核对导入结果，最优目标值均为 13。
- **接入求解器** 桌面版的「求解器管理」支持检测本机程序、配置命令行、JSON 文件、标准输入输出或 Python 函数。已有程序可以直接配置字段。[查看接入协议](SOLVERS.md)
- **科研实验** Windows 发行包中有 20 个算例。HiGHS 支持显式割平面、Benders 分解和列生成。公开版不需要商业求解器或个人许可证。[求解器范围与许可](SOLVER_POLICY.md)
- **比较实验** 固定算例和种子，设置预热、重复轮数、求解限时和目标阈值。支持导出 SVG、事件 CSV、实验 JSON 和回放文件。

教学树使用工作台指定的分支策略，各节点 LP 由 HiGHS 求解。原生模式只展示求解器实际返回的信息。通用文件缺少业务含义时，可通过变量映射补充机器、任务或网络节点等信息。[支持范围](GUIDE.md#支持范围)

## 开发与验证

```powershell
.\.venv\Scripts\python.exe -B -m unittest test_projection test_solver_hub
```

完整测试需要安装 `requirements-online.txt` 的依赖，运行 `python -B -m unittest discover`。安装 Node.js、Playwright 和 Edge 后，`node check_views.cjs` 可检查交互界面。便携包构建完成后运行 `node check_views.cjs --portable`。

| 文档 | 内容 |
| --- | --- |
| [使用手册](GUIDE.md) | 建模、求解、回放、科研实验与数值限制 |
| [桌面版](desktop/README.md) | Windows 运行环境、编译、打包和自检 |
| [接入指南](SOLVERS.md) | 自定义求解器、变量顺序、回调与事件字段 |
| [微信小程序与独立服务](ONLINE.md) | 可选客户端及服务端的本地调试和部署 |

桌面工作台默认仅监听本机回环地址。请只运行可信的外部求解器。导出的回放可能含完整模型和变量值，分享前请检查文件内容。
