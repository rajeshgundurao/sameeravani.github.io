const fs = require('fs');
const path = require('path');
const { marked } = require('marked');

// Configure marked for GFM tables & clean semantic HTML
marked.setOptions({
  gfm: true,
  breaks: false,
});

// Determine repo base url & domain url
const domainUrl = (process.env.SITE_URL || 'https://sameeravani-books.web.app').replace(/\/+$/, '');
const baseUrl = '/';

console.log(`Prerendering configurations:`);
console.log(`- Domain URL: ${domainUrl}`);
console.log(`- Base Path: ${baseUrl}`);

const LANG_ISO_MAP = {
  english: 'en',
  sanskrit: 'sa',
  hindi: 'hi',
  kannada: 'kn',
  tamil: 'ta',
  telugu: 'te',
};

const LANG_DISPLAY_MAP = {
  english: 'English',
  sanskrit: 'संस्कृतम् (Sanskrit)',
  hindi: 'हिन्दी (Hindi)',
  kannada: 'ಕನ್ನಡ (Kannada)',
  tamil: 'தமிழ் (Tamil)',
  telugu: 'తెలుగు (Telugu)',
};

const distDir = path.join(__dirname, 'dist');
const catalogPath = path.join(__dirname, 'public/books/catalog.json');
const indexHtmlPath = path.join(distDir, 'index.html');

if (!fs.existsSync(indexHtmlPath)) {
  console.error('Error: dist/index.html not found! Run npm run build first.');
  process.exit(1);
}

if (!fs.existsSync(catalogPath)) {
  console.error('Error: public/books/catalog.json not found!');
  process.exit(1);
}

const template = fs.readFileSync(indexHtmlPath, 'utf8');
const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
const today = new Date().toISOString().split('T')[0];

// Sitemaps tracking (canonical URLs only)
const sitemapUrls = new Map();
sitemapUrls.set('/', { loc: `${domainUrl}/`, lastmod: today, priority: '1.0', changefreq: 'daily' });

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getFileLastMod(filePaths) {
  let latestMs = 0;
  const list = Array.isArray(filePaths) ? filePaths : [filePaths];
  for (const fp of list) {
    if (fp && fs.existsSync(fp)) {
      try {
        const mtime = fs.statSync(fp).mtimeMs;
        if (mtime > latestMs) latestMs = mtime;
      } catch (_) {}
    }
  }
  return latestMs > 0 ? new Date(latestMs).toISOString().split('T')[0] : today;
}

function stripFrontmatter(md) {
  if (!md) return '';
  return md.replace(/^---[\s\S]*?\r?\n---\r?\n?/, '').trim();
}

