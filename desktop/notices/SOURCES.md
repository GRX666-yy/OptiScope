# Windows runtime notices and corresponding source

Keep this directory together with the runtime, the licenses included under runtime/packages (including *.dist-info/licenses), the Python license in runtime and the WebView2 notices at the application root.

OptiScope uses the upstream Windows wheels. The embedded Python search path is configured for this directory and package test directories are omitted. Dependency versions are pinned in [desktop/requirements.txt](https://github.com/GRX666-yy/OptiScope/blob/v1.6.0/desktop/requirements.txt).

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

## Additional source and attribution information

* The source for the COIN-OR components (Cbc, Cgl, Clp, Osi and CoinUtils) is available under EPL-2.0 at the versioned repository links above. The Eigen source is available under MPL-2.0 at the linked Eigen tree. For build-time changes made by OR-Tools, obtain the [corresponding patches](https://github.com/google/or-tools/tree/v9.15/cmake/patches) and [build instructions](https://github.com/google/or-tools/blob/v9.15/cmake/dependencies/CMakeLists.txt) together with those trees. OptiScope has not changed the solver libraries in the wheels. The EPL and MPL notices apply to the covered components.
* [HiGHS in SciPy](https://github.com/scipy/HiGHS/tree/4f96ee8f40b2d3a46e00d6137d5eb31044680776) · [license](HiGHS-SciPy.txt).
* [HiGHS 1.15.1 bundled components](https://github.com/ERGO-Code/HiGHS/tree/v1.15.1/extern) · [AMD](HiGHS-amd.txt), [METIS](HiGHS-metis.txt), [pdqsort](HiGHS-pdqsort.txt), [RCM](HiGHS-rcm.txt), [zstr](HiGHS-zstr.txt). The Apache 2.0 text is included in SCIP.txt.
* [Cython 3.3.2](https://github.com/cython/cython/tree/3.3.2) · [license](Cython.txt). Used to compile the author's Windows extension. The compiler is not packaged.
* The ALP-AWB3 binary is provided by the author for local use with OptiScope. The third-party licenses in this directory do not apply to the author's own implementation.
