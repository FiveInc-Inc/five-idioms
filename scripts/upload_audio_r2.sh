#!/usr/bin/env bash
# 五分典 FiveIdioms — 上傳預錄台灣中文神經語音至獨立 Cloudflare R2 Bucket (five-idioms-audio)
#
# 使用範例：
#   bash scripts/upload_audio_r2.sh /tmp/fiveidioms_audio five-idioms-audio

set -euo pipefail

AUDIO_DIR="${1:-/tmp/fiveidioms_audio}"
BUCKET="${2:-five-idioms-audio}"

if [ ! -d "$AUDIO_DIR" ]; then
  echo "找不到音檔目錄：$AUDIO_DIR" >&2
  exit 1
fi

echo "開始上傳音檔至獨立 R2 Bucket：$BUCKET（來源：$AUDIO_DIR）"

find "$AUDIO_DIR" -type f \( -name "*.mp3" -o -name "manifest.json" \) | sort | while read -r filepath; do
  rel="${filepath#$AUDIO_DIR/}"
  if [[ "$rel" == "manifest.json" ]]; then
    ctype="application/json; charset=utf-8"
    cc="public, max-age=3600"
  else
    ctype="audio/mpeg"
    cc="public, max-age=31536000, immutable"
  fi
  npx wrangler r2 object put "$BUCKET/$rel" \
    --file "$filepath" \
    --content-type "$ctype" \
    --cache-control "$cc" \
    --remote
done

echo "✅ 上傳完成！"
