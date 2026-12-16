#!/usr/bin/env python3
"""Codex 훅 신뢰 확인. 이 레포 `.codex/hooks.json` 의 훅이 지금 내용 그대로 신뢰돼 있는지 Codex 에 묻는다.

사용법: python3 .codex/hooks/trust-check.py [--trust]
  (옵션 없음)  훅마다 신뢰 상태를 출력한다. trusted 가 아닌 훅이 있으면 exit 1 과 다시 신뢰하라는 안내.
  --trust      trusted 가 아닌 훅에 Codex 가 계산한 현재 해시(currentHash)를 신뢰로 기록한다(Codex /hooks 에서
               신뢰하는 것과 같은 기록, config 의 hooks.state). 기록 전에 ~/.codex/config.toml 을 백업하고,
               이 레포 `.codex/hooks.json` 에서 온 훅만 다룬다.

해시는 직접 계산하지 않고 `codex app-server`(stdin JSON-RPC, 줄 단위)의 hooks/list 결과를 쓴다.
  trusted   신뢰 기록이 지금 내용과 맞다
  untrusted 신뢰 기록이 없다
  modified  신뢰 기록은 있지만 `.codex/hooks.json` 내용이 바뀌었다
  managed   관리 설정에서 온 훅
codex 가 없으면 건너뛴다고 알리고 exit 0. Codex 와 통신하지 못하면 exit 2.
"""
import json
import os
import select
import shutil
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.realpath(__file__))))
HOOKS_JSON = os.path.realpath(os.path.join(ROOT, ".codex", "hooks.json"))
TIMEOUT = 30


class AppServer:
    def __init__(self):
        self.p = subprocess.Popen(["codex", "app-server"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  stderr=subprocess.DEVNULL, text=True, bufsize=1)
        self.n = 0
        self.call("initialize", {"clientInfo": {"name": "johny-dev", "version": "1"}})
        self.send({"method": "initialized"})

    def send(self, msg):
        self.p.stdin.write(json.dumps(msg) + "\n")
        self.p.stdin.flush()

    def call(self, method, params):
        self.n += 1
        self.send({"id": self.n, "method": method, "params": params})
        deadline = time.time() + TIMEOUT
        while True:
            left = deadline - time.time()
            if left <= 0 or not select.select([self.p.stdout], [], [], left)[0]:
                raise RuntimeError(f"codex app-server 응답 시간 초과: {method}")
            line = self.p.stdout.readline()
            if not line:
                raise RuntimeError(f"codex app-server 응답 없음: {method}")
            try:
                m = json.loads(line)
            except ValueError:
                continue
            if m.get("id") == self.n:
                if "error" in m:
                    raise RuntimeError(f"{method}: {m['error']}")
                return m.get("result") or {}

    def close(self):
        self.p.terminate()
        try:
            self.p.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.p.kill()


def our_hooks(server):
    res = server.call("hooks/list", {"cwds": [ROOT]})
    out = []
    for entry in res.get("data") or []:
        for h in entry.get("hooks") or []:
            src = h.get("sourcePath") or ""
            if src and os.path.realpath(src) == HOOKS_JSON:
                out.append(h)
    return out


def backup_config():
    home = os.environ.get("CODEX_HOME") or os.path.expanduser("~/.codex")
    cfg = os.path.join(home, "config.toml")
    if not os.path.exists(cfg):
        return None
    dst = f"{cfg}.bak-{time.strftime('%Y%m%d-%H%M%S')}"
    shutil.copy2(cfg, dst)
    return dst


def show(hooks):
    for h in hooks:
        print(f"  {h.get('trustStatus') or '?':<10} {h.get('key')}")


def main():
    trust = "--trust" in sys.argv[1:]
    if not shutil.which("codex"):
        print("[trust-check] codex 가 없어 Codex 훅 신뢰 확인을 건너뜁니다.")
        return 0
    try:
        server = AppServer()
    except (OSError, RuntimeError) as e:
        print(f"[trust-check] codex app-server 를 시작하지 못했습니다: {e}", file=sys.stderr)
        return 2
    try:
        hooks = our_hooks(server)
        if trust:
            todo = [h for h in hooks if h.get("trustStatus") not in ("trusted", "managed")]
            if todo:
                saved = backup_config()
                print(f"[trust-check] config 백업: {saved or '(config.toml 없음)'}")
                for h in todo:
                    server.call("config/value/write", {"keyPath": "hooks.state", "mergeStrategy": "upsert",
                                                       "value": {h["key"]: {"trusted_hash": h["currentHash"]}}})
                    print(f"[trust-check] 신뢰 기록: {h['key']}")
                hooks = our_hooks(server)
    except RuntimeError as e:
        print(f"[trust-check] {e}", file=sys.stderr)
        return 2
    finally:
        server.close()

    print(f"[trust-check] {HOOKS_JSON} 의 훅 {len(hooks)}개")
    show(hooks)
    if not hooks:
        print("[trust-check] Codex 가 이 레포 훅을 읽지 않았습니다. 프로젝트 신뢰(~/.codex/config.toml 의 "
              "[projects.\"<레포 경로>\"] trust_level = \"trusted\")를 확인하세요.")
        return 1
    bad = [h for h in hooks if h.get("trustStatus") not in ("trusted", "managed")]
    if bad:
        print("[trust-check] 신뢰되지 않은 훅이 있습니다. Codex 에서 /hooks 로 다시 신뢰하거나 "
              "python3 .codex/hooks/trust-check.py --trust 를 실행하세요(현재 내용을 확인한 뒤).")
        return 1
    print("[trust-check] 모두 신뢰됨")
    return 0


if __name__ == "__main__":
    sys.exit(main())