function extractSnippet(markdownContent) {
  if (!markdownContent) return '';
  let text = stripFrontmatter(markdownContent);
  text = text.replace(/>\s*\[\!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/gi, ' ');
  text = text.replace(/<[^>]*>/g, ' ');
  text = text.replace(/^[#\-\*\d\.\>\s]+/gm, ' ');
  text = text.replace(/[\*\#\`\-\_\>\|]+/g, ' ');
  text = text.replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1');
  text = text.replace(/\s+/g, ' ').trim();
  if (text.length > 158) {
    text = text.substring(0, 158).trim() + '...';
  }
  return escapeHtml(text);
}

function renderMarkdownSafe(md) {
  if (!md) return '';
  const body = stripFrontmatter(md);
  // Render full markdown via marked and strip any raw <script> tags
  let html = marked.parse(body);
  html = html.replace(/<script[\s\S]*?<\/script>/gi, '');
  return html;
}

function buildNavHeader() {
  return `
    <header style="display:flex;justify-content:center;gap:16px;padding:14px 20px;border-bottom:1px solid #e5e7eb;font-family:system-ui,-apple-system,sans-serif;">
      <a href="/" style="font-weight:700;color:#111827;text-decoration:none;">SameeraVani Books</a>
      <a href="/articles/" style="font-weight:600;color:#b45309;text-decoration:none;">Articles</a>
      <a href="/videos/" style="font-weight:600;color:#b45309;text-decoration:none;">Video Library</a>
    </header>
  `;
}

function buildBreadcrumbs(items) {
  const links = items.map((item, idx) => {
    const isLast = idx === items.length - 1;
    if (isLast || !item.href) {
      return `<span>${escapeHtml(item.label)}</span>`;
    }
    return `<a href="${escapeHtml(item.href)}" style="color:#b45309;text-decoration:none;">${escapeHtml(item.label)}</a>`;
  });
  return `<nav aria-label="Breadcrumb" style="font-size:0.9rem;color:#6b7280;margin-bottom:16px;">${links.join(' &rsaquo; ')}</nav>`;
}

function buildBreadcrumbJsonLd(items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.label,
      item: item.href ? `${domainUrl}${item.href}` : undefined,
    })),
  };
}

function wrapStaticShell(innerHtml) {
  return `<div class="ssr-prerender-shell" style="max-width:920px;margin:0 auto;padding:20px;font-family:system-ui,-apple-system,sans-serif;line-height:1.7;color:#1f2937;">${buildNavHeader()}<main style="padding:24px 0;">${innerHtml}</main></div>`;
}

function applyMetadataAndBody({
  htmlTemplate,
  subPath,
  canonicalPath,
  title,
  description,
  coverImage,
  htmlLang = 'en',
  bodyHtml = '',
  jsonLd = null,
}) {
  const cleanSubPath = subPath === '/' ? '/' : (subPath.endsWith('/') ? subPath : `${subPath}/`);
  const cleanCanonical = canonicalPath
    ? (canonicalPath === '/' ? '/' : (canonicalPath.endsWith('/') ? canonicalPath : `${canonicalPath}/`))
    : cleanSubPath;
  const cleanBaseUrl = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
  const fullUrl = `${domainUrl}${cleanBaseUrl}${cleanCanonical}`;
  const absoluteCoverUrl = coverImage && coverImage.startsWith('http')
    ? coverImage
    : `${domainUrl}/${(coverImage || 'books/nyaya-sudha/cover.png').replace(/^\/+/, '')}`;

  const safeTitle = escapeHtml(title || 'SameeraVani');
  const safeDescription = escapeHtml(description || '');

  let html = htmlTemplate;

  // Set <html lang="...">
  html = html.replace(/<html lang="[^"]*">/, `<html lang="${escapeHtml(htmlLang)}">`);

  // Title replacement
  html = html.replace(/<title>[^<]*<\/title>/g, `<title>${safeTitle}</title>`);
  html = html.replace(/<meta property="og:title" content="[^"]*" \/>/g, `<meta property="og:title" content="${safeTitle}" />`);
  html = html.replace(/<meta name="twitter:title" content="[^"]*" \/>/g, `<meta name="twitter:title" content="${safeTitle}" />`);

  // Description replacement
  html = html.replace(/<meta name="description" content="[^"]*" \/>/g, `<meta name="description" content="${safeDescription}" />`);
  html = html.replace(/<meta property="og:description" content="[^"]*" \/>/g, `<meta property="og:description" content="${safeDescription}" />`);
  html = html.replace(/<meta name="twitter:description" content="[^"]*" \/>/g, `<meta name="twitter:description" content="${safeDescription}" />`);

  // Image replacement
  html = html.replace(/<meta property="og:image" content="[^"]*" \/>/g, `<meta property="og:image" content="${absoluteCoverUrl}" />`);
  html = html.replace(/<meta name="twitter:image" content="[^"]*" \/>/g, `<meta name="twitter:image" content="${absoluteCoverUrl}" />`);

  // Canonical & OG URL replacement
  html = html.replace(/<link rel="canonical" href="[^"]*" \/>/g, `<link rel="canonical" href="${fullUrl}" />`);
  html = html.replace(/<meta property="og:url" content="[^"]*" \/>/g, `<meta property="og:url" content="${fullUrl}" />`);

  // JSON-LD replacement
  if (jsonLd) {
    const serialized = JSON.stringify(jsonLd).replace(/<\//g, '<\\/');
    html = html.replace(
      /<script type="application\/ld\+json">[\s\S]*?<\/script>/,
      `<script type="application/ld+json">${serialized}</script>`
    );
  }

  // Inject static SEO HTML into <div id="root">...</div> (React's createRoot cleanly replaces it on mount)
  if (bodyHtml) {
    html = html.replace('<div id="root"></div>', `<div id="root">${wrapStaticShell(bodyHtml)}</div>`);
  }

  return { html, fullUrl, cleanSubPath };
}

function writePage(subPath, title, description, coverImage, options = {}) {
  const {
    htmlLang = 'en',
    bodyHtml = '',
    jsonLd = null,
    canonicalPath = null,
    includeInSitemap = true,
    lastmod = today,
    priority = null,
    changefreq = null,
  } = options;

  const targetDir = path.join(distDir, subPath);
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const { html, fullUrl, cleanSubPath } = applyMetadataAndBody({
    htmlTemplate: template,
    subPath,
    canonicalPath,
    title,
    description,
    coverImage,
    htmlLang,
    bodyHtml,
    jsonLd,
  });

  if (includeInSitemap) {
    const pathParts = cleanSubPath.split('/').filter(Boolean);
    let calcPriority = priority || '0.7';
    let calcChangefreq = changefreq || 'weekly';
    if (!priority) {
      if (pathParts.length <= 1) {
        calcPriority = '0.9';
        calcChangefreq = 'daily';
      } else if (pathParts.length === 2) {
        calcPriority = '0.8';
        calcChangefreq = 'weekly';
      }
    }
    sitemapUrls.set(cleanSubPath, {
      loc: fullUrl,
      lastmod,
      priority: calcPriority,
      changefreq: calcChangefreq,
    });
  }

  fs.writeFileSync(path.join(targetDir, 'index.html'), html, 'utf8');
}

// Track data for building a rich homepage HTML
const homeBookCardsHtml = [];
const homeArticleLinksHtml = [];

// ==========================================
// 1. Prerender Books, Languages & Chapters
// ==========================================
catalog.forEach((book) => {
  let bookData = book;
  const perBookCatalog = path.join(__dirname, 'public/books', book.id, 'catalog.json');
  if (fs.existsSync(perBookCatalog)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(perBookCatalog, 'utf8'));
      bookData = { ...book, ...parsed };
    } catch (e) {
      console.warn('Could not read per-book catalog for', book.id, e);
    }
  }

  const bookTitle = bookData.title;
  const bookDesc = bookData.description;
  const bookAuthor = bookData.author || 'SameeraVani';
  const cover = bookData.coverUrl;
  const languages = bookData.languages || [];

  function flattenChapters(list) {
    const out = [];
    for (const item of list || []) {
      if (Array.isArray(item.topics) && item.topics.length > 0) {
        out.push(...flattenChapters(item.topics));
      } else {
        out.push(item);
      }
    }
    return out;
  }

  // Build language links & chapter lists for book overview page
  const bookLangLinksHtml = languages
    .map((lang) => {
      const lTitle = bookData.localized?.[lang]?.title || bookTitle;
      const chCount = flattenChapters(bookData.chapters?.[lang] || []).length;
      return `<li><a href="/books/${bookData.id}/${lang}/">${escapeHtml(lTitle)} — ${escapeHtml(LANG_DISPLAY_MAP[lang] || lang)} (${chCount} chapters)</a></li>`;
    })
    .join('\n');

  const defaultLang = languages.includes('sanskrit') ? 'sanskrit' : (languages[0] || 'english');
  const defaultChapters = flattenChapters(bookData.chapters?.[defaultLang] || []);
  const defaultChaptersHtml = defaultChapters
    .map((ch) => `<li><a href="/books/${bookData.id}/${defaultLang}/${ch.id}/">${escapeHtml(ch.title)}</a></li>`)
    .join('\n');

  // Add to homepage card list
  homeBookCardsHtml.push(`
    <article style="margin-bottom:24px;padding-bottom:16px;border-bottom:1px solid #e5e7eb;">
      <h2 style="margin:0 0 6px 0;"><a href="/books/${bookData.id}/" style="color:#111827;text-decoration:none;">${escapeHtml(bookTitle)}</a></h2>
      <p style="margin:0 0 6px 0;color:#6b7280;font-size:0.9rem;">By ${escapeHtml(bookAuthor)} &bull; ${escapeHtml(bookData.genre || '')}</p>
      <p style="margin:0 0 8px 0;">${escapeHtml(bookDesc)}</p>
      <div style="font-size:0.9rem;">Languages: ${languages.map((l) => `<a href="/books/${bookData.id}/${l}/" style="margin-right:10px;color:#b45309;">${escapeHtml(LANG_DISPLAY_MAP[l] || l)}</a>`).join('')}</div>
    </article>
  `);

  const bookBreadcrumbs = [
    { label: 'Home', href: '/' },
    { label: bookTitle, href: `/books/${bookData.id}/` },
  ];

  // 1a. Write book-level page
  writePage(`/books/${bookData.id}`, `${bookTitle} | SameeraVani`, bookDesc, cover, {
    htmlLang: 'en',
    lastmod: getFileLastMod(perBookCatalog),
    bodyHtml: `
      ${buildBreadcrumbs(bookBreadcrumbs)}
      <h1>${escapeHtml(bookTitle)}</h1>
      <p style="color:#6b7280;">By ${escapeHtml(bookAuthor)}${bookData.year ? ` &bull; ${escapeHtml(bookData.year)}` : ''}${bookData.genre ? ` &bull; ${escapeHtml(bookData.genre)}` : ''}</p>
      <p>${escapeHtml(bookDesc)}</p>
      <h2>Available Languages</h2>
      <ul>${bookLangLinksHtml}</ul>
      ${defaultChaptersHtml ? `<h2>Chapters (${escapeHtml(LANG_DISPLAY_MAP[defaultLang] || defaultLang)})</h2><ul>${defaultChaptersHtml}</ul>` : ''}
    `,
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'Book',
        name: bookTitle,
        author: { '@type': 'Person', name: bookAuthor },
        description: bookDesc,
        url: `${domainUrl}/books/${bookData.id}/`,
        image: `${domainUrl}/${cover}`,
        inLanguage: languages.map((l) => LANG_ISO_MAP[l] || l),
      },
      buildBreadcrumbJsonLd(bookBreadcrumbs),
    ],
  });

  // 1b. Write language and chapter pages
  languages.forEach((lang) => {
    let langTitle = bookTitle;
    let langDesc = bookDesc;
    if (bookData.localized && bookData.localized[lang]) {
      langTitle = bookData.localized[lang].title;
      langDesc = bookData.localized[lang].description;
    }
    const isoLang = LANG_ISO_MAP[lang] || 'en';
    const chapters = flattenChapters(bookData.chapters?.[lang] || []);

    const chapterListHtml = chapters
      .map((ch) => `<li><a href="/books/${bookData.id}/${lang}/${ch.id}/">${escapeHtml(ch.title)}</a></li>`)
      .join('\n');

    const otherLangLinksHtml = languages
      .map((l) => `<a href="/books/${bookData.id}/${l}/" style="margin-right:10px;${l === lang ? 'font-weight:700;' : ''}">${escapeHtml(LANG_DISPLAY_MAP[l] || l)}</a>`)
      .join(' ');

    const langBreadcrumbs = [
      { label: 'Home', href: '/' },
      { label: bookTitle, href: `/books/${bookData.id}/` },
      { label: LANG_DISPLAY_MAP[lang] || lang, href: `/books/${bookData.id}/${lang}/` },
    ];

    writePage(`/books/${bookData.id}/${lang}`, `${langTitle} (${lang}) | SameeraVani`, langDesc, cover, {
      htmlLang: isoLang,
      lastmod: getFileLastMod(perBookCatalog),
      bodyHtml: `
        ${buildBreadcrumbs(langBreadcrumbs)}
        <h1>${escapeHtml(langTitle)}</h1>
        <p>${escapeHtml(langDesc)}</p>
        <nav aria-label="Languages" style="margin:16px 0;">${otherLangLinksHtml}</nav>
        <h2>Chapters</h2>
        <ul>${chapterListHtml}</ul>
      `,
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'Book',
          name: langTitle,
          author: { '@type': 'Person', name: bookAuthor },
          description: langDesc,
          inLanguage: isoLang,
          url: `${domainUrl}/books/${bookData.id}/${lang}/`,
          image: `${domainUrl}/${cover}`,
        },
        buildBreadcrumbJsonLd(langBreadcrumbs),
      ],
    });

    chapters.forEach((chapter, chIdx) => {
      let chapterDesc = langDesc;
      const chapterPaths = Array.isArray(chapter.paths) && chapter.paths.length > 0
        ? chapter.paths
        : (chapter.path ? [chapter.path] : []);

      const resolvedPaths = chapterPaths.map((p) => path.join(__dirname, 'public', p));
      const mdParts = [];
      for (const fullMdPath of resolvedPaths) {
        if (fs.existsSync(fullMdPath)) {
          mdParts.push(fs.readFileSync(fullMdPath, 'utf8'));
        }
      }

      const combinedMd = mdParts.join('\n\n---\n\n');
      if (combinedMd) {
        const extracted = extractSnippet(combinedMd);
        if (extracted) {
          chapterDesc = extracted;
        }
      }

      const renderedChapterHtml = renderMarkdownSafe(combinedMd);
      const prevCh = chIdx > 0 ? chapters[chIdx - 1] : null;
      const nextCh = chIdx < chapters.length - 1 ? chapters[chIdx + 1] : null;

      const chNavHtml = `
        <nav aria-label="Chapter Navigation" style="display:flex;justify-content:space-between;margin-top:32px;padding-top:16px;border-top:1px solid #e5e7eb;">
          <div>${prevCh ? `<a href="/books/${bookData.id}/${lang}/${prevCh.id}/">&larr; ${escapeHtml(prevCh.title)}</a>` : ''}</div>
          <div><a href="/books/${bookData.id}/${lang}/">All Chapters</a></div>
          <div>${nextCh ? `<a href="/books/${bookData.id}/${lang}/${nextCh.id}/">${escapeHtml(nextCh.title)} &rarr;</a>` : ''}</div>
        </nav>
      `;

      const chBreadcrumbs = [
        { label: 'Home', href: '/' },
        { label: bookTitle, href: `/books/${bookData.id}/` },
        { label: langTitle, href: `/books/${bookData.id}/${lang}/` },
        { label: chapter.title, href: `/books/${bookData.id}/${lang}/${chapter.id}/` },
      ];

      writePage(
        `/books/${bookData.id}/${lang}/${chapter.id}`,
        `${chapter.title} — ${langTitle} | SameeraVani`,
        chapterDesc,
        cover,
        {
          htmlLang: isoLang,
          lastmod: getFileLastMod(resolvedPaths),
          priority: '0.8',
          bodyHtml: `
            ${buildBreadcrumbs(chBreadcrumbs)}
            <article>
              <h1>${escapeHtml(chapter.title)}</h1>
              <p style="color:#6b7280;">${escapeHtml(langTitle)} &bull; ${escapeHtml(bookAuthor)}</p>
              <div class="chapter-content">${renderedChapterHtml}</div>
            </article>
            ${chNavHtml}
          `,
          jsonLd: [
            {
              '@context': 'https://schema.org',
              '@type': 'Article',
              headline: `${chapter.title} — ${langTitle}`,
              description: chapterDesc,
              inLanguage: isoLang,
              author: { '@type': 'Person', name: bookAuthor },
              publisher: { '@type': 'Organization', name: 'SameeraVani', url: `${domainUrl}/` },
              mainEntityOfPage: `${domainUrl}/books/${bookData.id}/${lang}/${chapter.id}/`,
              image: `${domainUrl}/${cover}`,
            },
            buildBreadcrumbJsonLd(chBreadcrumbs),
          ],
        }
      );
    });
  });
});

