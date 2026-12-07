#!/usr/bin/env bash
# PreToolUse(Bash, Edit, Write, NotebookEdit) hook
# 승인 도장과 피드백 원장은 사용자만 바꿀 수 있다. Claude가 승인(approve.sh)을 실행하거나,
# 원장, 처리 결과, 도장 파일을 직접 읽고 쓰는 것을 막는다(처리 결과는 feedback.py resolve로만 붙인다).
# 예외: 사용자가 승인 메시지를 보낸 뒤 Claude가 실행하는 메시지 기반 승인. 다른 명령과 이어 붙이지 못하도록
# 명령 전체가 정확히 일치할 때만 허용하고, 승인 조건은 feedback.py가 원장으로 확인한다.
input=$(cat)
tool=$(printf '%s' "$input" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d.get("tool_name",""))')
if [ "$tool" = "Bash" ]; then
  target=$(printf '%s' "$input" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d.get("tool_input",{}).get("command","").strip())')
  if [ "$target" = "python3 .claude/skills/rule-sync/feedback.py approve-by-message" ]; then
    exit 0
  fi
  pattern='approve\.sh|feedback\.py[[:space:]]+(approve|log)|rule-sync-stamp|\.claude/feedback/'
else
  target=$(printf '%s' "$input" | python3 -c 'import json,sys; d=json.load(sys.stdin); t=d.get("tool_input",{}); print(t.get("file_path") or t.get("notebook_path") or "")')
  pattern='\.rule-sync-stamp|/\.claude/feedback/'
fi
if printf '%s' "$target" | grep -Eq "$pattern"; then
  echo "[johny-dev] 차단: 승인 도장과 피드백 원장은 사용자만 바꿀 수 있습니다." >&2
  echo "  - 처리 결과는 python3 .claude/skills/rule-sync/feedback.py resolve 로 붙이고, 확인은 pending, table 로 한다" >&2
  echo "  - 대응표를 사용자에게 보여 주고 '승인' 메시지를 받은 뒤 python3 .claude/skills/rule-sync/feedback.py approve-by-message 만 단독으로 실행한다" >&2
  exit 2
fi
exit 0
