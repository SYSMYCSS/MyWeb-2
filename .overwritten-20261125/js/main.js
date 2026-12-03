/* ===== 入口 ===== */
'use strict';

/* ===== 配置 ===== */
const CONFIG = {
  bg: {
    api: 'https://api.furry.ist/furry-img/',
    mode: 'large',        // 接口只提供 large（4096px 级）
    refreshMs: 10 * 60 * 1000,  // 换图间隔
    retryMs: 4000,        // 加载失败重试间隔
    maxRetry: 3,
  },
};

/* ===== 状态 ===== */
const state = {
  bgLayers: [],
  bgIndex: -1,
  bgTimer: 0,
  bgRetry: 0,
  bgBusy: false,
};

/* ===== 背景：取图地址 ===== */
/**
 * 优先用 JSON 接口拿图片直链（便于预加载后再切换），
 * 失败则退回接口本体（直接返回 webp 流）。
 */
async function resolveBgUrl() {
  const jsonUrl = CONFIG.bg.api + '?format=json&mode=' + encodeURIComponent(CONFIG.bg.mode);
  try {
    const res = await fetch(jsonUrl, { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data && data.url) return data.url;
    }
  } catch (err) {
    /* 落到兜底 */
  }
  return CONFIG.bg.api + '?mode=' + encodeURIComponent(CONFIG.bg.mode) + '&_=' + Date.now();
}

/* ===== 背景：预加载 ===== */
/**
 * 下载完成（onload）才放行，动画在这之后才开始播。
 * 不再等 img.decode()：某些环境下该 Promise 不落地，图会一直不上台。
 */
function preloadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(url);
    img.onerror = () => reject(new Error('image load failed: ' + url));
    img.src = url;
  });
}

/* ===== 动效参数（统一用 Web Animations API 驱动，不依赖 CSS 过渡） ===== */
const MOTION = {
  bgIn: { duration: 1600, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', zoomFrom: 1.06 },
  navIn: { duration: 460, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
  navOut: { duration: 600, easing: 'cubic-bezier(0.33, 0, 0.2, 1)' },
  introDelay: 1400,   // 开屏结束后，菜单停留多久再收回
  introTimeout: 4000, // 首图迟迟不来时的兜底等待
  splash: {
    avatarIn: { duration: 900, delay: 80, ease: 'cubic-bezier(0.16, 1, 0.3, 1)', fromY: -20 },
    textIn: { duration: 900, delay: 560, stagger: 150, ease: 'cubic-bezier(0.16, 1, 0.3, 1)', fromY: 16 },
    hold: 900,          // 名称/话停留时间
    textOut: { duration: 480, ease: 'cubic-bezier(0.4, 0, 1, 1)' },
    fly: { duration: 760, delay: 60, ease: 'cubic-bezier(0.55, 0, 0.22, 1)' },
    fadeOut: { duration: 520, ease: 'cubic-bezier(0.4, 0, 1, 1)' },
  },
};

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatCount(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function canAnimate(el) {
  return !!el && typeof el.animate === 'function';
}

/* 首张背景图就绪的开关，开场收回菜单要等它 */
let resolveFirstBg = null;
const firstBgReady = new Promise((resolve) => {
  resolveFirstBg = resolve;
});

/* ===== 背景：应用一张图（放大收进 + 淡入） ===== */
function applyBg(url) {
  const layers = state.bgLayers;
  if (!layers.length) return;

  const next = state.bgIndex < 0 ? 0 : (state.bgIndex + 1) % layers.length;
  const prev = state.bgIndex;
  const el = layers[next];

  el.style.backgroundImage = 'url("' + url + '")';
  el.style.zIndex = '1';

  // 旧图先撤，新图从底色上放大淡入，不会两张图叠在一起
  if (prev >= 0) {
    layers[prev].classList.remove('is-active');
    layers[prev].style.zIndex = '0';
    if (layers[prev]._bgAnim) {
      layers[prev]._bgAnim.cancel();
      layers[prev]._bgAnim = null;
    }
  }

  el.classList.add('is-active');

  if (canAnimate(el)) {
    if (el._bgAnim) el._bgAnim.cancel();
    el._bgAnim = el.animate(
      [
        { opacity: 0, transform: 'scale(' + MOTION.bgIn.zoomFrom + ')' },
        { opacity: 1, transform: 'scale(1)' },
      ],
      {
        duration: MOTION.bgIn.duration,
        easing: MOTION.bgIn.easing,
        fill: 'both',
      }
    );
  }
  // 不支持 WAAPI 时退回 CSS 终态（直接显示，不闪）

  state.bgIndex = next;
  state.bgRetry = 0;

  // 首张图上台，通知开场流程
  if (resolveFirstBg) {
    const done = resolveFirstBg;
    resolveFirstBg = null;
    done();
  }
}

/* ===== 背景：加载一轮 ===== */
async function loadBg() {
  if (state.bgBusy) return;
  state.bgBusy = true;

  try {
    const url = await resolveBgUrl();
    await preloadImage(url);   // 下载 + 解码都完成
    applyBg(url);              // 到这里才播动画
  } catch (err) {
    if (state.bgRetry < CONFIG.bg.maxRetry) {
      state.bgRetry += 1;
      clearTimeout(state.bgTimer);
      state.bgTimer = setTimeout(loadBg, CONFIG.bg.retryMs);
      return;
    }
    console.warn('[bg] 加载失败，已重试 ' + CONFIG.bg.maxRetry + ' 次');
  } finally {
    state.bgBusy = false;
  }
}

/* ===== 背景：定时换图 ===== */
function startBgLoop() {
  clearInterval(state.bgTimer);
  state.bgTimer = setInterval(() => {
    if (document.hidden) return;   // 后台标签页不换图，省流量
    loadBg();
  }, CONFIG.bg.refreshMs);
}

/* ===== 背景：初始化 ===== */
function initBg() {
  state.bgLayers = Array.from(document.querySelectorAll('[data-bg-layer]'));
  if (!state.bgLayers.length) return;

  loadBg();
  startBgLoop();

  // 回到前台时若太久没换图，顺手刷一张
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.bgIndex >= 0) loadBg();
  });
}

