# OptiScope 微信小程序 · 课题组试用版

手机负责填数据和看图。独立 Python 服务负责排队，调用求解器并返回结果。每次提交都会重新计算。首版采用个人访问码，适合邀请制试用。未发布到微信，未连接公共服务器。

## 本机验证

1. 已有本项目环境时，双击 [Start-Online.cmd](Start-Online.cmd)。新环境建议 Python 3.12，在项目目录执行以下两行，再启动。窗口显示本次随机访问码，关闭后服务停止。
   ```powershell
   python -m venv .venv
   .\.venv\Scripts\python.exe -m pip install -r requirements-online.txt
   ```
2. 在微信开发者工具中导入 [wechat](wechat/) 文件夹。项目内的 touristappid 是占位值，可换为自己的测试 AppID。本机模拟器调试时，在本地设置中暂时选择“不校验合法域名”。本机地址为 `http://127.0.0.1:8787`，只允许开发者工具使用。真机上的 127.0.0.1 指向手机自己。
3. 粘贴访问码并连接。先提交二维整数规划，默认最优值为 20。再选择车辆路径，求解后拖动时间轴。选择 N 皇后，展开“查看或修改模型数据”，输入 `{"n":6}` 后重新提交。需要恢复最近一次任务时，使用同一个码重新连接并点“最近任务”。
4. 原有桌面程序继续使用 8765 端口。不要把 8765 转发到公网。在线服务默认不加载 COPT。

## 真实手机上线前的部署

需要有权管理的微信小程序、用于服务的域名和能运行 Docker Compose 的 Linux 主机。以下配置适用于单机小组试用。请先完成域名、平台及所在地区要求的相关手续。上线前核对小程序隐私说明和数据使用权限。

1. 仅将服务端包解压到主机。将域名指向该主机，允许外部访问 TCP 80、443。内部 8787 无需对外开放。为每人生成一个独立访问码，每次执行以下命令生成一个。
   ```sh
   python3 -c "import secrets; print(secrets.token_urlsafe(32))"
   ```
2. 在服务端包的 deploy 目录创建 .env，填两行。第一行写 `LAB_DOMAIN=你的实际主机名`，不含协议或路径。第二行写 `OPTISCOPE_TOKENS=第一个随机码,第二个随机码`。不要把此文件给客户端。访问码等同于查看、取消该用户任务的权限，单独保管。更换后重建服务，旧任务会清空。
   ```sh
   chmod 600 deploy/.env
   docker compose -f deploy/compose.yaml up -d --build
   docker compose -f deploy/compose.yaml ps
   ```
   Caddy 负责 HTTPS，只有 /v1/ 下的路径会转给服务端。先从外网请求 `https://你的实际主机名/v1/catalog`，无访问码应返回 401。确认 TLS 和鉴权后再接手机。不要把密钥写入网址或日志。
3. 在微信公众平台的“开发管理 → 开发设置 → 服务器域名”添加该 HTTPS 地址为 request 合法域名。参见[腾讯云的小程序域名配置示例](https://cloud.tencent.com/document/product/269/117335)和[微信网络说明](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html)。
4. 将小程序包的 [project.config.json](wechat/project.config.json) 换为正式 AppID，在 [config.js](wechat/miniprogram/config.js) 将 origin 改成 `https://你的实际主机名`，末尾无斜杠，无 /v1。打开合法域名校验，使用微信开发者工具预览，手机分别用 Wi-Fi、移动网络测试连接、求解、取消和重连。确认后再上传、提交审核。小程序代码中无需 AppSecret、许可文件或固定访问码。

## 求解器与数据范围

| 入口 | 可用内容 |
| --- | --- |
| HiGHS | 二维、三维整数规划，生产计划，混合整数规划，多维背包 |
| OR-Tools | 分配、背包、装箱、车间调度、N 皇后、最大流、最小费用流、TSP、CVRP、VRPTW |
| 可选 COPT | 以上算例的 COPT 选项，以及两组显式割平面、Benders 设施选址、下料列生成 |

默认共 14 个算例，开启 COPT 后共 18 个。线性类、背包、分配、装箱、N 皇后可改 JSON 和规模。其余使用内置数据。只接收限定字段，不接收 Python、路径、文件及任意插件名。线性类每个变量依次为名称、类型、下界、上界，每条约束依次为系数、关系符、右端值。系数绝对值最大 100 万。背包价值、重量和容量须为正整数。

COPT 仅在确认授权覆盖目标服务器及使用方式后开启。参见[杉数在线许可说明](https://guide.coap.online/copt/zh-doc/weblicense.html)。自行在服务端按授权方式安全挂载许可证到容器，确保容器用户 10001 可读。在 deploy/.env 增加 `OPTISCOPE_ENABLE_COPT=1` 并重新构建。本机已有相应环境时，可在 PowerShell 中设置 `$env:OPTISCOPE_ENABLE_COPT='1'` 再运行 `.\Start-Online.cmd`。客户端只会显示服务提供的选项。

## 结果含义和运行边界

- HTTP 请求头使用 `Authorization: Bearer <个人访问码>`。GET /v1/catalog 返回可选算例和参数。POST /v1/jobs 接收例如 `{"id":"ip2","engine":"highs","budget_ms":2000}`，返回任务编号。GET /v1/jobs/{id} 查询，DELETE /v1/jobs/{id} 请求取消，GET /v1/jobs 找回最近一次任务。
- 服务每次启动最多同时算 2 个，运行与排队合计最多 8 个。每码最多一个未结束任务，每分钟最多 12 次提交，单次 32 KiB。内存最多保留 256 个任务，结束约 15 分钟后清理。重启会丢失任务。单进程运行，不能直接增加 Uvicorn worker 数量。
- 在线版限时 1 至 60000 毫秒。该值用于支持限时的求解器，OR-Tools 两个专用网络流接口不单独使用限时。服务端总耗时含排队和启动，工作进程看门狗另留 30 秒开销。手机网络和轮询还会增加等待时间。计时分析应区分网络和求解耗时。
- 约每 750 毫秒查询一次。运行中取最近一次事件，结束后最多回放 80 帧。HiGHS 适配器仅返回最终结果。空值显示为横线。“已完成”指任务结束，是否最优应看求解器状态。变量条长表示绝对值。在线版有路线图、排程图、棋盘和变量条，完整分支树及三维交互仍在桌面版。
- 面向不特定用户开放前，建议增加微信登录、短期会话、网关频率限制和独立任务存储。当前测试版适合少量有独立访问码的成员。请只提交获准发到该服务器的数据。

## 开发验证

在源码目录运行 `.\.venv\Scripts\python.exe -B -m unittest test_online`。有 Node.js 18 或更高版本时，运行 `.\.venv\Scripts\python.exe -B check_wechat.py`。后者用本地 HTTP 替代微信网络传输，调用实际页面代码和求解器。设置 `LAB_COPT=1` 还可检查四个扩展算例。执行 `.\.venv\Scripts\python.exe -B package_wechat.py` 会在 release 下生成独立的两个压缩包。
