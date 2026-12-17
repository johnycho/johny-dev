import React from 'react';
import {matchOffsets} from './index';

export default function SearchMatch({text, terms}: {text: string; terms: string[]}) {

  let offset = 0;
  const parts: React.ReactNode[] = [];
  for (const {start, end} of matchOffsets(text, terms)) {
    parts.push(text.slice(offset, start));
    parts.push(<mark className="local-search-match" key={start}>{text.slice(start, end)}</mark>);
    offset = end;
  }
  parts.push(text.slice(offset));
  return <>{parts}</>;
}
