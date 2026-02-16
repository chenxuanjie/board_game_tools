#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "${ROOT_DIR}"

JOBS="${JOBS:-}"
if [[ -z "${JOBS}" ]]; then
  JOBS="$(command -v nproc >/dev/null 2>&1 && nproc || echo 4)"
fi

BUILD_TYPE="${BUILD_TYPE:-Release}"

echo "==> 项目根目录：${ROOT_DIR}"
echo "==> 构建类型：${BUILD_TYPE}"
echo "==> 并行线程数：${JOBS}"

mkdir -p "${ROOT_DIR}/build"
cd "${ROOT_DIR}/build"

# 关键参数：-DCMAKE_RUNTIME_OUTPUT_DIRECTORY=..
# 含义：把生成的可执行文件放在上一级目录（即项目根目录，build.sh 同级）
cmake -DCMAKE_BUILD_TYPE="${BUILD_TYPE}" -DCMAKE_RUNTIME_OUTPUT_DIRECTORY=.. ..

cmake --build . -j "${JOBS}"

echo "✅ 构建成功！"
