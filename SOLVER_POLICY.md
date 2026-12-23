# OptiScope 公开版的求解器范围

Windows v1.5.0 内置 ALP-AWB3、HiGHS 和 OR-Tools。20 个算例在本机即可求解，包括显式割平面、Benders 分解和列生成。使用这些功能无需填写商业许可。GitHub Pages 仅提供静态演示，不接收模型。

| 使用方式 | 可以调用的组件 |
| --- | --- |
| 桌面与便携 | ALP-AWB3（Windows x64 原生模块）、HiGHS（highspy、SciPy 接口）和 OR-Tools（CP-SAT、Graph、Routing 等） |
| 本机外接 | 预设支持用户自行安装的 HiGHS、CBC 等。保留可信自研程序接口。运行者需核对外接程序的授权与数据去向。 |
| 自行部署的在线服务 | 只允许内置算例规定的求解器，不读取桌面插件或许可配置。部署者仍需配置访问控制和资源限制。 |

## ALP-AWB3 的范围

ALP-AWB3 为作者自研的用于低延迟多维背包优化求解器。

作者随 OptiScope Windows 发行包提供原生模块供用户在本机运行。模块以二进制形式提供，权利归原权利人。仓库中的适配接口和第三方开源许可不授予该模块的独立再分发权。两个展示模型由固定随机种子生成。在线服务仍限 18 个基础算例，不加载此模块。

## 为什么移除商业预设

[杉数的许可分类](https://guide.coap.online/copt/zh-doc/intro.html)区分个人、服务器、浮动及集群授权。个人许可仅供单人使用。[Gurobi 学术 WLS 规则](https://support.gurobi.com/hc/en-us/articles/34672988479633-What-are-the-restrictions-on-using-an-academic-WLS-license)限制使用者及密钥共享。我们没有确认覆盖公开分发或对外代算的专门授权，因此公开版不打包、自动搜索或预设调用这两个产品。旧版服务开关也不会启用它们。具体使用权以使用者与厂商签订的协议为准。

## 第三方组件的再分发

[HiGHS](https://github.com/ERGO-Code/HiGHS/blob/master/LICENSE.txt) 采用 MIT 许可，[OR-Tools](https://github.com/google/or-tools/blob/v9.15/LICENSE) 采用 Apache 2.0，[SciPy](https://github.com/scipy/scipy/blob/v1.17.1/LICENSE.txt) 采用 BSD 许可。各组件均保留自己的许可。再分发时请保留版权、许可、免责声明及相关通知，遵守对应的修改说明和源码提供义务。替换版本或重新打包时须复核依赖，尤其是二进制中链接的库。

OR-Tools 的二进制依赖还包括 [SCIP](https://github.com/scipopt/scip/blob/v10.0.0/LICENSE)、[SoPlex](https://github.com/scipopt/soplex/blob/v8.0.0/LICENSE) 和 COIN-OR 组件。请同时查阅 [CBC 等的 EPL 2.0](https://github.com/Mizux/Cbc/blob/cmake/2.10.12/LICENSE) 及对应源码。MathOpt 的 Gurobi、Xpress 参数格式定义来自 OR-Tools，包内没有这两款商业求解器的执行库或授权文件。

Windows 包的 notices/SOURCES.md 列出更多上游来源，runtime/packages 下保留各发行包附带的声明。源码仓库可查看[第三方组件清单](https://github.com/GRX666-yy/OptiScope/blob/main/desktop/notices/SOURCES.md)。
