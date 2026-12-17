import {useEffect, useRef, useState} from 'react';
import {useHistory, useLocation} from '@docusaurus/router';

export type SearchEntry = {
  section: 'blog' | 'wiki';
  href: string;
  title: string;
  description?: string;
  tags: string[];
  blocks: string[];
};

export const highlightParam = 'highlight';

export function searchTerms(query: string): string[] {
  return [...new Set(query.trim().toLowerCase().split(/\s+/).filter(Boolean))].slice(0, 8);
}

export function matchPattern(terms: string[]): RegExp | undefined {
  if (!terms.length) return undefined;
  const alternatives = [...terms].sort((a, b) => b.length - a.length)
    .map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(alternatives.join('|'), 'giu');
}

export function matchOffsets(text: string, terms: string[]): {start: number; end: number}[] {
  const matches = terms.flatMap(term => {
    const pattern = matchPattern([term])!;
    return [...text.matchAll(pattern)].map(match => ({start: match.index, end: match.index + match[0].length}));
  }).sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: typeof matches = [];
  for (const next of matches) {
    const last = merged[merged.length - 1];
    if (last && next.start <= last.end) last.end = Math.max(last.end, next.end);
    else merged.push(next);
  }
  return merged;
}

export function satisfies(terms: string[], text: string): boolean {
  const lower = text.toLowerCase();
  return terms.every(term => lower.includes(term));
}

export function matchEntry(entry: SearchEntry, terms: string[]): boolean {
  return satisfies(terms, [entry.title, entry.description ?? '', ...entry.tags, ...entry.blocks].join(' '));
}

export function resultExcerpt(entry: SearchEntry, terms: string[]): string {
  const pattern = matchPattern(terms);
  if (!pattern || satisfies(terms, entry.title)) return '';
  const firstMatch = entry.blocks.find(block => satisfies(terms, block))
    ?? entry.blocks.find(block => block.search(pattern) !== -1)
    ?? entry.description ?? '';
  const matchStart = firstMatch.search(pattern);
  if (matchStart === -1) return '';
  const start = Math.max(0, matchStart - 45);
  const end = Math.max(start + 150, matchStart + Math.max(...terms.map(term => term.length)));
  return (start ? '…' : '') + firstMatch.slice(start, end) + (end < firstMatch.length ? '…' : '');
}

const searchOriginParam = 'searchFrom';
let carriedQuery: {pathname: string; original: string; query: string} | undefined;

function isSearchOrigin(path: string | null): path is string {
  return !!path && /^\/(?:search|blog|wiki)(?:\/[^/?#\\]*)*$/.test(path);
}

export function highlightLink(href: string, query: string, origin: string): string {
  if (!query.trim()) return href;
  const url = new URL(href, 'https://local.invalid');
  url.searchParams.set(highlightParam, query.trim());
  if (isSearchOrigin(origin)) url.searchParams.set(searchOriginParam, origin);
  return url.pathname + url.search + url.hash;
}

export function rememberPageQuery(search: string, original: string, query: string) {
  const origin = new URLSearchParams(search).get(searchOriginParam);
  if (isSearchOrigin(origin)) carriedQuery = {pathname: origin, original, query};
}

export function useListQuery() {
  const history = useHistory();
  const {pathname, search, hash} = useLocation();
  const params = new URLSearchParams(search);
  const original = params.get('q') ?? '';
  const carried = carriedQuery?.pathname === pathname && carriedQuery.original === original ? carriedQuery : undefined;

  // 입력값은 로컬 상태로 둔다. 주소(?q=)에서 읽은 값을 input 에 바로 넣으면 주소 반영이 한 박자 늦어
  // 한글 조합(IME) 중에 값이 되돌려져 자음과 모음이 분리돼 입력된다.
  const urlQuery = carried?.query ?? original;
  const [text, setText] = useState(urlQuery);
  const synced = useRef(urlQuery);

  function setQuery(query: string) {
    setText(query);
    synced.current = query;
    if (query) params.set('q', query);
    else params.delete('q');
    history.replace({pathname, hash, search: params.toString()});
  }

  // 뒤로 가기처럼 입력이 아닌 경로로 주소의 검색어가 바뀌면 입력값을 맞춘다
  useEffect(() => {
    if (urlQuery === synced.current) return;
    synced.current = urlQuery;
    setText(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    if (!carried) return;
    carriedQuery = undefined;
    setQuery(carried.query);
  }, [carried]);

  return {query: text, setQuery, pathname};
}

export function useSearchBackLink(fallback: string) {
  const {search} = useLocation();
  const params = new URLSearchParams(search);
  const path = params.get(searchOriginParam);
  if (!isSearchOrigin(path)) return fallback;
  const query = params.get(highlightParam);
  return query ? path + '?' + new URLSearchParams({q: query}).toString() : path;
}

let indexPromise: Promise<Map<string, SearchEntry>> | undefined;

function loadIndex() {
  indexPromise ??= import('@generated/local-search-index/default/search-index.json')
    .then(({default: entries}) => new Map((entries as SearchEntry[]).map(entry => [entry.href, entry])))
    .catch(error => {
      indexPromise = undefined;
      throw error;
    });
  return indexPromise;
}

export function useSearchIndex(active: boolean) {
  const [entries, setEntries] = useState<Map<string, SearchEntry>>();
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!active || entries) return;
    let current = true;
    setError(false);
    loadIndex().then(data => {
      if (current) setEntries(data);
    }, () => {
      if (current) setError(true);
    });
    return () => { current = false; };
  }, [active, entries]);

  return {entries, error, loading: active && !entries && !error};
}