/* ===== 左侧菜单：桌面边缘滑入；窄屏改为常驻底部胶囊 ===== */
function initSideNav() {
  const nav = document.querySelector('.side-nav');
  const hot = document.querySelector('.nav-hotzone');
  if (!nav) return;

  const compactQuery = window.matchMedia('(max-width: 900px)');

  // 从 CSS 变量读出几何，算出桌面端收起时的位移
  const rootStyle = getComputedStyle(document.documentElement);
  const card = parseFloat(rootStyle.getPropertyValue('--nav-card')) || 60;
  const left = parseFloat(rootStyle.getPropertyValue('--nav-left')) || 28;
  const peek = parseFloat(rootStyle.getPropertyValue('--nav-peek')) || 8;
  const closedX = -card - left + peek;

  const OPEN_T = 'translate(0px, -50%)';
  const CLOSED_T = 'translate(' + closedX + 'px, -50%)';

  let slideAnim = null;
  let opened = true;
  let closeTimer = 0;

  nav.classList.add('is-open');

  function currentTransform() {
    const t = getComputedStyle(nav).transform;
    return t && t !== 'none' ? t : CLOSED_T;
  }

  function clearInlineTransform() {
    if (slideAnim) {
      slideAnim.cancel();
      slideAnim = null;
    }
    nav.style.transform = '';
  }

  function slide(open) {
    // 窄屏由 CSS 固定在底部，不再使用位移动画
    if (compactQuery.matches) {
      clearInlineTransform();
      nav.classList.add('is-open');
      return;
    }

    if (open === opened) return;
    opened = open;
    nav.classList.toggle('is-open', open);

    if (!canAnimate(nav)) {
      nav.style.transform = open ? OPEN_T : CLOSED_T;
      return;
    }

    const from = currentTransform();   // 中途反向时从当前位置接着走
    if (slideAnim) slideAnim.cancel();

    const m = open ? MOTION.navIn : MOTION.navOut;
    slideAnim = nav.animate(
      [{ transform: from }, { transform: open ? OPEN_T : CLOSED_T }],
      { duration: m.duration, easing: m.easing, fill: 'forwards' }
    );
  }

  function openNav() {
    if (compactQuery.matches) return;
    clearTimeout(closeTimer);
    slide(true);
  }

  function closeNavSoon() {
    if (compactQuery.matches) return;
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      // 300ms 后指针仍停在热区或菜单上，就继续保持展开
      if (hot && hot.matches(':hover')) return;
      if (nav.matches(':hover')) return;
      slide(false);
    }, 300);
  }

  function syncCompactMode() {
    clearTimeout(closeTimer);
    if (compactQuery.matches) {
      clearInlineTransform();
      nav.classList.add('is-open');
      opened = true;
      return;
    }

    // 从窄屏切回桌面：先保持展开，鼠标离开后再自动收回
    nav.classList.add('is-open');
    nav.style.transform = OPEN_T;
    opened = true;
  }

  if (typeof compactQuery.addEventListener === 'function') {
    compactQuery.addEventListener('change', syncCompactMode);
  } else if (typeof compactQuery.addListener === 'function') {
    compactQuery.addListener(syncCompactMode);
  }

  // 热区永远停在边缘不动；菜单自身也保持开启，指针在两者上都不会收起
  [hot, nav].forEach((el) => {
    if (!el) return;
    el.addEventListener('mouseenter', openNav);
    el.addEventListener('mouseleave', closeNavSoon);
  });

  // 键盘：聚焦菜单内部时展开
  nav.addEventListener('focusin', openNav);
  nav.addEventListener('focusout', () => {
    if (!nav.contains(document.activeElement)) closeNavSoon();
  });

  // 初始化模式
  syncCompactMode();

  // 开场结束后由外部调用：收回边缘（指针已经停在菜单上就不收）
  return {
    collapse: function collapse() {
      if (compactQuery.matches) return;
      if (hot && hot.matches(':hover')) return;
      if (nav.matches(':hover')) return;
      slide(false);
    },
  };
}

