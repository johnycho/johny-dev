const {readFile} = require('node:fs/promises');
const {resolve} = require('node:path');

function textBlocks(tree) {
  const blocks = [];

  function append(value) {
    const text = value.replace(/\s+/g, ' ').trim();
    if (text) blocks.push(text);
  }

  function inlineText(node) {
    if (node.type === 'text' || node.type === 'inlineCode') return node.value;
    if (node.type === 'break') return ' ';
    return (node.children ?? []).map(inlineText).join('');
  }

  function collect(node) {
    switch (node.type) {
      case 'heading':
      case 'paragraph':
      case 'tableCell':
      case 'mdxJsxTextElement':
        append(inlineText(node));
        break;
      case 'code':
        if (node.lang !== 'svg') node.value.split('\n').forEach(append);
        break;
      case 'text':
        append(node.value);
        break;
      default:
        (node.children ?? []).forEach(collect);
    }
  }

  collect(tree);
  return blocks;
}

module.exports = function localSearch({siteDir}) {
  return {
    name: 'local-search-index',
    async allContentLoaded({allContent, actions}) {
      const [
        {unified},
        {default: remarkParse},
        {default: remarkMdx},
        {default: remarkGfm},
      ] = await Promise.all([
        import('unified'),
        import('remark-parse'),
        import('remark-mdx'),
        import('remark-gfm'),
      ]);
      const parser = unified().use(remarkParse).use(remarkMdx).use(remarkGfm);
      const posts = allContent['docusaurus-plugin-content-blog']?.default?.blogPosts ?? [];
      const versions = allContent['docusaurus-plugin-content-docs']?.default?.loadedVersions ?? [];

      function entry(section, metadata, markdown) {
        // Docusaurus의 레거시 제목 ID와 HTML 주석은 화면에 나타나지 않습니다.
        const source = markdown.replace(/<!--[^]*?-->/g, '')
          .replace(/^(#{1,6} .+?)\s+\{#[^}\n]+\}\s*$/gm, '$1');
        try {
          return {
            section,
            href: metadata.permalink,
            title: metadata.title,
            description: metadata.description,
            tags: (metadata.tags ?? []).map(({label}) => label),
            blocks: textBlocks(parser.parse(source)),
          };
        } catch (error) {
          throw new Error(`검색 색인을 만들 수 없습니다: ${metadata.source}`, {cause: error});
        }
      }

      const blog = posts.map(({metadata, content}) => entry('blog', metadata, content));
      const wiki = await Promise.all(
        versions.flatMap(({docs}) => docs.filter(doc => !doc.draft && !doc.unlisted)).map(async doc => {
          const markdown = await readFile(resolve(siteDir, doc.source.replace(/^@site\//, '')), 'utf8');
          return entry('wiki', doc, markdown.replace(/^\uFEFF?---[ \t]*\r?\n[^]*?\r?\n---[ \t]*(?:\r?\n|$)/, ''));
        }),
      );
      await actions.createData('search-index.json', [...blog, ...wiki]);
    },
  };
};
