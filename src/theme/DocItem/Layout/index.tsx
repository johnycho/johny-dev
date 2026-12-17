import React, {useRef, type ReactNode} from 'react';
import clsx from 'clsx';
import Link from '@docusaurus/Link';
import {useWindowSize} from '@docusaurus/theme-common';
import {useDoc, useSidebarBreadcrumbs} from '@docusaurus/plugin-content-docs/client';
import DocItemPaginator from '@theme/DocItem/Paginator';
import DocVersionBanner from '@theme/DocVersionBanner';
import DocVersionBadge from '@theme/DocVersionBadge';
import DocItemFooter from '@theme/DocItem/Footer';
import DocItemTOCMobile from '@theme/DocItem/TOC/Mobile';
import DocItemTOCDesktop from '@theme/DocItem/TOC/Desktop';
import DocItemContent from '@theme/DocItem/Content';
import DocBreadcrumbs from '@theme/DocBreadcrumbs';
import ContentVisibility from '@theme/ContentVisibility';
import type {Props} from '@theme/DocItem/Layout';

import CusdisComments from '@site/src/components/CusdisComments';
import {useSearchBackLink} from '@site/src/search';
import PageFind from '@site/src/search/PageFind';

import styles from './styles.module.css';

/**
 * Decide if the toc should be rendered, on mobile or desktop viewports
 */
function useDocTOC() {
  const {frontMatter, toc} = useDoc();
  const windowSize = useWindowSize();
  const hidden = frontMatter.hide_table_of_contents;
  const canRender = !hidden && toc.length > 0;
  const mobile = canRender ? <DocItemTOCMobile /> : undefined;
  const desktop =
    canRender && (windowSize === 'desktop' || windowSize === 'ssr') ? (
      <DocItemTOCDesktop />
    ) : undefined;
  return {
    hidden,
    mobile,
    desktop,
  };
}

export default function DocItemLayout({children}: Props): ReactNode {
  const docTOC = useDocTOC();
  const {metadata} = useDoc();
  const breadcrumbs = useSidebarBreadcrumbs() ?? [];
  const category = [...breadcrumbs].reverse().find(item => item.type === 'category' && item.href);
  const listHref = useSearchBackLink(category?.href ?? '/wiki');
  const content = useRef<HTMLDivElement>(null);
  return (
    <div className="row">
      <div className={clsx('col', !docTOC.hidden && styles.docItemCol)}>
        <ContentVisibility metadata={metadata} />
        <DocVersionBanner />
        <div className={styles.docItemContainer}>
          <article>
            <PageFind content={content} />
            {category?.href && (
              <Link to={listHref} className="post-back-link">
                <span aria-hidden="true">←</span> 목록으로
              </Link>
            )}
            <DocBreadcrumbs />
            <DocVersionBadge />
            {docTOC.mobile}
            {/* 본문 → 태그(footer) 순서. 댓글은 그 아래로 (블로그와 동일한 흐름) */}
            <div ref={content}><DocItemContent>{children}</DocItemContent></div>
            <DocItemFooter />
          </article>
          {/* 댓글은 태그 아래·좌우 네비게이션 위. 첫 페이지(intro)에서는 숨김 */}
          {metadata.id !== 'intro' && <CusdisComments />}
          <DocItemPaginator />
        </div>
      </div>
      {docTOC.desktop && <div className="col col--3">{docTOC.desktop}</div>}
    </div>
  );
}