// ==========================================
// 2. Prerender Video Library Routes
// ==========================================
const videoCatalogPath = path.join(__dirname, 'public/books/video-catalog.json');
if (fs.existsSync(videoCatalogPath)) {
  const videoCatalog = JSON.parse(fs.readFileSync(videoCatalogPath, 'utf8'));
  const videoLastMod = getFileLastMod(videoCatalogPath);

  const videoBooksListHtml = videoCatalog
    .map((book) => `<li><a href="/videos/${book.id}/">${escapeHtml(book.title)}</a> — ${escapeHtml(book.description || '')}</li>`)
    .join('\n');

  writePage('/videos', 'Video Library | SameeraVani', 'Explore video lessons, recitations, and courses on SameeraVani.', 'books/default-cover.png', {
    lastmod: videoLastMod,
    bodyHtml: `
      ${buildBreadcrumbs([{ label: 'Home', href: '/' }, { label: 'Video Library', href: '/videos/' }])}
      <h1>SameeraVani Video Library</h1>
      <p>Explore video lessons, Sanskrit recitations, and Dvaita Vedanta courses.</p>
      <ul>${videoBooksListHtml}</ul>
    `,
  });

  videoCatalog.forEach((book) => {
    const bookTitle = book.title;
    const bookDesc = book.description || 'Video course & recitations.';
    const cover = book.coverUrl || 'books/default-cover.png';
    const playlists = book.playlists || {};
    const allPlaylists = Object.values(playlists).flat().filter((p) => p && p.id);

    const playlistsHtml = allPlaylists
      .map((pl) => {
        const primaryId = pl.id.split(',')[0].trim();
        return `<li><a href="/videos/${book.id}/${encodeURIComponent(primaryId)}/">${escapeHtml(pl.title)}</a></li>`;
      })
      .join('\n');

    writePage(`/videos/${book.id}`, `${bookTitle} — Video Lessons | SameeraVani`, bookDesc, cover, {
      lastmod: videoLastMod,
      bodyHtml: `
        ${buildBreadcrumbs([
          { label: 'Home', href: '/' },
          { label: 'Video Library', href: '/videos/' },
          { label: bookTitle, href: `/videos/${book.id}/` },
        ])}
        <h1>${escapeHtml(bookTitle)} — Video Lessons</h1>
        <p>${escapeHtml(bookDesc)}</p>
        <ul>${playlistsHtml}</ul>
      `,
    });

    allPlaylists.forEach((playlist) => {
      const primaryId = playlist.id.split(',')[0].trim();
      if (primaryId) {
        writePage(
          `/videos/${book.id}/${encodeURIComponent(primaryId)}`,
          `${playlist.title} — ${bookTitle} | SameeraVani`,
          bookDesc,
          cover,
          {
            lastmod: videoLastMod,
            bodyHtml: `
              ${buildBreadcrumbs([
                { label: 'Home', href: '/' },
                { label: 'Video Library', href: '/videos/' },
                { label: bookTitle, href: `/videos/${book.id}/` },
                { label: playlist.title },
              ])}
              <h1>${escapeHtml(playlist.title)}</h1>
              <p>${escapeHtml(bookDesc)}</p>
              <p><a href="/videos/${book.id}/">&larr; Back to ${escapeHtml(bookTitle)} playlists</a></p>
            `,
          }
        );
      }
    });
  });
}

