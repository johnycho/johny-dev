import React, {type ReactNode} from 'react';
import BlogPostItemHeaderTitle from '@theme/BlogPostItem/Header/Title';
import BlogPostItemHeaderInfo from '@theme/BlogPostItem/Header/Info';
import BlogPostItemHeaderAuthors from '@theme/BlogPostItem/Header/Authors';

import {useBlogPost} from '@docusaurus/plugin-content-blog/client';
import ViewCount from '@site/src/components/ViewCount';

export default function BlogPostItemHeader(): ReactNode {
  const {isBlogPostPage} = useBlogPost();

  return (
      <header>
        <BlogPostItemHeaderTitle />
        <div data-search-ignore style={{ display: 'flex', alignItems: 'center' }}>
          <BlogPostItemHeaderInfo />
          {isBlogPostPage && <ViewCount />}
        </div>
        <div data-search-ignore><BlogPostItemHeaderAuthors /></div>
      </header>
  );
}