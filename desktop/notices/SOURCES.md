# Windows runtime notices and corresponding source

Keep this directory together with the runtime, the licenses included under runtime/packages (including *.dist-info/licenses), the Python license in runtime and the WebView2 notices at the application root.

OptiScope uses the upstream Windows wheels. The embedded Python search path is configured for this directory and package test directories are omitted. Dependency versions are pinned in [desktop/requirements.txt](https://github.com/GRX666-yy/OptiScope/blob/v1.4.0/desktop/requirements.txt).

* [OR-Tools 9.15](https://github.com/google/or-tools/tree/v9.15), [build dependency versions](https://github.com/google/or-tools/blob/v9.15/cmake/dependencies/CMakeLists.txt) and [upstream patches](https://github.com/google/or-tools/tree/v9.15/cmake/patches). The wheel includes additional libraries, including COIN-OR code. Corresponding code is available from the source trees listed here together with the linked upstream patches.
* [highspy 1.15.1](https://pypi.org/project/highspy/1.15.1/) includes its own MIT license and THIRD_PARTY_NOTICES.md. The HiGHS text in this directory covers the separate OR-Tools dependency.
* [SciPy 1.17.1](https://github.com/scipy/scipy/tree/v1.17.1) and its [vendored sources](https://github.com/scipy/scipy/tree/v1.17.1/subprojects). See its wheel for bundled library notices.
* [Python 3.14.4](https://www.python.org/downloads/release/python-3144/) and [WebView2 SDK](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.2903.40).

## Additional license texts and source repositories

* [Zlib](https://github.com/madler/zlib/tree/v1.3.1) · [license](Zlib.txt)
* [Abseil](https://github.com/abseil/abseil-cpp/tree/20250814.1) · [license](Abseil.txt)
* [Protobuf](https://github.com/protocolbuffers/protobuf/tree/v33.1) · [license](Protobuf.txt)
* [RE2](https://github.com/google/re2/tree/2025-08-12) · [license](RE2.txt)
* [Pybind11](https://github.com/pybind/pybind11/tree/v2.13.6) · [license](Pybind11.txt)
* [HiGHS](https://github.com/ERGO-Code/HiGHS/tree/v1.12.0) · [license](HiGHS.txt)
* [SoPlex](https://github.com/scipopt/soplex/tree/v8.0.0) · [license](SoPlex.txt)
* [SCIP](https://github.com/scipopt/scip/tree/v10.0.0) · [license](SCIP.txt)
* [CoinUtils](https://github.com/Mizux/CoinUtils/tree/cmake/2.11.12) · [license](CoinUtils.txt)
* [Osi](https://github.com/Mizux/Osi/tree/cmake/0.108.11) · [license](Osi.txt)
* [Clp](https://github.com/Mizux/Clp/tree/cmake/1.17.10) · [license](Clp.txt)
* [Cgl](https://github.com/Mizux/Cgl/tree/cmake/0.60.9) · [license](Cgl.txt)
* [Cbc](https://github.com/Mizux/Cbc/tree/cmake/2.10.12) · [license](Cbc.txt)
* [Bzip2](https://gitlab.com/bzip2/bzip2) · [license](Bzip2.txt)
* [Eigen](https://gitlab.com/libeigen/eigen/-/tree/3.4.0) · [license](Eigen.txt)
* [Boost](https://github.com/boostorg/boost/tree/boost-1.87.0) · [license](Boost.txt)
