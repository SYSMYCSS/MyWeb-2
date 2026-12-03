/* ===== 手机版脚本 =====
   独立于桌面版：不共享 WAAPI 调度，只保留背景、抽屉菜单、换页、博客详情、复制
*/

(function () {
  'use strict';

  var CONFIG = {
    bgApi: 'https://api.furry.ist/furry-img/?mode=large',
    bgFirstDelay: 260,
    bgInterval: 45 * 1000,
    viewKey: 'fv-view',
  };

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  /* ---------- 背景 ---------- */
  var bgLayers = [];
  var bgIndex = 0;
  var bgTimer = 0;
  var bgReady = false;

  function applyBg(url) {
    if (!url || !bgLayers.length) return;
    var layer = bgLayers[bgIndex % bgLayers.length];
    var pre = new Image();
    pre.onload = function () {
      layer.style.backgroundImage = 'url("' + url + '")';
      layer.classList.add('is-on');
      bgLayers.forEach(function (el) { if (el !== layer) el.classList.remove('is-on'); });
      bgIndex += 1;
      bgReady = true;
    };
    pre.src = url;
  }

  function requestBg() {
    return fetch(CONFIG.bgApi + '&format=json&t=' + Date.now(), { cache: 'no-store' })
      .then(function (res) { return res.json(); })
      .then(function (json) {
        var url = json && json.data && json.data.url;
        if (url) return url;
        return CONFIG.bgApi + '&t=' + Date.now();
      })
      .catch(function () { return CONFIG.bgApi + '&t=' + Date.now(); });
  }

  function startBg() {
    bgLayers = $$('[data-bg-layer]');
    requestBg().then(applyBg);
    bgTimer = setInterval(function () {
      if (document.hidden) return;
      requestBg().then(applyBg);
    }, CONFIG.bgInterval);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) requestBg().then(applyBg);
    });
  }

  /* ---------- 主题 ---------- */
  var THEME_KEY = 'furryTheme';

  function applyTheme(theme) {
    var dark = theme === 'dark';
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    try { localStorage.setItem(THEME_KEY, theme); } catch (e) {}

    var t = $('#themeToggle');
    if (t) {
      t.setAttribute('aria-pressed', dark ? 'true' : 'false');
      t.setAttribute('aria-label', dark ? '切换到浅色' : '切换到深色');
    }

    $$('#themeSeg .seg__btn').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.themeSet === theme ? 'true' : 'false');
    });

    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#0b1014' : '#f5f7f9');
  }

  function currentTheme() {
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  }

  function initTheme() {
    var t = $('#themeToggle');
    if (t) {
      t.addEventListener('click', function () {
        applyTheme(currentTheme() === 'dark' ? 'light' : 'dark');
      });
    }

    $$('#themeSeg .seg__btn').forEach(function (b) {
      b.addEventListener('click', function () {
        applyTheme(b.dataset.themeSet === 'dark' ? 'dark' : 'light');
      });
    });

    applyTheme(currentTheme());
  }

  /* ---------- 设置面板 ---------- */
  function initSettings() {
    var sheet = $('#settingsSheet');
    var btn = $('#settingsBtn');
    if (!sheet || !btn) return;

    function open() {
      sheet.hidden = false;
      closeDrawer();
      requestAnimationFrame(function () { sheet.classList.add('is-open'); });
    }

    function close() {
      sheet.classList.remove('is-open');
      setTimeout(function () { sheet.hidden = true; }, 220);
    }

    btn.addEventListener('click', function (e) {
      e.preventDefault();
      open();
    });

    $$('[data-sheet-close]', sheet).forEach(function (el) {
      el.addEventListener('click', close);
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !sheet.hidden) close();
    });
  }

  /* ---------- 抽屉菜单 ---------- */
  var drawer, scrim, toggle, appBar;
  var lockY = 0;

  function lockScroll() {
    lockY = window.scrollY || window.pageYOffset || 0;
    document.body.style.position = 'fixed';
    document.body.style.top = -lockY + 'px';
    document.body.style.left = '0';
    document.body.style.right = '0';
    document.body.style.width = '100%';
  }

  function unlockScroll() {
    document.body.style.position = '';
    document.body.style.top = '';
    document.body.style.left = '';
    document.body.style.right = '';
    document.body.style.width = '';
    window.scrollTo(0, lockY);
  }

  function openDrawer() {
    if (!drawer || drawer.classList.contains('is-open')) return;
    lockScroll();
    drawer.classList.add('is-open');
    drawer.setAttribute('aria-hidden', 'false');
    toggle.setAttribute('aria-expanded', 'true');
    toggle.setAttribute('aria-label', '关闭菜单');
    appBar.classList.add('is-open');
    scrim.hidden = false;
    requestAnimationFrame(function () { scrim.classList.add('is-on'); });
  }

  function closeDrawer() {
    if (!drawer || !drawer.classList.contains('is-open')) return;
    drawer.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', '打开菜单');
    appBar.classList.remove('is-open');
    scrim.classList.remove('is-on');
    setTimeout(function () { scrim.hidden = true; }, 240);
    unlockScroll();
  }

  function initNav() {
    drawer = $('#drawer');
    scrim = $('#scrim');
    toggle = $('#navToggle');
    appBar = $('#appBar') || $('.app-bar');

    if (toggle) {
      toggle.addEventListener('click', function () {
        if (drawer.classList.contains('is-open')) closeDrawer();
        else openDrawer();
      });
    }
    if (scrim) scrim.addEventListener('click', closeDrawer);

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeDrawer();
    });

    // 抽屉里选页：先收菜单，再换页（换页本身不阻塞）
    $$('.drawer__item').forEach(function (a) {
      a.addEventListener('click', function (e) {
        e.preventDefault();
        var key = a.dataset.page;
        closeDrawer();
        goto(key, true, true);
      });
    });

    var brand = $('.app-bar__brand');
    if (brand) {
      brand.addEventListener('click', function (e) {
        e.preventDefault();
        goto('home', true, true);
      });
    }

    // 强制切到电脑版：记一位，再跳回根目录
    function bindDesktopLinks() {
      $$('#toDesktop, #footDesktop, #toDesktop2').forEach(function (a) {
        a.addEventListener('click', function () {
          try { sessionStorage.setItem(CONFIG.viewKey, 'desktop'); } catch (err) {}
        });
      });
    }
    bindDesktopLinks();
  }

  /* ---------- 页面切换 ---------- */
  var pages = {};
  var drawerItems = [];
  var current = 'home';
  var SUBTITLE = {
    home: 'HOME · 主页',
    about: 'ABOUT · 关于我',
    blog: 'BLOG · 博客',
    toolbox: 'TOOLBOX · 工具箱',
  };

  function syncIndicators() {
    drawerItems.forEach(function (a) {
      a.classList.toggle('is-current', a.dataset.page === current);
    });
    var sub = $('#appBarSub');
    if (sub) sub.textContent = SUBTITLE[current] || '';
  }

  function goto(key, push, force) {
    if (!pages[key]) return;
    if (!force && key === current) {
      closeDrawer();
      return;
    }
    if (key === current) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      closeDrawer();
      return;
    }

    pages[current].hidden = true;
    pages[key].hidden = false;
    // 重放一次入场动画
    var page = pages[key];
    page.style.animation = 'none';
    void page.offsetWidth;
    page.style.animation = '';

    current = key;
    syncIndicators();

    // 博客离开时回到列表态
    if (key !== 'blog') resetBlog();

    window.scrollTo(0, 0);

    if (push) {
      try { history.pushState({ page: key }, '', '#page-' + key); } catch (err) {}
    }

    if (key === 'home') countUpAll();
  }

  function initRouter() {
    pages = {
      home: $('#page-home'),
      about: $('#page-about'),
      blog: $('#page-blog'),
      toolbox: $('#page-toolbox'),
    };
    drawerItems = $$('.drawer__item');

    var initial = (location.hash || '').replace('#page-', '');
    if (pages[initial]) {
      current = initial;
    }
    Object.keys(pages).forEach(function (key) {
      if (!pages[key]) return;
      pages[key].hidden = key !== current;
    });
    syncIndicators();

    window.addEventListener('popstate', function () {
      var key = (location.hash || '').replace('#page-', '');
      if (pages[key]) goto(key, false, true);
    });

    // 页内任何 #page-xxx 链接（首页联络胶囊等）都走换页，不走浏览器锚点
    document.addEventListener('click', function (e) {
      var a = e.target.closest('a[href^="#page-"]');
      if (!a) return;
      if (a.hasAttribute('data-copy')) return;              // 复制按钮不导航
      if (a.classList.contains('drawer__item')) return;     // 抽屉项自己处理，要先收菜单
      if (a.classList.contains('app-bar__brand')) return;
      e.preventDefault();
      goto(a.getAttribute('href').replace('#page-', ''), true, true);
    });

    // 首屏也在页面内：统计数字滚一遍
    countUpAll();
  }

  /* ---------- 数字滚动 ---------- */
  var counted = false;

  function countUpAll() {
    if (counted) return;
    counted = true;
    $$('[data-count]').forEach(function (el) {
      var to = parseInt(el.dataset.count, 10) || 0;
      var start = performance.now();
      var dur = 900;
      function frame(now) {
        var t = Math.min(1, Math.max(0, (now - start) / dur));
        var eased = 1 - Math.pow(1 - t, 3);
        el.textContent = Math.round(to * eased).toLocaleString('en-US');
        if (t < 1) requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    });
  }

  /* ---------- 状态条右侧四个联络图标 ---------- */
  function initSocial() {
    var cfg = (window.SITE_CONFIG && window.SITE_CONFIG.social) || {};
    var NAMES = { github: 'GitHub', bilibili: 'B 站', qq: 'QQ', email: '邮箱' };

    $$('[data-social]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.dataset.social;
        if (key === 'qq') {
          var qq = String(cfg.qq || '').trim();
          if (!qq) { toast('QQ 号还没填'); return; }
          copyText(qq);
          return;
        }
        if (key === 'email') {
          var mail = String(cfg.email || '').trim();
          if (!mail) { toast('邮箱还没填'); return; }
          location.href = 'mailto:' + mail;
          return;
        }
        var url = String(cfg[key] || '').trim();
        if (!url) { toast(NAMES[key] + '链接还没填'); return; }
        window.open(url, '_blank', 'noopener');
      });
    });
  }

  /* ---------- 工具箱：第一张卡是「我的作业」，点开一个小浮层 ---------- */
  function initToolbox() {
    var cfg = (window.SITE_CONFIG && window.SITE_CONFIG.homeworks) || {};
    var card = $('#homeworkCard');
    var btn = $('#homeworkBtn');
    var sheet = $('#homeworkSheet');
    var list = $('#homeworkList');
    if (!card || !sheet || !list) return;

    if (!cfg.enabled) {
      card.parentNode && card.parentNode.removeChild(card);
      sheet.parentNode && sheet.parentNode.removeChild(sheet);
      return;
    }

    card.hidden = false;

    var title = cfg.title || '我的作业';
    var desc = cfg.desc || '课程作业合集，点开看目录';
    var titleEl = card.querySelector('.tool__title');
    var descEl = card.querySelector('.tool__desc');
    var sheetTitle = $('#homeworkSheetTitle');
    if (titleEl) titleEl.textContent = title;
    if (descEl) descEl.textContent = desc;
    if (sheetTitle) sheetTitle.textContent = title;
    if (btn) btn.setAttribute('aria-label', title);

    var items = Array.isArray(cfg.items) ? cfg.items : [];
    if (!items.length) {
      var empty = document.createElement('p');
      empty.className = 'sheet__empty';
      empty.textContent = '目录还空着：把作业放进 homeworks/ 之后，在 site-config.js 里加一条就行。';
      list.appendChild(empty);
    } else {
      items.forEach(function (it) {
        var dir = String(it.dir || '').replace(/^\/+|\/+$/g, '');
        if (!dir) return;
        var a = document.createElement('a');
        a.className = 'sheet__item';
        // 手机版在 /mobile/ 下，目录在站点根
        a.href = '../' + (cfg.base || 'homeworks/') + dir + '/index.html';
        a.target = '_blank';
        a.rel = 'noopener';

        var body = document.createElement('span');
        body.className = 'sheet__item-body';
        var name = document.createElement('span');
        name.className = 'sheet__item-name';
        name.textContent = it.name || dir;
        var sub = document.createElement('span');
        sub.className = 'sheet__item-desc';
        sub.textContent = it.desc || '';
        body.appendChild(name);
        body.appendChild(sub);

        var go = document.createElement('span');
        go.className = 'sheet__item-go';
        go.textContent = '→';

        a.appendChild(body);
        a.appendChild(go);
        list.appendChild(a);
      });
    }

    var timer = 0;
    var closing = false;

    function open() {
      window.clearTimeout(timer);
      closing = false;
      sheet.hidden = false;
      requestAnimationFrame(function () { sheet.classList.add('is-open'); });
    }

    function close() {
      if (sheet.hidden || closing) return;
      closing = true;
      sheet.classList.remove('is-open');
      timer = window.setTimeout(function () {
        sheet.hidden = true;
        closing = false;
      }, 240);
    }

    if (btn) btn.addEventListener('click', open);
    $$('[data-sheet-close]', sheet).forEach(function (el) {
      el.addEventListener('click', close);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !sheet.hidden) close();
    });
  }

  /* ---------- 富文本 ---------- */
  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function inlineRich(text) {
    var out = escapeHtml(text);
    out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (m, label, url) {
      return '<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
    });
    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    out = out.replace(/--([^-]+)--/g, '<span class="thin">$1</span>');
    out = out.replace(/_([^_]+)_/g, '<em>$1</em>');
    return out;
  }

  function renderRich(source) {
    var lines = String(source || '').split(/\r?\n/);
    var html = '';
    lines.forEach(function (raw) {
      var line = raw.trim();
      if (!line) return;

      var head = line.match(/^\*([123])\*\s*(.*)$/);
      if (head) {
        var tag = ['h2', 'h3', 'h4'][parseInt(head[1], 10) - 1];
        html += '<' + tag + '>' + inlineRich(head[2]) + '</' + tag + '>';
        return;
      }

      var bare = line.match(/^!(.+?)!$/);
      if (bare) {
        html += '<img src="' + escapeHtml(bare[1]) + '" alt="" loading="lazy">';
        return;
      }

      var withCaption = line.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
      if (withCaption) {
        html += '<figure><img src="' + escapeHtml(withCaption[2]) + '" alt="' +
          escapeHtml(withCaption[1]) + '" loading="lazy"><figcaption>' +
          escapeHtml(withCaption[1]) + '</figcaption></figure>';
        return;
      }

      html += '<p>' + inlineRich(line) + '</p>';
    });
    return html;
  }

  /* ---------- 博客 ---------- */
  var posts = [];
  var listEl, detailEl, metaEl, titleEl, bodyEl;

  function prettyDate(date) {
    var parts = String(date || '').split('-');
    if (parts.length !== 3) return date || '';
    return parts[1] + '.' + parts[2];
  }

  function renderList() {
    if (!listEl) return;
    listEl.innerHTML = '';
    posts.forEach(function (post, i) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'post';
      btn.dataset.index = String(i);

      var body = document.createElement('span');
      body.className = 'post__body';

      var meta = document.createElement('span');
      meta.className = 'post__meta';
      meta.textContent = prettyDate(post.date) + ' ' + (post.time || '') + ' · ' + (post.tags || '') +
        (post.views ? ' · ' + post.views + ' 阅读' : '');

      var title = document.createElement('span');
      title.className = 'post__title';
      title.textContent = post.title || '';

      var intro = document.createElement('span');
      intro.className = 'post__intro';
      intro.textContent = post.intro || '';

      body.appendChild(meta);
      body.appendChild(title);
      body.appendChild(intro);

      var cover = document.createElement('span');
      cover.className = 'post__cover';
      var coverUrl = post.cover || '';
      if (coverUrl) cover.style.backgroundImage = 'url("' + coverUrl + '")';

      btn.appendChild(body);
      btn.appendChild(cover);
      listEl.appendChild(btn);
    });

    var count = $('#blogCount');
    if (count) count.textContent = '共 ' + posts.length + ' 篇';
  }

  function postMetaLine(post) {
    return post.date + ' ' + (post.time || '') + ' · ' + (post.tags || '') + (post.views ? ' · ' + post.views + ' 次阅读' : '');
  }

  function openPost(i) {
    var post = posts[i];
    if (!post) return;
    metaEl.textContent = postMetaLine(post);
    titleEl.textContent = post.title || '';
    bodyEl.innerHTML = renderRich(post.body);
    detailEl.hidden = false;
    listEl.hidden = true;
    window.scrollTo(0, 0);
    if (typeof window.blogHit === 'function') {
      window.blogHit(post.slug).then(function (views) {
        if (typeof views === 'number') {
          post.views = views;
          metaEl.textContent = postMetaLine(post);
        }
      });
    }
  }

  function closePost() {
    if (!detailEl || detailEl.hidden) return;
    detailEl.hidden = true;
    listEl.hidden = false;
    window.scrollTo(0, 0);
  }

  function resetBlog() {
    if (!detailEl) return;
    detailEl.hidden = true;
    if (listEl) listEl.hidden = false;
  }

  function initBlog() {
    listEl = $('#postList');
    detailEl = $('#postDetail');
    metaEl = $('#postMeta');
    titleEl = $('#postTitle');
    bodyEl = $('#postBody');

    /* 从 KV 拉文章；拿不到就用本地占位数据，页面不会空着 */
    posts = window.BLOG_POSTS || [];
    var loading = (typeof window.loadBlog === 'function') ? window.loadBlog() : Promise.resolve(posts);
    loading.then(function (list) {
      posts = list || [];
      renderList();
    });

    if (listEl) {
      listEl.addEventListener('click', function (e) {
        var card = e.target.closest('.post');
        if (!card) return;
        openPost(parseInt(card.dataset.index, 10));
      });
    }
    var back = $('#postBack');
    if (back) back.addEventListener('click', closePost);
  }

  /* ---------- 联系页 + 复制 ---------- */
  var toastEl = null;
  var toastTimer = 0;

  function toast(msg) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'toast';
      toastEl.setAttribute('role', 'status');
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('is-on'); }, 1600);
  }

  function legacyCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:-1000px;left:0;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
    document.body.removeChild(ta);
    toast(ok ? '已复制：' + text : '复制失败，长按选中文字吧');
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        function () { toast('已复制：' + text); },
        function () { legacyCopy(text); }
      );
      return;
    }
    legacyCopy(text);
  }

  function initCopy() {
    document.addEventListener('click', function (e) {
      var el = e.target.closest('[data-copy]');
      if (!el) return;
      e.preventDefault();
      closeDrawer();
      copyText(el.dataset.copy);
    });
  }

  /* ---------- 关于页：四段内容进入视口后逐条浮现 ---------- */
  function initAbout() {
    var page = $('#page-about');
    if (!page) return;
    var panels = $$('.ab-panel', page);
    var idBlock = $('.about__id', page);
    var card = $('.about__card', page);
    if (!panels.length) return;

    // 标签、胶囊排队，依次冒出来
    $$('.about__tag', page).forEach(function (el, i) {
      el.style.setProperty('--i', i);
    });
    $$('.about__card .chip', page).forEach(function (el, i) {
      el.style.setProperty('--i', i);
    });

    var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // 这一页显示出来以后，把已经进视口的卡片点亮；剩下的靠滚动补
    function refresh() {
      if (page.hidden) return;
      var vh = window.innerHeight || document.documentElement.clientHeight;
      panels.forEach(function (p) {
        if (p.classList.contains('is-in')) return;
        var r = p.getBoundingClientRect();
        if (r.top < vh * 0.94 && r.bottom > 0) p.classList.add('is-in');
      });
    }

    var woke = false;
    function wake() {
      if (woke || page.hidden) return;
      woke = true;
      requestAnimationFrame(function () {
        if (idBlock) idBlock.classList.add('is-awake');
        if (card) card.classList.add('is-awake');
        refresh();
      });
      // 页面刚切过来时布局还在动，过一拍再量一次
      setTimeout(refresh, 220);
    }

    if (!page.hidden) wake();
    new MutationObserver(function () {
      if (!page.hidden) wake();
    }).observe(page, { attributes: true, attributeFilter: ['hidden'] });

    if (reduce) {
      panels.forEach(function (p) {
        p.classList.add('is-in');
        p.style.setProperty('--panel-delay', '0ms');
      });
      return;
    }

    panels.forEach(function (el, i) {
      el.style.setProperty('--panel-delay', (i * 80) + 'ms');
    });

    window.addEventListener('scroll', refresh, { passive: true });
    window.addEventListener('resize', refresh);
  }

  /* 看图灯箱：点关于页的截图，看原图 */
  function initLightbox() {
    var box = $('#lightbox');
    if (!box) return;
    var img = $('#lightboxImg');
    var cap = $('#lightboxCaption');
    var closeBtn = $('.lightbox__close', box);
    var opener = null;

    function open(btn) {
      var src = btn.getAttribute('data-lightbox');
      if (!src || !img) return;
      opener = btn;
      img.src = src;
      img.alt = btn.getAttribute('aria-label') || '查看原图';
      if (cap) cap.textContent = btn.getAttribute('data-lightbox-caption') || '';
      box.hidden = false;
      if (closeBtn) closeBtn.focus({ preventScroll: true });
    }

    function close() {
      if (box.hidden) return;
      box.hidden = true;
      img.removeAttribute('src');
      if (opener) {
        opener.focus({ preventScroll: true });
        opener = null;
      }
    }

    document.addEventListener('click', function (e) {
      var trigger = e.target.closest('[data-lightbox]');
      if (trigger) {
        e.preventDefault();
        open(trigger);
        return;
      }
      if (e.target.closest('[data-lightbox-close]')) close();
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !box.hidden) close();
    });
  }

  /* ---------- 启动 ---------- */
  function init() {
    initTheme();
    initSettings();
    initNav();
    initRouter();
    initRouter();
    initBlog();
    initCopy();
    initAbout();
    initLightbox();
    initSocial();
    initToolbox();
    startBg();

    // 图片加载完再落定，避免第一帧空白
    wait(CONFIG.bgFirstDelay).then(function () {
      if (!bgReady) requestBg().then(applyBg);
    });

    window.addEventListener('pagehide', function () { clearInterval(bgTimer); });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
