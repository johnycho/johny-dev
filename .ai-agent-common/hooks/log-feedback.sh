#!/usr/bin/env bash
# UserPromptSubmit hook
# 사용자 메시지를 받을 때마다 피드백 원장(.ai-agent-common/state/feedback/ledger.jsonl)에 원문 그대로 추가한다.
# Claude의 기억이나 컨텍스트 압축과 무관하게 모든 메시지가 남고, 처리 결과가 붙지 않은 메시지가 있으면 커밋이 막힌다.
root="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
python3 "$root/.ai-agent-common/skills/rule-sync/feedback.py" log || true
exit 0
