#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

cd "$PROJECT_DIR"

QSHELL="${QSHELL:-$HOME/Downloads/qshell}"
upload_lists="$(mktemp -d)"
trap 'rm -rf "$upload_lists"' EXIT

upload() {
  "$QSHELL" qupload2 --src-dir="$PROJECT_DIR/dist" --bucket=peter-blog \
    --overwrite --check-exists --check-hash --thread-count 5 \
    --failure-list "$upload_lists/failed" "$@"
  if [[ -s "$upload_lists/failed" ]]; then
    cat "$upload_lists/failed" >&2
    return 1
  fi
}

echo "==> Building..."
rm -rf ./dist
PUBLIC_SENTRY_RELEASE="${PUBLIC_SENTRY_RELEASE:-$(git rev-parse HEAD)}" pnpm build

# 注意：不要在此改写资源路径为 cdn.peterchen97.cn。
# 站点资源（/_astro、/assets）都在 peter-blog bucket，由 blog.peterchen97.cn 服务；
# cdn.peterchen97.cn 绑定的是另一个 bucket（self-peter-chen），改写会导致图片 404。
# 历史上 replace-cdn.sh 曾因此被移除（commit 8e7728d），此处保持相对路径。

# 增量发布：和 bucket 里上次发布的清单（_deploy/manifest.json）比对，只上传、只设缓存头、
# 只刷新内容变了的文件。读不到清单或 DEPLOY_FULL=1 时退回全量比对（qupload2 逐个查重）。
echo "==> Planning..."
"$QSHELL" dircache dist -o "$upload_lists/all"
node scripts/deploy-plan.mjs "$QSHELL" "$upload_lists"

echo "==> Uploading assets before HTML..."
if [[ -s "$upload_lists/assets" ]]; then
  upload --file-list "$upload_lists/assets"
  node scripts/qiniu-cache.mjs "$QSHELL" assets "$upload_lists/asset-keys"
fi

echo "==> Uploading HTML..."
if [[ -s "$upload_lists/html" ]]; then
  upload --file-list "$upload_lists/html"
  node scripts/qiniu-cache.mjs "$QSHELL" html "$upload_lists/html-keys"
fi

# 七牛源站对不存在的 key 返回 bucket 里的 errno-404（状态码 404）；没有它会 302 到 /404.html（200，软 404）。
# 全站共享：博客、/twnkle/、/beatlock/ 的未知路径都走这里（CARM-806）。
if grep -qx '404.html' "$upload_lists/html-keys"; then
  echo "==> Uploading errno-404..."
  "$QSHELL" fput peter-blog errno-404 dist/404.html --mimetype text/html --overwrite
fi

# CDN 刷新失败（常见是每日额度用完，400034）时文件已经传完，照样保存清单，最后再以失败退出
refresh_failed=0
if [[ -s "$upload_lists/refresh" ]]; then
  echo "==> Refreshing changed HTML and directory URLs ($(wc -l < "$upload_lists/refresh" | tr -d ' '))..."
  "$QSHELL" cdnrefresh -i "$upload_lists/refresh" || refresh_failed=1
fi

# 清单最后才写：上传中途失败时，下次会重新比对这些文件
echo "==> Saving deploy manifest..."
"$QSHELL" fput peter-blog _deploy/manifest.json "$upload_lists/manifest.json" --mimetype application/json --overwrite

if [[ "$refresh_failed" == 1 ]]; then
  echo "!! 文件已上传，但 CDN 刷新失败：HTML 设了 no-cache，一般几分钟内生效；急的话明天额度恢复后重跑" >&2
  exit 1
fi
echo "==> Deploy complete!"