/* ===== 首屏：轻量入场与数字动画 ===== */
function initHero() {
  const home = document.querySelector('#page-home .home');
  if (!home) return null;

  const page = home.closest('.page');
  const viewsEl = home.querySelector('[data-stat="views"] [data-count]');
  const projEl = home.querySelector('[data-stat="projects"] [data-count]');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let rafs = [];

  function stopCounts() {
    rafs.forEach((id) => cancelAnimationFrame(id));
    rafs = [];
  }

  function countTo(el, to, ms, delay) {
    if (!el) return;
    const startAt = performance.now() + delay;
    function frame(now) {
      const t = Math.min(1, Math.max(0, (now - startAt) / ms));
      const eased = 1 - Math.pow(1 - t, 3);   // 快进慢收
      el.textContent = formatCount(Math.round(to * eased));
      if (t < 1) rafs.push(requestAnimationFrame(frame));
    }
    rafs.push(requestAnimationFrame(frame));
  }

  function reveal() {
    home.classList.remove('is-idle');

    // 让首屏使用和换页一致的轻量入场，不再逐元素裁切/模糊
    if (page) {
      page.classList.remove('is-entering');
      void page.offsetWidth;
      page.classList.add('is-entering');
      window.setTimeout(() => page.classList.remove('is-entering'), 760);
    }

    stopCounts();

    const viewsTo = Number(viewsEl && viewsEl.dataset.count) || 0;
    const projTo = Number(projEl && projEl.dataset.count) || 0;

    if (viewsEl) viewsEl.textContent = '0';
    if (projEl) projEl.textContent = '0';

    if (reduceMotion) {
      if (viewsEl) viewsEl.textContent = formatCount(viewsTo);
      if (projEl) projEl.textContent = formatCount(projTo);
      return;
    }

    countTo(viewsEl, viewsTo, 900, 180);
    countTo(projEl, projTo, 760, 240);
  }

  return { reveal: reveal };
}

