#!/usr/bin/env python3
"""Codex 훅 어댑터. 사용법: policy.py <UserPromptSubmit|PreToolUse|PostToolUse>   (stdin: Codex 훅 JSON)

Codex 훅 입력을 정규화 입력(HOOK_* 환경변수)으로 바꿔 .ai-agent-common/hooks/<검사>.sh 를 차례로 실행하고,
결과를 Codex 훅 출력으로 바꾼다. 검사 본문과 규약은 .ai-agent-common/README.md "훅 검사 규약".

검사 목록은 .claude/settings.json 의 등록(`.claude/hooks/policy.py <검사>`)을 같은 이벤트, 같은 순서로 쓴다(여기에 따로 적지 않는다).
matcher 는 Claude 도구 이름에 대해 전체 일치로 비교한다(셸 → Bash, 편집 → Edit).

입력 변환
  Bash, shell, local_shell, exec_command, shell_command, unified_exec
                      → HOOK_TOOL=shell, HOOK_CMD=tool_input.command(배열이면 셸 인용으로 합친다)
  apply_patch         → HOOK_TOOL=edit, HOOK_PATHS=패치 헤더(*** Add|Update|Delete File:, *** Move to:)의 경로
                         (cwd, tool_input.workdir 기준 절대 경로, 줄바꿈 구분). 헤더가 없으면 검사하지 않는다
  UserPromptSubmit    → HOOK_EVENT=user_prompt, HOOK_PROMPT=prompt, HOOK_SESSION=session_id
  그 밖의 도구        → 검사하지 않고 통과
  HOOK_PROJECT_DIR    = 이 파일 기준 저장소 최상위(환경변수로 에이전트를 판별하지 않는다)

결과 변환
  검사 exit 0          → 통과(검사의 stderr 는 그대로 전달)
  검사 exit 2 + stderr → 차단. PreToolUse 는 permissionDecision deny JSON + stderr, 그 밖의 이벤트는 exit 2 + stderr
  검사 exit 3 + stdout → Codex 훅은 확인 창을 띄우지 못한다. 셸 명령이 .codex/rules/*.rules 에서 prompt 로 잡히는
                         단독 형태면 통과시켜 rules 확인 창에 맡기고, 아니면 차단하고 단독 표준 형태로 다시 실행하라고 안내한다
  그 밖의 종료 코드    → 막지 않고 stderr 만 전달한다
"""
import glob
import json
import os
import re
import shlex
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.realpath(__file__))))
CHECKS = os.path.join(ROOT, ".ai-agent-common", "hooks")
SETTINGS = os.path.join(ROOT, ".claude", "settings.json")
RULES_DIR = os.path.join(ROOT, ".codex", "rules")
EVENTS = {"UserPromptSubmit": "user_prompt", "PreToolUse": "pre_tool", "PostToolUse": "post_tool"}
SHELL_TOOLS = {"Bash", "shell", "local_shell", "exec_command", "shell_command", "unified_exec"}
PATCH_HEADER = re.compile(r"^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+?)\s*$")
REGISTERED = re.compile(r"\.claude/hooks/policy\.py\"?\s+(.+)$")


def patch_paths(data):
    tool_input = data.get("tool_input") or {}
    patch = tool_input.get("command") or tool_input.get("patch") or tool_input.get("input") or ""
    if isinstance(patch, list):
        patch = "\n".join(str(p) for p in patch)
    base = data.get("cwd") or os.getcwd()
    workdir = tool_input.get("workdir") or ""
    if workdir:
        base = workdir if os.path.isabs(workdir) else os.path.join(base, workdir)
    paths = []
    for line in str(patch).splitlines():
        m = PATCH_HEADER.match(line)
        if m:
            path = m.group(1)
            paths.append(os.path.normpath(path if os.path.isabs(path) else os.path.join(base, path)))
    return paths


