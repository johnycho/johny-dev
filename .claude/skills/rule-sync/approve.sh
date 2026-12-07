#!/usr/bin/env bash
# 사용자 전용: rule-sync 처리 결과 대응표를 검토한 뒤 사용자가 직접 실행한다(Claude 세션에서는 `! bash .claude/skills/rule-sync/approve.sh`).
# Claude는 이 스크립트를 실행하지 못한다. 사용자의 "승인" 메시지를 근거로 하는 승인은 feedback.py approve-by-message가 한다.
# Claude의 도구 호출로는 실행할 수 없다(guard-approval.sh가 막는다).
# 미처리 메시지, 회귀 테스트 실패, 반영 위치 누락이 있으면 승인하지 않는다.
# 승인하면 현재 파일 상태와 처리 결과를 도장으로 남기고, 이 뒤에 무엇이든 바뀌면 커밋이 다시 막힌다.
root="$(cd "$(dirname "$0")/../../.." && pwd)"
exec python3 "$root/.claude/skills/rule-sync/feedback.py" approve