/* ===== 背景：鼠标跟随（整层轻微视差，缓动追赶） ===== */
function initBgParallax() {
  const bg = document.getElementById('bg');
  if (!bg) return;

  const MAX = 14;        // 最大位移（px）
  const EASE = 0.09;     // 追随速度，越小越“软”
  const BASE_SCALE = 1.05;  // 预放大，位移时边缘不露底

  let targetX = 0;
  let targetY = 0;
  let curX = 0;
  let curY = 0;
  let raf = 0;

  function render() {
    curX += (targetX - curX) * EASE;
    curY += (targetY - curY) * EASE;
    bg.style.transform =
      'translate3d(' + curX.toFixed(2) + 'px, ' + curY.toFixed(2) + 'px, 0) scale(' + BASE_SCALE + ')';

    if (Math.abs(targetX - curX) < 0.05 && Math.abs(targetY - curY) < 0.05) {
      curX = targetX;
      curY = targetY;
      bg.style.transform =
        'translate3d(' + curX.toFixed(2) + 'px, ' + curY.toFixed(2) + 'px, 0) scale(' + BASE_SCALE + ')';
      raf = 0;
      return;
    }
    raf = requestAnimationFrame(render);
  }

  function kick() {
    if (!raf) raf = requestAnimationFrame(render);
  }

  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch') return;
      const nx = (e.clientX / window.innerWidth - 0.5) * 2;   // -1 … 1
      const ny = (e.clientY / window.innerHeight - 0.5) * 2;
      // 反向位移：鼠标往右，背景往左，像镜头在远景上缓慢平移
      targetX = -nx * MAX;
      targetY = -ny * MAX;
      kick();
    },
    { passive: true }
  );

  // 指针离开窗口/触屏结束，慢慢回正
  window.addEventListener(
    'pointerleave',
    () => {
      targetX = 0;
      targetY = 0;
      kick();
    },
    { passive: true }
  );
}

/* ===== 页内换页：柔光过渡 + 轻量入场 ===== */
function initRouter() {
  const links = Array.prototype.slice.call(
    document.querySelectorAll('.side-nav__item[data-page]')
  );
  const gotoLinks = Array.prototype.slice.call(document.querySelectorAll('[data-goto]'));
  const avatarLink = document.getElementById('navAvatar');
  const veil = document.getElementById('pageVeil');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pages = {
    home: document.getElementById('page-home'),
    about: document.getElementById('page-about'),
    blog: document.getElementById('page-blog'),
    contact: document.getElementById('page-contact'),
  };

  const titles = {
    home: '个人空间 · Personal Space',
    about: '关于 · Personal Space',
    blog: '博客 · Personal Space',
    contact: '留言 · Personal Space',
  };

  let current = 'home';
  let busy = false;
  let enterTimer = 0;

  function setCurrent() {
    links.forEach((a) => {
      const isCurrent = a.dataset.page === current;
      a.classList.toggle('is-current', isCurrent);
      if (isCurrent) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    document.body.dataset.page = current;
    document.title = titles[current] || titles.home;
  }

  function triggerPageEnter(page) {
    window.clearTimeout(enterTimer);
    page.classList.remove('is-entering');
    void page.offsetWidth;   // 强制重启 CSS 动画
    page.classList.add('is-entering');
    enterTimer = window.setTimeout(() => {
      page.classList.remove('is-entering');
    }, 760);
  }

  async function go(key) {
    if (!pages[key] || busy || key === current) return;

    const fromPage = pages[current];
    const toPage = pages[key];
    busy = true;
    document.body.dataset.page = key;

    // 1) 柔光快速盖住旧页面
    if (veil && !reduceMotion) {
      veil.classList.add('is-visible');
      await wait(165);
    }

    // 2) 交换页面并回到顶部
    fromPage.hidden = true;
    fromPage.classList.remove('is-active', 'is-entering');
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });

    toPage.hidden = false;
    toPage.classList.add('is-active');
    current = key;
    setCurrent();
    triggerPageEnter(toPage);

    // 3) 先让新页面在柔光下完成一帧绘制，再揭开
    if (veil && !reduceMotion) {
      await new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      });
      veil.classList.remove('is-visible');
      await wait(280);
    } else {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }

    busy = false;

    // 让目录高亮、顶部栏状态同步到新页面
    window.dispatchEvent(new Event('scroll'));
  }

  links.forEach((a) => {
    a.addEventListener('click', (event) => {
      event.preventDefault();
      go(a.dataset.page);
    });
  });

  gotoLinks.forEach((a) => {
    a.addEventListener('click', (event) => {
      if (!a.dataset.goto || !pages[a.dataset.goto]) return;
      event.preventDefault();
      go(a.dataset.goto);
    });
  });

  if (avatarLink) {
    avatarLink.addEventListener('click', (event) => {
      event.preventDefault();
      go('home');
    });
  }

  // 支持通过 URL hash 直接打开某个页面
  const initialPage = window.location.hash.replace('#page-', '');
  if (initialPage && initialPage !== 'home' && pages[initialPage]) {
    pages.home.hidden = true;
    pages.home.classList.remove('is-active');
    pages[initialPage].hidden = false;
    pages[initialPage].classList.add('is-active');
    current = initialPage;
  }

  setCurrent();
  return { go: go };
}