def normalize(event, data):
    """(Claude matcher 에 비교할 도구 이름, 정규화 입력) — 검사하지 않을 입력이면 None."""
    env = {
        "HOOK_EVENT": EVENTS.get(event, "pre_tool"),
        "HOOK_TOOL": "other", "HOOK_CMD": "", "HOOK_PATHS": "",
        "HOOK_PROMPT": data.get("prompt") or "",
        "HOOK_SESSION": data.get("session_id") or "",
        "HOOK_PROJECT_DIR": ROOT,
    }
    if event == "UserPromptSubmit":
        return None, env
    tool = data.get("tool_name") or ""
    if tool in SHELL_TOOLS:
        command = (data.get("tool_input") or {}).get("command")
        if isinstance(command, list):
            command = " ".join(shlex.quote(str(c)) for c in command)
        env.update(HOOK_TOOL="shell", HOOK_CMD=command or "")
        return "Bash", env
    if tool == "apply_patch":
        paths = patch_paths(data)
        if paths:
            env.update(HOOK_TOOL="edit", HOOK_PATHS="\n".join(paths))
            return "Edit", env
    return None


def registered(event, tool):
    """.claude/settings.json 에 등록된 검사 이름을 순서대로 돌려준다."""
    with open(SETTINGS, encoding="utf-8") as f:
        groups = (json.load(f).get("hooks") or {}).get(event) or []
    for group in groups:
        matcher = group.get("matcher")
        if tool is not None and matcher not in (None, "", "*") and not re.fullmatch(matcher, tool):
            continue
        for hook in group.get("hooks") or []:
            m = REGISTERED.search(hook.get("command") or "")
            if m:
                yield from shlex.split(m.group(1))


def rules_prompt(command):
    """명령이 .codex/rules 의 prompt 규칙으로 잡히는 단독 명령인지 확인한다."""
    rules = sorted(glob.glob(os.path.join(RULES_DIR, "*.rules")))
    if not rules or not shutil.which("codex"):
        return False
    if re.search(r"[;&|<>`$(){}\n\\]", command):
        return False
    try:
        argv = shlex.split(command)
    except ValueError:
        return False
    if not argv:
        return False
    args = ["codex", "execpolicy", "check"]
    for path in rules:
        args += ["--rules", path]
    try:
        res = subprocess.run(args + ["--"] + argv, capture_output=True, text=True, timeout=30)
        return json.loads(res.stdout).get("decision") == "prompt"
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return False


def deny(event, reason):
    if event == "PreToolUse":
        print(json.dumps({"hookSpecificOutput": {
            "hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": reason}},
            ensure_ascii=False))
        sys.stderr.write(reason.rstrip("\n") + "\n")
        sys.exit(0)
    sys.stderr.write(reason.rstrip("\n") + "\n")
    sys.exit(2)


def main():
    event = sys.argv[1] if len(sys.argv) > 1 else ""
    try:
        data = json.load(sys.stdin)
    except ValueError:
        sys.stderr.write("[johny-dev] Codex 훅 입력을 해석하지 못했습니다\n")
        sys.exit(1)
    event = event or data.get("hook_event_name") or ""
    normalized = normalize(event, data)
    if normalized is None:
        sys.exit(0)
    tool, hook_env = normalized
    env = dict(os.environ, **hook_env)

    ask = None
    for check in registered(event, tool):
        exe = os.path.join(CHECKS, check + ".sh")
        if not os.path.isfile(exe):
            sys.stderr.write(f"[johny-dev] 검사를 찾지 못했습니다: {check}\n")
            continue
        try:
            res = subprocess.run(["bash", exe], stdin=subprocess.DEVNULL, capture_output=True, text=True,
                                 env=env, cwd=ROOT, timeout=600)
        except (OSError, subprocess.TimeoutExpired) as e:
            sys.stderr.write(f"[johny-dev] 검사 실행 오류: {check}: {e}\n")
            continue
        if res.returncode == 2:
            deny(event, res.stderr or f"검사가 차단했습니다: {check}")
        if res.stderr:
            sys.stderr.write(res.stderr)
        if res.returncode == 3 and ask is None:
            ask = res.stdout.strip()

    if ask:
        if tool == "Bash" and rules_prompt(hook_env["HOOK_CMD"].strip()):
            sys.exit(0)  # Codex 가 .codex/rules 의 prompt 로 확인 창을 띄운다
        deny(event, f"[확인 필요] {ask}\n"
                    "Codex 훅은 확인 창을 띄울 수 없어 막았습니다. 확인이 필요한 명령은 .codex/rules/*.rules 에 "
                    "등록된 형태 그대로, 다른 명령과 이어 붙이지 말고 단독으로 실행하세요(예: 저장소 최상위에서 "
                    "'bash .ai-agent-common/skills/rule-sync/approve.sh').")
    sys.exit(0)


if __name__ == "__main__":
    main()
