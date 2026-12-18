import { expect, mock, test } from 'claude-code/testing'

// 입력창 위 커밋 준비 표·실행 기록 카드·대화 속 카드를 점검한다
const PLUGIN = 'blog-progress'
const PERIOD = 30_000
const CWD = '/home/u/Documents/johny-dev'

type On = Parameters<Parameters<typeof test>[1]>[1]

const mocks = (on: On) => {
  const counter = { runs: 0 }
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'commit-status' } }))
  on('env.get', () => ({ value: '/home/u' }))
  on('ui.notify', () => ({ value: undefined }))
  const clock = mock.clock(on, { now: 1_000_000 })
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  on('fs.read', () => {
    throw new Error('ENOENT')
  })
  on('process.run', (_, e) => {
    counter.runs++
    const argv = (e as { argv: string[] }).argv.join(' ')
    const out = (stdout: string, exitCode = 0) => ({ value: { exitCode, stdout, stderr: '' } })
    if (argv.includes('feedback.py status')) return out('기록 1건(자동 처리 0, 처리 1, 미처리 0)')
    if (argv.includes('feedback.py pending')) return out('미처리 메시지 없음')
    if (argv.includes('feedback.py check')) return out('')
    if (argv.includes('feedback.py table')) return out('')
    if (argv.startsWith('gh ')) return out('  ✓ Logged in to github.com account johnycho (keyring)\n  - Active account: true')
    if (argv.startsWith('git ')) return out(' M blog/2026-a.mdx')
    return out('총 0건')
  })
  return Object.assign(counter, { clock })
}

const band = (cols: number) => ({ plugin: PLUGIN, component: 'AbovePrompt', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 40, bodyColumns: cols, scroll: { offset: 0, bodyRows: 40 } } }) as const
const text = (r: unknown) => JSON.stringify(r)

test('Claude 본문의 커밋 메시지 코드 블록을 본문 아래 카드로', async ($, on) => {
  mocks(on)
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  const msg = ['*repo-a* — 새 파일 `x.ts`', '```', 'feat: 무엇을 한다', '', '- 첫째', '', 'Co-Authored-By: Claude <c@x>', '```'].join('\n')
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: PLUGIN, component: 'AssistantMessage', surface, props: { text: msg, isFirstOfReply: true } })
    expect(await ui.find({ type: 'Text', text: 'engine' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '✍️ 커밋 메시지 · repo-a' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '  🆕 x.ts' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'feat: 무엇을 한다' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'Co-Authored-By: Claude <c@x>' })).toBeDefined()
    await ui.unmount()
  }
})

test('원장 스크립트 실행 기록 아래 rule-sync 카드', async ($, on) => {
  mocks(on)
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  const out = '=== F0159 (2026-12-17T13:02:15)\n여러 줄\n내용\n\n미처리 1건. 각각 …'
  const ui = await $.ui.mount({ plugin: PLUGIN, component: 'ToolUse', surface: 'terminal', props: { tool_use_id: 't1', tool: 'Bash', input: { command: 'python3 .ai-agent-common/skills/rule-sync/feedback.py pending' }, isRunning: false, isErrored: false, isInterrupted: false, output: { stdout: out, stderr: '' } } })
  expect(await ui.find({ type: 'Text', text: '💬 미처리 피드백 1건' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'F0159  2026-12-17T13:02:15' })).toBeDefined()
  await ui.unmount()
})

test('ReportFindings 코드 리뷰 카드와, 리뷰 형식 하위 에이전트 결과도 펼친 카드', async ($, on) => {
  mocks(on)
  let id = ''
  on('tool.call', (_, e) => {
    id = e.tool_use_id
    const text = '## Critical\n- 없음\n## Recommended\n- a.ts:1 — 이름\n## Nit\n- 주석'
    return { result: { status: 'completed', agentId: 'a', content: [{ type: 'text', text }] }, text }
  })
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Agent', description: '리뷰', prompt: '리뷰', subagent_type: 'code-reviewer' })
  const row = (tid: string, tool: string, input: unknown) => ({ plugin: PLUGIN, component: 'ToolUse', surface: 'terminal', props: { tool_use_id: tid, tool, input, isRunning: false, isErrored: false, isInterrupted: false } }) as const
  const a = await $.ui.mount(row(id, 'Agent', {}))
  expect(await a.find({ type: 'Text', text: '🤖 하위 에이전트 결과' })).toBeDefined()
  expect(await a.find({ type: 'Text', text: '주석' })).toBeDefined()
  await a.unmount()
  const f = await $.ui.mount(row('t-f', 'ReportFindings', { findings: [{ file: 'b.ts', line: 2, severity: 'nit', summary: '요약', failure_scenario: '시나리오' }] }))
  expect(await f.find({ type: 'Text', text: '🔎 코드 리뷰 · 1건' })).toBeDefined()
  expect(await f.find({ type: 'Text', text: '실패 시나리오  시나리오' })).toBeDefined()
  await f.unmount()
})

