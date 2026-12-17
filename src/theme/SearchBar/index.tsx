import React, {useEffect, useRef, useState} from 'react';
import {useHistory} from '@docusaurus/router';
import useBaseUrl from '@docusaurus/useBaseUrl';

export default function SearchBar() {
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const history = useHistory();
  const path = useBaseUrl('/search');

  useEffect(() => {
    function focusOnShortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        input.current?.focus();
      }
    }

    document.addEventListener('keydown', focusOnShortcut);
    return () => document.removeEventListener('keydown', focusOnShortcut);
  }, []);

  return (
    <form role="search" action={path} className="local-navbar-search" onSubmit={event => {
      event.preventDefault();
      if (query.trim()) history.push({pathname: path, search: new URLSearchParams({q: query.trim()}).toString()});
    }}>
      <input ref={input} type="search" name="q" value={query} onChange={event => setQuery(event.target.value)}
        placeholder="검색" aria-label="사이트 검색" aria-keyshortcuts="Control+K Meta+K" className="navbar__search-input" />
    </form>
  );
}
