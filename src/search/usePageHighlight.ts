import {useEffect, useRef, useState, type RefObject} from 'react';
import {useLocation} from '@docusaurus/router';
import {matchOffsets, searchTerms} from './index';

const block = 'p,li,dt,dd,blockquote,pre,td,th,h1,h2,h3,h4,h5,h6,summary,figcaption,div';
const excluded = '[data-search-ignore],svg,script,style,canvas,input,button,textarea,select,.language-svg,[hidden]:not([role=tabpanel]),[aria-hidden="true"]';

function findRanges(root: HTMLElement, terms: string[]): Range[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: node => node.parentElement?.closest(excluded)
      ? NodeFilter.FILTER_REJECT
      : NodeFilter.FILTER_ACCEPT,
  });

  const ranges: Range[] = [];
  let group: Element | null = null;
  let text = '';
  let parts: {node: Text; start: number; end: number}[] = [];

  function collectMatches() {
    for (const {start, end} of matchOffsets(text, terms)) {
      const first = parts.find(part => part.end > start);
      const last = parts.find(part => part.end >= end);
      if (!first || !last) continue;
      const range = document.createRange();
      range.setStart(first.node, start - first.start);
      range.setEnd(last.node, end - last.start);
      ranges.push(range);
    }
    parts = [];
    text = '';
  }

  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (!node.length) continue;
    const element = node.parentElement?.closest(block) ?? root;
    if (group !== element) {
      collectMatches();
      group = element;
    }
    parts.push({node, start: text.length, end: text.length + node.length});
    text += node.data;
  }
  collectMatches();
  return ranges;
}

function paint(ranges: Range[], current: number) {
  const registry = CSS.highlights as (HighlightRegistry & Pick<Map<string, Highlight>, 'set' | 'delete'>) | undefined;
  if (!registry || typeof Highlight === 'undefined') return;
  registry.delete('local-search');
  registry.delete('local-search-current');
  if (!ranges.length) return;
  const selected = new Highlight(ranges[current]);
  selected.priority = 1;
  registry.set('local-search', new Highlight(...ranges));
  registry.set('local-search-current', selected);
}

function reveal(range: Range) {
  const target = range.startContainer.parentElement;
  const panel = target?.closest('[role="tabpanel"][hidden]');
  if (panel?.id) {
    const tab = document.querySelector<HTMLButtonElement>(`[role="tab"][aria-controls="${CSS.escape(panel.id)}"]`);
    tab?.click();
  }
  for (let details = target?.closest('details'); details; details = details.parentElement?.closest('details') ?? null) {
    details.open = true;
  }
  for (let box = target; box && box !== document.body; box = box.parentElement) {
    const style = getComputedStyle(box);
    const outer = box.getBoundingClientRect();
    const rect = range.getBoundingClientRect();
    if (/auto|scroll/.test(style.overflowX) && box.scrollWidth > box.clientWidth) {
      box.scrollLeft += rect.left - outer.left - (box.clientWidth - rect.width) / 2;
    }
    if (/auto|scroll/.test(style.overflowY) && box.scrollHeight > box.clientHeight) {
      box.scrollTop += rect.top - outer.top - (box.clientHeight - rect.height) / 2;
    }
  }
  const bar = document.querySelector('.local-page-find');
  const navbar = document.querySelector('.navbar');
  const stickyTop = bar ? parseFloat(getComputedStyle(bar).top) || 0 : 0;
  const offset = Math.max(stickyTop, navbar?.getBoundingClientRect().bottom ?? 0)
    + (bar?.getBoundingClientRect().height ?? 0);
  const top = range.getBoundingClientRect().top;
  window.scrollTo({top: Math.max(0, window.scrollY + top - offset - 55),
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
}

export default function usePageHighlight(ref: RefObject<HTMLElement | null>, query: string) {
  const {pathname, hash} = useLocation();
  const matches = useRef<Range[]>([]);
  const current = useRef(0);
  const firstRun = useRef(true); // 처음 열 때만 주소의 #앵커 위치를 우선한다
  const startY = useRef<number | null>(null); // 검색을 시작하기 전 스크롤 위치
  const autoScrolled = useRef(false); // 일치 항목으로 자동 이동했는지
  const [position, setPosition] = useState({count: 0, index: 0});

  useEffect(() => {
    const root = ref.current;
    const terms = searchTerms(query);
    current.current = 0;
    setPosition({count: 0, index: 0});
    const initial = firstRun.current;
    firstRun.current = false;
    if (!root || !terms.length) {
      startY.current = null;
      autoScrolled.current = false;
      return;
    }
    if (startY.current === null) startY.current = window.scrollY;

    let revealed = initial && !!hash;
    let frame = 0;
    function collect() {
      matches.current = findRanges(root!, terms);
      const count = matches.current.length;
      current.current = Math.min(current.current, Math.max(0, count - 1));
      paint(matches.current, current.current);
      setPosition({count, index: current.current});
      if (count && !revealed) {
        revealed = true;
        autoScrolled.current = true;
        frame = requestAnimationFrame(() => {
          const match = matches.current[current.current];
          if (match) reveal(match);
        });
      } else if (!count && autoScrolled.current && startY.current !== null) {
        // 일치 없음: 앞선 검색어(조합 중간 글자 포함)로 이동했던 화면을 검색 전 위치로 되돌린다
        autoScrolled.current = false;
        window.scrollTo({top: startY.current, behavior: 'auto'});
      }
    }
    collect();
    let timer: ReturnType<typeof setTimeout>;
    const observer = new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(collect, 120);
    });
    observer.observe(root, {subtree: true, childList: true, characterData: true});
    return () => {
      observer.disconnect();
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      matches.current = [];
      paint([], 0);
    };
  }, [pathname, query, hash, ref]);

  function move(step: number) {
    const count = matches.current.length;
    if (!count) return;
    current.current = (current.current + step + count) % count;
    paint(matches.current, current.current);
    setPosition({count, index: current.current});
    autoScrolled.current = true;
    reveal(matches.current[current.current]);
  }

  return {...position, move};
}
