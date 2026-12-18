#!/bin/bash
# 發佈到線上版 https://textbookforwork.github.io/textbook-editor/
# 先建置與測試，過了才把這個資料夾同步進部署用的 clone、推上 textbookforwork/textbook-editor，
# 再等 GitHub Pages 發佈完、確認線上是這一版。用法：npm run deploy -- "這次改了什麼"
set -euo pipefail

SRC="$(cd "$(dirname "$0")/.." && pwd)"
CLONE="$HOME/.cache/textbook-editor-deploy"
REPO="textbookforwork/textbook-editor"
MSG="${1:-更新編輯器}"

cd "$SRC"
# 先自己刪掉 dist：Vite 打包前清空 dist 的那一步在 Windows 上會讓 node 當掉（0xC0000409），
# 沒有錯誤訊息、結束碼 127。dist 不存在時打包正常（2026-12-18 查到）
rm -rf dist
npm run build >/dev/null
npm test >/dev/null

if [ ! -d "$CLONE/.git" ]; then
  mkdir -p "$(dirname "$CLONE")"
  git clone -q "https://github.com/$REPO.git" "$CLONE"
fi
cd "$CLONE"
git fetch -q origin
git reset -q --hard origin/main

# 師生同步搬來的真實出版社封面沒有用到，線上 repo 是公開的，不上傳（2026-11-11）
# .playwright-mcp 是瀏覽器測試留下的截圖與紀錄：它靠自己資料夾裡的 .gitignore 擋，但 .gitignore 本身被排除了，要整個資料夾排掉
if command -v rsync >/dev/null; then
  rsync -a --delete --exclude=node_modules --exclude=dist --exclude=.git --exclude=.github --exclude=.playwright-mcp \
    --exclude=.gitignore --exclude=.DS_Store \
    --exclude='public/assets/covers/english-6.jpg' --exclude='public/assets/covers/guowen-2b.jpg' \
    --exclude='public/assets/covers/guoyu-6b.jpg' --exclude='public/assets/covers/math-2b.jpg' \
    --exclude='public/assets/covers/science-5b.jpg' --exclude='public/assets/covers/social-5b.jpg' \
    "$SRC/" "$CLONE/"
else
  # Windows 的 Git Bash 沒有 rsync：改用 robocopy 鏡像，排除的東西同上（排除的資料夾在目的地也不會被刪）
  rc=0
  MSYS_NO_PATHCONV=1 robocopy "$(cygpath -w "$SRC")" "$(cygpath -w "$CLONE")" /MIR \
    /XD node_modules dist .git .github .playwright-mcp \
    /XF .gitignore .DS_Store english-6.jpg guowen-2b.jpg guoyu-6b.jpg math-2b.jpg science-5b.jpg social-5b.jpg \
    /NFL /NDL /NJH /NJS /NP >/dev/null || rc=$?
  # robocopy 的結束碼 0～7 都是成功（有沒有複製、有沒有刪），8 以上才是失敗
  if [ "$rc" -ge 8 ]; then
    echo "robocopy 同步失敗（結束碼 ${rc}）" >&2
    exit 1
  fi
fi
git add -A
if git diff --cached --quiet; then
  echo "線上版已經是最新，沒有東西要推"
  exit 0
fi
git commit -q -m "$MSG

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
SHA=$(git rev-parse --short HEAD)

# 線上 repo 屬於 textbookforwork 帳號；推完切回原本的帳號
PREV=$(gh api user --jq .login)
gh auth switch -u textbookforwork >/dev/null
# 切回帳號不能蓋掉腳本本身的結束碼（逾時要以 1 結束）
trap 'rc=$?; gh auth switch -u "${PREV}" >/dev/null || true; exit $rc' EXIT
git -c http.postBuffer=524288000 -c credential.helper= -c credential.helper='!gh auth git-credential' \
  push -q origin main

# GitHub Actions 建置完會在 gh-pages 留一筆「發佈網站 <sha>」
for _ in $(seq 1 60); do
  if gh api "repos/$REPO/commits?sha=gh-pages" --jq '.[0].commit.message' | grep -q "$SHA"; then
    echo "已上線：${SHA} ${MSG}"
    exit 0
  fi
  sleep 10
done
# 變數一律加大括號：bash 3.2 會把緊接在後的全形字（例：「）」）當成變數名的一部分，變成 unbound variable
echo "部署逾時：已推上 ${REPO}（${SHA}），但十分鐘內沒看到 GitHub Pages 發佈完成。" >&2
echo "請到 https://github.com/${REPO}/actions 看建置結果，失敗（例如 500）就重跑那一次。" >&2
exit 1
