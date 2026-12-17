import { expect, test } from 'claude-code/testing'

import { activeAccount, approvalKey, parseWaiters, describeCall, needsApproval, parseApprovalTable, parseChanged, parsePending, parsePolish, pendingCount } from '../hooks/register'
import { layoutColumns } from '../hooks/table'

test('피드백 원장 출력을 읽는다', async () => {
  expect(pendingCount('기록 160건(자동 처리 18, 처리 140, 미처리 2)')).toBe(2)
  const items = parsePending('=== F0159 (2026-12-17T13:02:15)\nstatus\n\n=== F0160 (2026-12-17T13:30:13)\n여러 줄\n내용\n\n미처리 2건. 각각 ...')
  expect(items.map(i => i.id)).toEqual(['F0159', 'F0160'])
  expect(items[0]?.ts).toBe('12-17 13:02')
  expect(items[1]?.text).toBe('여러 줄 내용')
})

test('폴리싱 스캔 출력을 읽는다', async () => {
  const p = parsePolish('  blog/2026-01-01-a.mdx — 3건\n  static/diagrams/x.html — 1건\n총 4건(예외 등록으로 제외 121건).')
  expect(p.total).toBe(4)
  expect(p.byFile).toEqual([
    { path: 'blog/2026-01-01-a.mdx', count: 3 },
    { path: 'static/diagrams/x.html', count: 1 },
  ])
  expect(parsePolish('총 0건(예외 등록으로 제외 121건).').total).toBe(0)
})

test('git 상태와 gh 계정을 읽는다', async () => {
  expect(parseChanged(' M blog/a.mdx\n?? blog/b.mdx\n')).toEqual([
    { path: 'blog/a.mdx', status: '수정' },
    { path: 'blog/b.mdx', status: '새 파일' },
  ])
  const gh = '  ✓ Logged in to github.com account johny-cho (keyring)\n  - Active account: true\n  ✓ Logged in to github.com account johnycho (keyring)\n  - Active account: false'
  expect(activeAccount(gh)).toBe('johny-cho')
  expect(describeCall('Bash', { command: 'bash .ai-agent-common/skills/rule-sync/approve.sh' })).toBe('bash .ai-agent-common/skills/rule-sync/approve.sh')
})

test('표 폭 계산', async () => {
  const r = layoutColumns([{ title: 'a', width: 10 }, { title: 'b', width: 10, drop: 1 }, { title: 'c', width: 10 }], 25)
  expect(r.shown).toEqual([0, 2])
})

test('승인 대기 판정과 대응표', async () => {
  const rows = parseApprovalTable('| id | 메시지 | 처리 | 근거 |\n|---|---|---|---|\n| F0159 | status | 피드백아님 | 상태 확인 |\n')
  expect(rows).toEqual([{ id: 'F0159', message: 'status', kind: '피드백아님', note: '상태 확인' }])
  const base = { pending: 0, ruleSyncOk: false, ruleSyncReasons: ['미승인 처리 결과 F0159 (피드백아님)'] }
  expect(needsApproval(base)).toBe(true)
  expect(needsApproval({ ...base, pending: 1 })).toBe(false)
  expect(needsApproval({ ...base, ruleSyncReasons: ['회귀 테스트 실패: x'] })).toBe(false)
  expect(needsApproval({ ...base, ruleSyncOk: true, ruleSyncReasons: [] })).toBe(false)
  expect(approvalKey({ toApprove: rows, ruleSyncReasons: base.ruleSyncReasons })).toBe('F0159:피드백아님|미승인 처리 결과 F0159 (피드백아님)')
})

test('승인 대기 세션 기록을 읽는다', async () => {
  const text = '{"sessionId":"a","at":1000}\n{"sessionId":"a","at":1001}\n{"sessionId":"b","at":10}\nbroken\n'
  expect(parseWaiters(text, 2000)).toEqual(['a', 'b'])
  expect(parseWaiters(text, 1000 + 90_000)).toEqual([])
})
