#!/usr/bin/env bash
# rule-sync 승인을 기다리는 Claude 세션을 기록한다.
# 사용자가 blog-progress 승인 카드의 [승인]을 누르면, 기록된 세션마다 "승인 완료"를 보낸다
# (같은 세션이면 프롬프트로, 다른 세션이면 메시지로). 기록은 알림을 보낸 뒤 지운다.
set -euo pipefail
id="${CLAUDE_CODE_SESSION_ID:?Claude Code 세션 안에서 실행하세요}"
dir="$HOME/.local/state/blog-progress"
mkdir -p "$dir"
printf '{"sessionId":"%s","at":%s}\n' "$id" "$(date +%s)" >>"$dir/approval-waiters.jsonl"
echo "승인 대기 등록: $id — 승인 카드에서 [승인]을 누르면 이 세션에 알립니다"