test('blog-review 리포트는 본문 아래 요약 카드', async ($, on) => {
  mocks(on)
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  const report = ['## 지양어', '- 12줄 · "핵심" · 요점으로 · 필수', '## MDX·렌더', '- 이상 없음', '## 프론트매터·구조', '- 30줄 · truncate 없음 · 추가 · 권장', '## 완료 체크리스트', '- [x] 단어', '- [ ] 빌드', '', '어떤 항목을 수정할까요?'].join('\n')
  const ui = await $.ui.mount({ plugin: PLUGIN, component: 'AssistantMessage', surface: 'terminal', props: { text: report, isFirstOfReply: true } })
  expect(await ui.find({ type: 'Text', text: '🔍 블로그 리뷰 결과' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '필수 1' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '권장 1' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '☑ 1/2' })).toBeDefined()
  await ui.unmount()
})

test('폴리싱 스캔 출력은 파일별 지적 카드', async ($, on) => {
  mocks(on)
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  const out = ['\n### blog/2026-a.mdx — 1건 (육안 확인 필수)', '  [단어] 12: [핵심]  …핵심은 이것…', '\n총 1건(예외 등록으로 제외 0건). 좌열 표면형 932개 기준.'].join('\n')
  const ui = await $.ui.mount({ plugin: PLUGIN, component: 'ToolUse', surface: 'terminal', props: { tool_use_id: 't-s', tool: 'Bash', input: { command: 'python3 .ai-agent-common/skills/blog-polishing/scan-polishing.py blog/2026-a.mdx' }, isRunning: false, isErrored: false, isInterrupted: false, output: { stdout: out, stderr: '' } } })
  expect(await ui.find({ type: 'Text', text: '✏️ 폴리싱 스캔 · 총 1건' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '[단어] 12: [핵심]  …핵심은 이것…' })).toBeDefined()
  await ui.unmount()
})

test('[↻] 을 누르면 다시 읽고 알림 없이 표만 다시 그리며 버튼은 첫 줄 그대로', async ($, on) => {
  const counter = mocks(on)
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(String((e as { text?: unknown }).text ?? ''))
    return { value: undefined }
  })
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...band(160), surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /갱신$/ })).toBeUndefined()
  const before = counter.runs
  await ui.press({ key: 'refresh' })
  expect(counter.runs).toBeGreaterThan(before)
  // 새로고침 결과는 알림으로 띄우지 않는다
  expect(toasts.filter(t => t.includes('새로고침'))).toEqual([])
  await ui.unmount()
  const after = await $.ui.mount({ ...band(160), surface: 'terminal' })
  // 머리글에는 갱신 시각을 두지 않는다
  expect(await after.find({ type: 'Text', text: /갱신$/ })).toBeUndefined()
  expect((await after.find({ type: 'Button', key: 'refresh' }))?.props).toMatchObject({ label: '↻' })
  await after.unmount()
})

test('session.start 가 이번 로드에서 돌지 않았어도 그리기·명령 때 주기 조회 타이머를 한 번만 건다', async ($, on) => {
  const counter = mocks(on)
  on('session.cwd', () => ({ value: '/home/u/Documents/johny-dev' }))
  for (let i = 0; i < 2; i++) {
    const ui = await $.ui.mount({ ...band(160), surface: 'terminal' })
    await ui.unmount()
  }
  const before = counter.runs
  await counter.clock.advance(PERIOD)
  const one = counter.runs - before
  expect(one).toBeGreaterThan(0)
  await counter.clock.advance(PERIOD)
  // 타이머가 하나면 주기마다 같은 수만큼 늘어난다(둘이면 두 배)
  expect(counter.runs - before).toBe(one * 2)
})