// ==========================================
// 3. Prerender Articles Routes
// ==========================================
let articlesCatalogPath = path.join(__dirname, 'public/articles/catalog.json');
if (!fs.existsSync(articlesCatalogPath)) {
  articlesCatalogPath = path.join(__dirname, 'public/lessons/catalog.json');
}

function parseArticleFrontmatterCjs(rawText) {
  const titles = {};
  const summaries = {};
  let date = '';
  if (!rawText || !rawText.startsWith('---')) {
    return { titles, summaries, date, body: rawText || '' };
  }
  const endIndex = rawText.indexOf('\n---', 3);
  if (endIndex === -1) {
    return { titles, summaries, date, body: rawText };
  }
  const yamlBlock = rawText.substring(3, endIndex).trim();
  const body = rawText.substring(endIndex + 4).trim();
  let section = null;
  yamlBlock.split('\n').forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    if (trimmed === 'title:' || trimmed === 'titles:') { section = 'titles'; return; }
    if (trimmed === 'summary:' || trimmed === 'summaries:') { section = 'summaries'; return; }
    if (section && (line.startsWith('  ') || line.startsWith('\t'))) {
      const m = trimmed.match(/^([a-zA-Z0-9_-]+)\s*:\s*["']?(.*?)["']?$/);
      if (m) {
        const cleanVal = m[2].replace(/^["']|["']$/g, '');
        if (section === 'titles') titles[m[1].toLowerCase()] = cleanVal;
        if (section === 'summaries') summaries[m[1].toLowerCase()] = cleanVal;
      }
      return;
    }
    section = null;
    const m = trimmed.match(/^date\s*:\s*["']?(.*?)["']?$/);
    if (m) date = m[1].replace(/^["']|["']$/g, '');
  });
  return { titles, summaries, date, body };
}

function extractArticleLangSection(body, lang) {
  if (!body) return '';
  const target = (lang || 'english').toLowerCase();
  const shortMap = { tamil: 'ta', english: 'en', sanskrit: 'sa', hindi: 'hi', kannada: 'kn', telugu: 'te' };
  const exactRe = new RegExp(`<!--\\s*lang:\\s*${target}\\s*-->([\\s\\S]*?)(?=<!--\\s*lang:|$)`, 'i');
  const m1 = body.match(exactRe);
  if (m1 && m1[1].trim()) return m1[1].trim();
  const shortCode = shortMap[target];
  if (shortCode) {
    const shortRe = new RegExp(`<!--\\s*lang:\\s*${shortCode}\\s*-->([\\s\\S]*?)(?=<!--\\s*lang:|$)`, 'i');
    const m2 = body.match(shortRe);
    if (m2 && m2[1].trim()) return m2[1].trim();
  }
  return '';
}

if (fs.existsSync(articlesCatalogPath)) {
  const articlesCatalog = JSON.parse(fs.readFileSync(articlesCatalogPath, 'utf8'));
  const articleLangs = ['english', 'sanskrit', 'tamil', 'kannada', 'hindi', 'telugu'];
  const articlesLastMod = getFileLastMod(articlesCatalogPath);

  // Pre-parse all articles across languages
  const parsedArticlesByTopic = articlesCatalog.map((topic) => {
    const lessons = (topic.lessons || topic.articles || []).map((article) => {
      const mdPath = article.path ? path.join(__dirname, 'public', article.path) : null;
      const rawMd = mdPath && fs.existsSync(mdPath) ? fs.readFileSync(mdPath, 'utf8') : '';
      const fm = parseArticleFrontmatterCjs(rawMd);
      const lastmod = getFileLastMod(mdPath);
      return { article, mdPath, rawMd, fm, lastmod };
    });
    return { topic, lessons };
  });

  // Helper to build archive listing HTML for a given language
  function buildArchiveListHtml(lang) {
    return parsedArticlesByTopic
      .map(({ topic, lessons }) => {
        const locTopicTitle = topic.localized?.[lang]?.title || topic.title;
        const locTopicDesc = topic.localized?.[lang]?.description || topic.description || '';
        const itemsHtml = lessons
          .map(({ article, fm }) => {
            const t = fm.titles[lang] || fm.titles.english || article.title || article.id.replace(/-/g, ' ');
            const s = fm.summaries[lang] || fm.summaries.english || article.summary || '';
            return `<li><a href="/articles/${topic.id}/${lang}/${article.id}/"><strong>${escapeHtml(t)}</strong></a>${s ? ` — ${escapeHtml(s)}` : ''}</li>`;
          })
          .join('\n');
        return `<section style="margin-bottom:24px;"><h2>${escapeHtml(locTopicTitle)}</h2>${locTopicDesc ? `<p>${escapeHtml(locTopicDesc)}</p>` : ''}<ul>${itemsHtml}</ul></section>`;
      })
      .join('\n');
  }

  const archiveLangLinksHtml = articleLangs
    .map((l) => `<a href="/articles/${l}/" style="margin-right:10px;color:#b45309;">${escapeHtml(LANG_DISPLAY_MAP[l] || l)}</a>`)
    .join('');

  writePage('/articles', 'Articles & Philosophical Archive | SameeraVani', 'In-depth Dvaita Vedanta articles, philosophical insights, and Vedantic reflections in six languages.', 'books/default-cover.png', {
    lastmod: articlesLastMod,
    priority: '0.9',
    changefreq: 'daily',
    bodyHtml: `
      ${buildBreadcrumbs([{ label: 'Home', href: '/' }, { label: 'Articles', href: '/articles/' }])}
      <h1>SameeraVani Articles &amp; Philosophical Archive</h1>
      <p>In-depth Dvaita Vedanta articles, Shastra reflections, and philosophical insights in English, Sanskrit, Tamil, Kannada, Hindi, and Telugu.</p>
      <nav aria-label="Languages" style="margin:16px 0;">${archiveLangLinksHtml}</nav>
      ${buildArchiveListHtml('english')}
    `,
  });

  articleLangs.forEach((lang) => {
    writePage(`/articles/${lang}`, `Articles (${LANG_DISPLAY_MAP[lang] || lang}) | SameeraVani`, 'Bite-sized daily articles, philosophical insights, and Vedantic reflections.', 'books/default-cover.png', {
      htmlLang: LANG_ISO_MAP[lang] || 'en',
      lastmod: articlesLastMod,
      bodyHtml: `
        ${buildBreadcrumbs([
          { label: 'Home', href: '/' },
          { label: 'Articles', href: '/articles/' },
          { label: LANG_DISPLAY_MAP[lang] || lang, href: `/articles/${lang}/` },
        ])}
        <h1>SameeraVani Articles (${escapeHtml(LANG_DISPLAY_MAP[lang] || lang)})</h1>
        <nav aria-label="Languages" style="margin:16px 0;">${archiveLangLinksHtml}</nav>
        ${buildArchiveListHtml(lang)}
      `,
    });
  });

  parsedArticlesByTopic.forEach(({ topic, lessons }) => {
    const topicTitle = topic.title;
    const topicDesc = topic.description || 'Articles topic.';
    const cover = topic.coverUrl || 'books/default-cover.png';

    // Write fallback topic pages (non-canonical aliases -> excluded from sitemap)
    const topicArticlesLinks = lessons
      .map(({ article, fm }) => {
        const t = fm.titles.english || article.title || article.id;
        return `<li><a href="/articles/${topic.id}/english/${article.id}/">${escapeHtml(t)}</a></li>`;
      })
      .join('\n');

    writePage(`/articles/${topic.id}`, `${topicTitle} — Articles | SameeraVani`, topicDesc, cover, {
      includeInSitemap: false,
      canonicalPath: '/articles/',
      bodyHtml: `<h1>${escapeHtml(topicTitle)}</h1><p>${escapeHtml(topicDesc)}</p><ul>${topicArticlesLinks}</ul>`,
    });
    writePage(`/quick-lessons/${topic.id}`, `${topicTitle} — Articles | SameeraVani`, topicDesc, cover, {
      includeInSitemap: false,
      canonicalPath: '/articles/',
      bodyHtml: `<h1>${escapeHtml(topicTitle)}</h1><p>${escapeHtml(topicDesc)}</p><ul>${topicArticlesLinks}</ul>`,
    });

    lessons.forEach(({ article, fm, lastmod }) => {
      if (!article || !article.id) return;

      const defaultTitle = fm.titles.english || fm.titles.tamil || article.title || article.id.replace(/-/g, ' ');
      const defaultSummary = fm.summaries.english || fm.summaries.tamil || article.summary || topicDesc;

      // Add English article link to homepage highlights
      homeArticleLinksHtml.push(
        `<li><a href="/articles/${topic.id}/english/${article.id}/"><strong>${escapeHtml(defaultTitle)}</strong></a> — ${escapeHtml(defaultSummary)}</li>`
      );

      // Non-canonical fallback routes (kept for old bookmarks, canonical points to /articles/{topic}/{lang}/{id}/)
      const fallbackCanon = `/articles/${topic.id}/english/${article.id}/`;
      writePage(`/articles/${topic.id}/${article.id}`, `${defaultTitle} — ${topicTitle} | SameeraVani`, defaultSummary, cover, {
        includeInSitemap: false,
        canonicalPath: fallbackCanon,
        bodyHtml: `<h1>${escapeHtml(defaultTitle)}</h1><p>${escapeHtml(defaultSummary)}</p><p><a href="${fallbackCanon}">Read full article</a></p>`,
      });
      writePage(`/quick-lessons/${topic.id}/${article.id}`, `${defaultTitle} — ${topicTitle} | SameeraVani`, defaultSummary, cover, {
        includeInSitemap: false,
        canonicalPath: fallbackCanon,
        bodyHtml: `<h1>${escapeHtml(defaultTitle)}</h1><p>${escapeHtml(defaultSummary)}</p><p><a href="${fallbackCanon}">Read full article</a></p>`,
      });

      // Canonical language-specific article pages
      articleLangs.forEach((lang) => {
        const sectionMd = extractArticleLangSection(fm.body, lang);
        // Only include language page in sitemap if this language actually exists in the article (or fallback to English)
        const hasLangSection = Boolean(sectionMd);
        const contentMd = sectionMd || extractArticleLangSection(fm.body, 'english') || fm.body;

        let langTitle = fm.titles[lang] || '';
        if (!langTitle && contentMd) {
          const h1 = contentMd.match(/^#\s+(.+)$/m);
          if (h1) langTitle = h1[1].trim();
        }
        if (!langTitle) langTitle = defaultTitle;

        let langDesc = fm.summaries[lang] || '';
        if (!langDesc && contentMd) {
          langDesc = extractSnippet(contentMd);
        }
        if (!langDesc) langDesc = defaultSummary;

        const isoLang = LANG_ISO_MAP[lang] || 'en';
        const locTopicTitle = topic.localized?.[lang]?.title || topicTitle;
        const articleLangSwitcher = articleLangs
          .map((l) => `<a href="/articles/${topic.id}/${l}/${article.id}/" style="margin-right:10px;${l === lang ? 'font-weight:700;' : ''}">${escapeHtml(LANG_DISPLAY_MAP[l] || l)}</a>`)
          .join('');

        const artBreadcrumbs = [
          { label: 'Home', href: '/' },
          { label: 'Articles', href: `/articles/${lang}/` },
          { label: locTopicTitle, href: `/articles/${lang}/` },
          { label: langTitle, href: `/articles/${topic.id}/${lang}/${article.id}/` },
        ];

        writePage(
          `/articles/${topic.id}/${lang}/${article.id}`,
          `${langTitle} | SameeraVani`,
          langDesc,
          cover,
          {
            htmlLang: isoLang,
            lastmod,
            priority: '0.8',
            includeInSitemap: hasLangSection || lang === 'english',
            canonicalPath: hasLangSection ? null : fallbackCanon,
            bodyHtml: `
              ${buildBreadcrumbs(artBreadcrumbs)}
              <nav aria-label="Languages" style="margin-bottom:16px;">${articleLangSwitcher}</nav>
              <article>
                <h1>${escapeHtml(langTitle)}</h1>
                ${langDesc ? `<p style="font-style:italic;color:#4b5563;">${escapeHtml(langDesc)}</p>` : ''}
                ${renderMarkdownSafe(contentMd)}
              </article>
            `,
            jsonLd: [
              {
                '@context': 'https://schema.org',
                '@type': 'Article',
                headline: langTitle,
                description: langDesc,
                inLanguage: isoLang,
                datePublished: fm.date || lastmod,
                dateModified: lastmod,
                publisher: { '@type': 'Organization', name: 'SameeraVani', url: `${domainUrl}/` },
                mainEntityOfPage: `${domainUrl}/articles/${topic.id}/${lang}/${article.id}/`,
                image: `${domainUrl}/${cover}`,
              },
              buildBreadcrumbJsonLd(artBreadcrumbs),
            ],
          }
        );
      });
    });
  });
}

// ==========================================
// 4. Prerender Rich Homepage (dist/index.html)
// ==========================================
const homeBodyHtml = `
  <h1>SameeraVani — Sacred Sanskrit Scriptures &amp; Dvaita Vedanta Library</h1>
  <p>Explore authentic Dvaita Vedanta classics including Nyaya Sudha, Bhagavad Gita, Brahmasutram, Srimad Bhagavatam, Mahabharata Tatparya Nirnaya, Upanishads, Sanskrit commentaries, and philosophical articles in Sanskrit, English, Kannada, Tamil, Telugu, and Hindi.</p>
  <section>
    <h2>Sacred Books &amp; Commentaries</h2>
    ${homeBookCardsHtml.join('\n')}
  </section>
  ${homeArticleLinksHtml.length > 0 ? `<section><h2>Featured Philosophical Articles</h2><ul>${homeArticleLinksHtml.join('\n')}</ul><p><a href="/articles/">Browse all articles &rarr;</a></p></section>` : ''}
`;

const homeJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: 'SameeraVani',
  url: `${domainUrl}/`,
  description: 'Authentic Dvaita Vedanta classics, Nyaya Sudha, Bhagavad Gita, Brahmasutra, Upanishads, Sanskrit commentaries, and philosophy.',
  inLanguage: ['sa', 'en', 'kn', 'hi', 'ta', 'te'],
};

const { html: homeHtml } = applyMetadataAndBody({
  htmlTemplate: template,
  subPath: '/',
  canonicalPath: '/',
  title: 'SameeraVani — Sacred Sanskrit Scriptures & Dvaita Vedanta Library',
  description: 'SameeraVani — Sacred Sanskrit scriptures, Dvaita Vedanta philosophy, Nyaya Sudha, Bhagavad Gita, Brahmasutra, Upanishads, commentaries, articles, and interactive study.',
  coverImage: 'books/nyaya-sudha/cover.png',
  htmlLang: 'en',
  bodyHtml: homeBodyHtml,
  jsonLd: homeJsonLd,
});
fs.writeFileSync(indexHtmlPath, homeHtml, 'utf8');

// ==========================================
// 5. Generate Clean Canonical sitemap.xml
// ==========================================
const urlEntries = Array.from(sitemapUrls.values()).map(
  (u) => `  <url>
    <loc>${u.loc}</loc>
    <lastmod>${u.lastmod || today}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
);

const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urlEntries.join('\n')}
</urlset>
`;

fs.writeFileSync(path.join(distDir, 'sitemap.xml'), sitemapXml, 'utf8');
fs.writeFileSync(path.join(__dirname, 'public/sitemap.xml'), sitemapXml, 'utf8');
console.log(`Generated sitemap.xml with ${sitemapUrls.size} canonical URLs.`);

// Ensure robots.txt in dist/
const robotsSrc = path.join(__dirname, 'public/robots.txt');
if (fs.existsSync(robotsSrc)) {
  fs.copyFileSync(robotsSrc, path.join(distDir, 'robots.txt'));
  console.log(`Verified robots.txt in dist/`);
}

console.log(`Pre-rendering finished successfully! Generated full-content SEO HTML files.`);
