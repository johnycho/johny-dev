import React from 'react';
import Layout from '@theme/Layout';
import Head from '@docusaurus/Head';
import Link from '@docusaurus/Link';
import {highlightLink, matchEntry, resultExcerpt, satisfies, searchTerms, useListQuery, useSearchIndex} from '@site/src/search';
import SearchMatch from '@site/src/search/SearchMatch';

export default function SearchPage() {
  const {pathname, query, setQuery} = useListQuery();
  const terms = searchTerms(query);
  const {entries, loading, error} = useSearchIndex(terms.length > 0);
  const results = terms.length && entries ? [...entries.values()]
    .filter(entry => matchEntry(entry, terms))
    .sort((a, b) => Number(satisfies(terms, b.title)) - Number(satisfies(terms, a.title))) : [];

  return (
    <Layout>
      <Head>
        <title>검색 | 조니의 개발 블로그</title>
        <meta name="description" content="블로그와 위키의 제목 및 본문 검색" />
        <meta name="robots" content="noindex, follow" />
      </Head>
      <main className="container margin-vert--lg local-search-page">
        <h1>검색</h1>
        <input type="search" aria-label="블로그와 위키 제목·본문 검색" value={query}
          placeholder="제목·본문 검색…" className="navbar__search-input"
          onChange={event => setQuery(event.target.value)} />
        <p role="status">{loading ? '본문 검색을 준비하고 있습니다.'
          : error ? '검색 색인을 불러오지 못했습니다. 페이지를 새로고침한 뒤 다시 검색해 주세요.'
          : terms.length ? `검색 결과 ${results.length}건` : ''}</p>
        <ul className="local-search-results">
          {results.map(entry => {
            const excerpt = resultExcerpt(entry, terms);
            return (
              <li key={entry.href}>
                <small>{entry.section === 'blog' ? '블로그' : '위키'}</small>
                <Link to={highlightLink(entry.href, query, pathname)}><SearchMatch text={entry.title} terms={terms} /></Link>
                {excerpt && <p><SearchMatch text={excerpt} terms={terms} /></p>}
              </li>
            );
          })}
        </ul>
      </main>
    </Layout>
  );
}