/* ===== 开屏：头像淡入 → 名称/话语淡入 → 淡出，头像缩小飞进侧栏顶部 ===== */
async function runSplash(navCtl, heroCtl) {
  const body = document.body;
  const splash = document.getElementById('splash');
  const avatar = document.getElementById('splashAvatar');
  const nameEl = document.getElementById('splashName');
  const tagEl = document.getElementById('splashTagline');
  const navAvatar = document.getElementById('navAvatar');

  function finishSplash() {
    body.classList.remove('is-splashing');
    if (splash && splash.parentNode) splash.parentNode.removeChild(splash);
  }

  // 没有开屏层或环境不支持 WAAPI，直接跳过开屏
  if (!splash || !canAnimate(avatar)) {
    finishSplash();
    initBg();
    if (heroCtl) heroCtl.reveal();
    if (navCtl) setTimeout(() => navCtl.collapse(), MOTION.introDelay);
    return;
  }

  const S = MOTION.splash;

  // 1) 头像自上而下淡入
  avatar.animate(
    [
      { opacity: 0, transform: 'translateY(' + S.avatarIn.fromY + 'px) scale(0.94)' },
      { opacity: 1, transform: 'translateY(0) scale(1)' },
    ],
    { duration: S.avatarIn.duration, delay: S.avatarIn.delay, easing: S.avatarIn.ease, fill: 'both' }
  );

  // 2) 名称与话语自下而上淡入（错开一点）
  if (canAnimate(nameEl)) {
    nameEl.animate(
      [
        { opacity: 0, transform: 'translateY(' + S.textIn.fromY + 'px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: S.textIn.duration, delay: S.textIn.delay, easing: S.textIn.ease, fill: 'both' }
    );
  }
  if (canAnimate(tagEl)) {
    tagEl.animate(
      [
        { opacity: 0, transform: 'translateY(' + S.textIn.fromY + 'px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      {
        duration: S.textIn.duration,
        delay: S.textIn.delay + S.textIn.stagger,
        easing: S.textIn.ease,
        fill: 'both',
      }
    );
  }

  // 等文字进场演完再停留
  await wait(S.textIn.delay + S.textIn.stagger + S.textIn.duration);
  await wait(S.hold);

  // 3) 名称/话语向上淡出
  [nameEl, tagEl].forEach((el) => {
    if (!canAnimate(el)) return;
    el.animate(
      [{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(-14px)' }],
      { duration: S.textOut.duration, easing: S.textOut.ease, fill: 'forwards' }
    );
  });

  // 4) 头像缩小并移动到侧栏顶部的头像位
  const fromRect = avatar.getBoundingClientRect();
  const toRect = navAvatar ? navAvatar.getBoundingClientRect() : fromRect;
  const dx = toRect.left + toRect.width / 2 - (fromRect.left + fromRect.width / 2);
  const dy = toRect.top + toRect.height / 2 - (fromRect.top + fromRect.height / 2);
  const scale = toRect.width / fromRect.width || 0.33;

  // 动画结束事件在某些渲染环境（无头/后台页）可能不触发，兜底按时间放行
  async function afterAnim(anim, ms) {
    if (!anim) return wait(ms);
    try {
      await Promise.race([anim.finished, wait(ms + 120)]);
    } catch (err) {
      /* 被打断也继续往下走 */
    }
  }

  await wait(S.fly.delay);
  const fly = avatar.animate(
    [
      { transform: 'translate(0px, 0px) scale(1)' },
      { transform: 'translate(' + dx + 'px, ' + dy + 'px) scale(' + scale + ')' },
    ],
    { duration: S.fly.duration, easing: S.fly.ease, fill: 'both' }
  );
  await afterAnim(fly, S.fly.duration);

  // 5) 落地：显示页面、隐去开屏头像（侧栏头像位正好接上）、开屏层淡出
  if (navAvatar) navAvatar.style.visibility = 'visible';
  avatar.style.opacity = '0';
  avatar.style.transition = 'none';
  body.classList.remove('is-splashing');

  if (canAnimate(splash)) {
    splash.style.pointerEvents = 'none';
    splash.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: S.fadeOut.duration,
      easing: S.fadeOut.ease,
      fill: 'forwards',
    });
  }

  // 开屏淡出的同时让首屏进场，避免先露出一个空的玻璃框
  if (heroCtl) heroCtl.reveal();

  // 同步开始拉背景图，等它淡入之后菜单再收回边缘
  initBg();
  await wait(S.fadeOut.duration);
  if (splash.parentNode) splash.parentNode.removeChild(splash);

  Promise.race([firstBgReady, wait(MOTION.introTimeout)]).then(() => {
    if (navCtl) setTimeout(() => navCtl.collapse(), MOTION.introDelay);
  });
}

/* ===== 顶部信息栏：本地时间 + 滚动状态 ===== */
function initHeader() {
  const header = document.querySelector('.site-header');
  const clock = document.getElementById('localTime');
  const year = document.getElementById('footerYear');

  if (year) year.textContent = String(new Date().getFullYear());

  let timer = 0;
  function renderClock() {
    if (!clock) return;
    const formatter = new Intl.DateTimeFormat('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    clock.textContent = formatter.format(new Date());
  }

  renderClock();
  timer = window.setInterval(renderClock, 30000);

  function renderHeader() {
    if (header) header.classList.toggle('is-scrolled', window.scrollY > 10);
  }

  renderHeader();
  window.addEventListener('scroll', renderHeader, { passive: true });

  window.addEventListener('pagehide', () => {
    window.clearInterval(timer);
  });
}

/* ===== 关于页目录：滚动时高亮当前章节 ===== */
function initAboutTOC() {
  const aboutPage = document.getElementById('page-about');
  const links = Array.prototype.slice.call(
    document.querySelectorAll('.about__toc nav a')
  );
  const blocks = Array.prototype.slice.call(
    document.querySelectorAll('.about-block[id]')
  );
  if (!aboutPage || !links.length || !blocks.length) return;

  let raf = 0;

  function setActive(id) {
    links.forEach((link) => {
      const isActive = link.getAttribute('href') === '#' + id;
      link.classList.toggle('is-active', isActive);
      if (isActive) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
  }

  function update() {
    raf = 0;
    if (aboutPage.hidden) return;

    const marker = window.scrollY + Math.min(window.innerHeight * 0.34, 320);
    let active = blocks[0].id;

    blocks.forEach((block) => {
      const top = block.getBoundingClientRect().top + window.scrollY;
      if (top <= marker) active = block.id;
    });

    if (
      window.innerHeight + window.scrollY >=
      document.documentElement.scrollHeight - 4
    ) {
      active = blocks[blocks.length - 1].id;
    }

    setActive(active);
  }

  function queueUpdate() {
    if (raf) return;
    raf = window.requestAnimationFrame(update);
  }

  links.forEach((link) => {
    link.addEventListener('click', (event) => {
      const id = link.getAttribute('href');
      const target = id ? document.querySelector(id) : null;
      if (!target) return;

      event.preventDefault();
      const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth';
      target.scrollIntoView({ behavior: behavior, block: 'start' });
      setActive(target.id);
      if (window.history && window.history.replaceState) {
        window.history.replaceState(null, '', id);
      }
    });
  });

  window.addEventListener('scroll', queueUpdate, { passive: true });
  window.addEventListener('resize', queueUpdate);
  update();
}

/* ===== 渲染 ===== */
function render() {}

/* ===== 初始化 ===== */
function init() {
  initHeader();
  const navCtl = initSideNav();
  const heroCtl = initHero();
  initRouter();
  initAboutTOC();
  initBgParallax();
  runSplash(navCtl, heroCtl);
  render();
}

document.addEventListener('DOMContentLoaded', init);
