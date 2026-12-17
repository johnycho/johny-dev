import React, {useEffect, useRef, useState, type RefObject} from 'react';
import {useHistory, useLocation} from '@docusaurus/router';
import {highlightParam, rememberPageQuery} from './index';
import usePageHighlight from './usePageHighlight';

export default function PageFind({content}: {content: RefObject<HTMLElement | null>}) {
  const location = useLocation();
  const history = useHistory();
  const query = new URLSearchParams(location.search).get(highlightParam) ?? '';
  const [text, setText] = useState(query);
  const initialQuery = useRef(query);
  const field = useRef<HTMLInputElement>(null);
  const {count, index, move} = usePageHighlight(content, query);

  function change(next: string) {
    if (next === query) return;
    const params = new URLSearchParams(location.search);
    if (next) params.set(highlightParam, next);
    else params.delete(highlightParam);
    rememberPageQuery(location.search, initialQuery.current, next);
    // hash 는 그대로 둔다(지우면 Docusaurus 가 페이지 맨 위로 스크롤한다)
    history.replace({...location, search: params.toString()});
  }

  useEffect(() => {
    const next = text.trim();
    if (next === query) return;
    // 한글은 조합 중간 글자(예: '검' 입력 전의 '거')로도 검색되므로 입력이 멈춘 뒤에 반영한다
    const timer = setTimeout(() => change(next), next ? 350 : 0);
    return () => clearTimeout(timer);
  }, [text, query]);

  return (
    <div className="local-page-find" role="search" data-search-ignore>
      <input ref={field} type="search" value={text} aria-label="이 페이지에서 찾기"
        placeholder="이 페이지에서 찾기" enterKeyHint="search"
        onChange={event => setText(event.target.value)}
        onKeyDown={event => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (text.trim() !== query) change(text.trim());
          else move(event.shiftKey ? -1 : 1);
        }} />
      {query && <span className="local-page-find-count" role="status">{count ? `${index + 1}/${count}` : '일치 없음'}</span>}
      <button type="button" aria-label="이전 일치 항목" title="이전 (Shift+Enter)" disabled={!count} onClick={() => move(-1)}>↑</button>
      <button type="button" aria-label="다음 일치 항목" title="다음 (Enter)" disabled={!count} onClick={() => move(1)}>↓</button>
      <button type="button" aria-label="페이지 검색어 지우기" disabled={!text} onClick={() => {
        setText('');
        change('');
        field.current?.focus();
      }}>×</button>
    </div>
  );
}
