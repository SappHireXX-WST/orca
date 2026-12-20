#!/usr/bin/env bash
set -euo pipefail

# 一键将自定义分支 rebase 到官方 stablyai/orca 最新 Release（或指定 tag），并可选推送到个人 Fork。
# 用法：
#   ./custom-scripts/sync-upstream.sh              # 自动同步到官方最新 tag
#   ./custom-scripts/sync-upstream.sh v1.4.320     # 同步到指定 tag

REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_DIR"

if [ -n "$(git status --porcelain)" ]; then
  echo "当前工作区有未提交改动，请先提交或暂存后再同步上游。"
  exit 1
fi

TARGET_TAG="${1:-}"
if [ -z "$TARGET_TAG" ]; then
  echo "正在查询 stablyai/orca 最新官方版本..."
  TARGET_TAG="$(curl -fsSL https://api.github.com/repos/stablyai/orca/releases/latest | python3 -c 'import json,sys; print(json.load(sys.stdin)["tag_name"])')"
fi

echo "目标官方版本：$TARGET_TAG"
git fetch --depth 1 upstream "refs/tags/${TARGET_TAG}:refs/tags/${TARGET_TAG}"

CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
echo "正在将当前分支 ${CURRENT_BRANCH} 变基（rebase）到 ${TARGET_TAG}..."
git rebase "$TARGET_TAG"

echo "同步完成！当前基线：${TARGET_TAG}"
echo "接下来可执行："
echo "  pnpm install --frozen-lockfile"
echo "  pnpm run typecheck"
echo "  pnpm run dev          # 开发模式启动"
echo "  pnpm run build:mac    # 打包本地 macOS 应用（输出在 dist/，不覆盖官方 /Applications/Orca.app）"
echo "  git push --force-with-lease origin ${CURRENT_BRANCH}"
