# Wiki · wiki 문서 작성 규칙

`.ai-agent-common/wiki/` 아래 **참조 문서(규칙의 "무엇/왜")** 를 작성·수정할 때의 규칙. 실행 절차("어떻게")는 skill, 자동 검증은 hook이 담당한다(색인: [README](../README.md)).

## 1) 형식
- 파일명: `wiki/<주제>.md` (kebab-case). 최상단에 `# Wiki · <제목>` H1 한 줄.
- 첫 문단에서 이 문서가 다루는 **범위**와, 관련 skill·다른 wiki로의 **링크**를 밝힌다.
- 규칙은 "무엇/왜"만 담고, 실행 절차는 대응 skill로 분리한다(중복 서술 금지, 링크로 연결).
- 관련 문서는 상대 경로로 링크한다.

## 2) 유지보수
- 규칙이 바뀌면 이 wiki를 갱신하고, [README](../README.md) 색인의 한 줄 설명도 함께 맞춘다.
- 새 wiki를 추가하면 README 구조 트리에 한 줄 추가한다.

## 3) 공통 규칙
- 코드 예시 스타일 등 **게시글과 공통인 규칙**은 [common-authoring.md](./common-authoring.md)를 따른다.
