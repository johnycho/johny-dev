#!/usr/bin/env bash
# Codex 훅 → Claude 훅 브리지. 사용법: claude-bridge.sh <UserPromptSubmit|PreToolUse|PostToolUse>
# .codex/hooks.json 이 이 스크립트를 부르고, 변환과 실행은 같은 폴더의 claude_bridge.py 가 한다.
# 등록된 훅 목록은 .claude/settings.json 을 그대로 읽는다(자세한 변환 규칙은 claude_bridge.py 머리말).
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
exec python3 "$here/claude_bridge.py" "$@"
