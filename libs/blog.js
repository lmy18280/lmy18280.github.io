/* ============================================================
   博客共用逻辑（index.html / blog.html / 经历详情共用）
   数据加载、Markdown 渲染、文章弹窗、giscus 评论
   ============================================================ */
(function (global) {
    'use strict';

    const BLOG_DIRECTORY = '/blogs/';
    // 自动发现失败时的回退清单，需与 /blogs 目录保持一致
    const FALLBACK_BLOG_FILES = [
        'first-post.md',
        'second-post.md',
        'third-post.md',
        'fourth-post.md',
        'annual.md',
        'gspe.md'
    ];

    let blogFiles = FALLBACK_BLOG_FILES.slice();
    let allPosts = [];
    let defaultTitle = 'Craig';
    let modalWired = false;
    const mdCache = {};

    const GISCUS_CONFIG = {
        enabled: true,
        repo: 'lmy18280/lmy18280.github.io',
        repoId: 'R_kgDOVlK-LA',
        category: 'Announcements',
        categoryId: 'DIC_kwDOVlK-LM4DKhZZ'
    };

    /* ---------- 数据 ---------- */
    async function fetchMarkdown(url) {
        if (mdCache[url]) return mdCache[url];
        const response = await fetch(url);
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const text = await response.text();
        mdCache[url] = text;
        return text;
    }

    // 通过 GitHub API 读取 blogs 目录，带 10 分钟本地缓存
    async function discoverBlogFiles() {
        const API_URL = 'https://api.github.com/repos/lmy18280/lmy18280.github.io/contents/blogs';
        const CACHE_KEY = 'blog-files-cache';
        const CACHE_TTL = 10 * 60 * 1000;
        try {
            const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
            if (cached && Date.now() - cached.time < CACHE_TTL) return cached.files;
        } catch (e) { /* 缓存损坏时忽略 */ }
        try {
            const response = await fetch(API_URL);
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const items = await response.json();
            const files = items
                .filter(item => item.type === 'file' && item.name.endsWith('.md'))
                .map(item => item.name);
            if (files.length > 0) {
                localStorage.setItem(CACHE_KEY, JSON.stringify({ time: Date.now(), files: files }));
                return files;
            }
        } catch (e) {
            console.warn('自动发现文章失败，回退到手动列表:', e);
        }
        return null;
    }

    // 兼容 GitHub Pages 用户页 / 项目页与本地调试
    function getCurrentBaseUrl() {
        const protocol = window.location.protocol;
        const host = window.location.host;
        if (host === 'lmy18280.github.io') return protocol + '//' + host;
        const repoMatch = window.location.pathname.match(/^\/([^\/]+)\//);
        if (repoMatch) return protocol + '//' + host + '/' + repoMatch[1];
        return protocol + '//' + host;
    }

    function parsePostMeta(markdown) {
        const lines = markdown.split('\n');
        const meta = { title: '无标题', date: '', description: '', tags: [], content: markdown };
        if (lines[0].trim() === '---') {
            let endIndex = 1;
            for (let i = 1; i < lines.length; i++) {
                if (lines[i].trim() === '---') { endIndex = i; break; }
            }
            lines.slice(1, endIndex).forEach(line => {
                const ci = line.indexOf(':');
                if (ci > 0) {
                    const key = line.substring(0, ci).trim().toLowerCase();
                    const value = line.substring(ci + 1).trim();
                    if (key === 'title') meta.title = value;
                    else if (key === 'date') meta.date = value;
                    else if (key === 'description') meta.description = value;
                    else if (key === 'tags') meta.tags = value.split(',').map(t => t.trim()).filter(Boolean);
                }
            });
            meta.content = lines.slice(endIndex + 1).join('\n').trim();
        } else {
            const titleLine = lines.find(l => l.trim().startsWith('# '));
            if (titleLine) meta.title = titleLine.trim().substring(2).trim();
            const contentLines = lines.filter(l => l.trim() && !l.trim().startsWith('#'));
            if (contentLines.length > 0) {
                meta.description = contentLines[0].substring(0, 100) + (contentLines[0].length > 100 ? '...' : '');
            }
        }
        return meta;
    }

    function getPostCover(md) {
        const m = md.match(/!\[[^\]]*\]\(([^)]+)\)/);
        return m ? m[1] : '';
    }

    function getReadingTime(md) {
        const text = md.replace(/[#*`\[\]!>|~-]/g, ' ').replace(/\s+/g, ' ');
        const cjk = (text.match(/[\u4e00-\u9fff]/g) || []).length;
        const words = (text.match(/[A-Za-z0-9]+/g) || []).length;
        return Math.max(1, Math.round(cjk / 300 + words / 200)) + ' 分钟阅读';
    }

    async function loadPosts() {
        const discovered = await discoverBlogFiles();
        if (discovered) blogFiles = discovered;
        const base = getCurrentBaseUrl();
        const posts = [];
        for (const file of blogFiles) {
            try {
                const markdown = await fetchMarkdown(base + BLOG_DIRECTORY + file);
                const meta = parsePostMeta(markdown);
                meta.filename = file;
                meta.cover = getPostCover(meta.content);
                meta.readingTime = getReadingTime(meta.content);
                posts.push(meta);
            } catch (e) {
                console.warn('文件 ' + file + ' 加载失败:', e);
            }
        }
        posts.sort((a, b) => (a.date && b.date) ? new Date(b.date) - new Date(a.date) : 0);
        allPosts = posts;
        return posts;
    }

    /* ---------- 评论 ---------- */
    function loadGiscusComments() {
        const container = document.getElementById('giscus-comments');
        if (!container || !GISCUS_CONFIG.enabled) return;
        container.innerHTML = '';
        const script = document.createElement('script');
        script.src = 'https://giscus.app/client.js';
        script.async = true;
        script.crossOrigin = 'anonymous';
        script.setAttribute('data-repo', GISCUS_CONFIG.repo);
        script.setAttribute('data-repo-id', GISCUS_CONFIG.repoId);
        script.setAttribute('data-category', GISCUS_CONFIG.category);
        script.setAttribute('data-category-id', GISCUS_CONFIG.categoryId);
        script.setAttribute('data-mapping', 'title');
        script.setAttribute('data-strict', '0');
        script.setAttribute('data-reactions-enabled', '1');
        script.setAttribute('data-emit-metadata', '0');
        script.setAttribute('data-input-position', 'top');
        script.setAttribute('data-theme', 'preferred_color_scheme');
        script.setAttribute('data-lang', 'zh-CN');
        container.appendChild(script);
    }

    /* ---------- 弹窗 ---------- */
    function animateModalOpen(modal) {
        modal.classList.remove('modal-enter');
        void modal.offsetWidth;
        modal.classList.add('modal-enter');
    }

    function modalSpinner() {
        return '<div class="text-center py-12"><svg fill="none" class="w-9 h-9 animate-spin" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg></div>';
    }

    function renderMarkdownModal(markdown, options) {
        const opts = options || {};
        const meta = parsePostMeta(markdown);
        marked.setOptions({ breaks: true, gfm: true, underscores: false });
        const htmlContent = marked.parse(meta.content);
        const contentDiv = document.getElementById('article-modal-content');

        contentDiv.innerHTML = `
            <div class="prose prose-lg max-w-none">
                <h1 class="text-3xl font-bold mb-4">${meta.title}</h1>
                <div class="text-gray-500 mb-4 flex items-center gap-2">
                    <svg fill="none" class="w-5 h-5" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/></svg>
                    ${meta.date || '日期未知'}
                </div>
                ${meta.tags.length > 0 ? `<div class="flex flex-wrap gap-2 mb-6"><span class="text-gray-500 text-sm mr-2">标签:</span>${meta.tags.map(t => `<span class="px-2 py-1 bg-purple-100 text-purple-700 rounded-full text-sm">${t}</span>`).join('')}</div>` : ''}
                <div class="border-t pt-6 article-content">${htmlContent}</div>
                ${opts.giscus ? '<div id="giscus-comments" class="mt-10 pt-6 border-t border-gray-200"></div>' : ''}
            </div>`;

        contentDiv.querySelectorAll('.article-content img').forEach(img => {
            img.loading = 'lazy';
            img.decoding = 'async';
        });
        setTimeout(() => {
            hljs.highlightAll();
            if (opts.giscus) loadGiscusComments();
        }, 100);

        if (opts.filename) {
            history.replaceState(null, '', '#blog/' + opts.filename);
            document.title = meta.title + ' - Craig';
        }
    }

    async function openMarkdownModal(url, options) {
        const modal = document.getElementById('article-modal');
        const contentDiv = document.getElementById('article-modal-content');
        if (!modal || !contentDiv) return;
        modal.classList.remove('hidden');
        document.body.style.overflow = 'hidden';
        animateModalOpen(modal);
        contentDiv.innerHTML = modalSpinner();
        try {
            renderMarkdownModal(await fetchMarkdown(url), options);
        } catch (error) {
            console.error('加载内容失败:', error);
            contentDiv.innerHTML = '<div class="text-center py-12 text-red-500">内容加载失败</div>';
        }
    }

    function openArticle(filename) {
        return openMarkdownModal(getCurrentBaseUrl() + BLOG_DIRECTORY + filename, {
            filename: filename,
            giscus: true
        });
    }

    function closeArticleModal() {
        const modal = document.getElementById('article-modal');
        if (!modal) return;
        modal.classList.add('hidden');
        document.body.style.overflow = '';
        document.title = defaultTitle;
        if (window.location.hash.startsWith('#blog/')) {
            history.replaceState(null, '', window.location.pathname + window.location.search);
        }
    }

    function wireModal() {
        if (modalWired) return;
        const modal = document.getElementById('article-modal');
        if (!modal) return;
        const closeBtn = document.getElementById('close-article-modal');
        const overlay = document.getElementById('article-modal-overlay');
        if (closeBtn) closeBtn.addEventListener('click', closeArticleModal);
        if (overlay) overlay.addEventListener('click', closeArticleModal);
        document.addEventListener('keydown', e => { if (e.key === 'Escape') closeArticleModal(); });
        modalWired = true;
    }

    function checkHashAndOpenArticle() {
        const hash = window.location.hash;
        if (!hash.startsWith('#blog/')) return;
        const filename = decodeURIComponent(hash.slice(6));
        const modal = document.getElementById('article-modal');
        if (blogFiles.includes(filename) && modal && modal.classList.contains('hidden')) {
            openArticle(filename);
        }
    }

    /* ---------- 列表卡片 ---------- */
    function cardHTML(post, mode) {
        const action = mode === 'navigate'
            ? "location.href='/blog.html#blog/" + post.filename + "'"
            : "BlogCore.openArticle('" + post.filename + "')";
        const cover = post.cover ? `
            <div class="relative hidden md:block h-44 overflow-hidden bg-gray-100">
                <img src="${post.cover}" alt="${post.title}" loading="lazy"
                     class="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                     onerror="this.parentElement.style.display='none'">
            </div>` : '';
        const tags = post.tags.length > 0
            ? `<div class="flex flex-wrap gap-2 mt-4">${post.tags.map(t => `<span class="px-2 py-1 bg-purple-100 text-purple-700 rounded-full text-xs">${t}</span>`).join('')}</div>`
            : '';
        return `
            <div class="bg-white rounded-xl overflow-hidden card-hover cursor-pointer group"
                 onclick="${action}" data-aos="fade-up">
                ${cover}
                <div class="p-6">
                    <div class="flex items-center mb-3 text-sm text-gray-500">
                        <svg fill="none" class="w-5 h-5 text-primary mr-2" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>
                        <span>${post.date || '日期未知'}</span>
                        <span class="mx-2 text-gray-400">·</span>
                        <span>${post.readingTime || ''}</span>
                    </div>
                    <h3 class="text-xl font-semibold mb-3 hover:text-primary transition-colors">${post.title}</h3>
                    <p class="text-gray-600 text-sm">${post.description || '暂无描述'}</p>
                    ${tags}
                    <div class="mt-4 text-primary text-sm flex items-center gap-1 group-hover:gap-2 transition-all">
                        阅读更多 <svg fill="none" class="w-5 h-5 ml-1" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
                    </div>
                </div>
            </div>`;
    }

    global.BlogCore = {
        init(options) {
            if (options && options.defaultTitle) defaultTitle = options.defaultTitle;
            wireModal();
        },
        loadPosts: loadPosts,
        openArticle: openArticle,
        openMarkdownModal: openMarkdownModal,
        closeArticleModal: closeArticleModal,
        checkHashAndOpenArticle: checkHashAndOpenArticle,
        getCurrentBaseUrl: getCurrentBaseUrl,
        parsePostMeta: parsePostMeta,
        cardHTML: cardHTML
    };
})(window);
