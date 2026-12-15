# Website

## 에이전트 설정 구조

Claude Code 와 Codex 가 같은 규칙, skill, 훅을 사용한다. 내용은 `.ai-agent-common/` 에만 작성하고, 에이전트별 폴더에는 등록 설정과 링크만 배치한다.

| 위치 | 역할 |
|---|---|
| `.ai-agent-common/` | 원본: `RULES.md`(규칙 색인), `skills/`, `hooks/`, `wiki/` |
| `CLAUDE.md`, `AGENTS.md` | `.ai-agent-common/RULES.md` 로 가는 링크 |
| `.claude/` | Claude: `settings.json`(훅 등록), `skills/<이름>` 링크 |
| `.codex/` | Codex: `hooks.json` → `claude-bridge.sh` 가 `.claude/settings.json` 의 훅을 그대로 실행, `rules/`(확인 창) |
| `.agents/skills/` | Codex: `skills/<이름>` 링크 |
| `.githooks/pre-commit` | git 훅(에이전트 무관) |

폴더 트리, 참조 관계, 수정 위치, 레포 밖 설정은 [.ai-agent-common/README.md](.ai-agent-common/README.md#에이전트-설정-구조) 를 본다.

This website is built using [Docusaurus](https://docusaurus.io/), a modern static website generator.

### Installation

```
$ yarn
```

### Local Development

```
$ yarn start
```

This command starts a local development server and opens up a browser window. Most changes are reflected live without having to restart the server.

### Build

```
$ yarn build
```

This command generates static content into the `build` directory and can be served using any static contents hosting service.

### Deployment

Using SSH:

```
$ USE_SSH=true yarn deploy
```

Not using SSH:

```
$ GIT_USER=<Your GitHub username> yarn deploy
```

If you are using GitHub pages for hosting, this command is a convenient way to build the website and push to the `gh-pages` branch.
