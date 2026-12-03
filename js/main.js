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
  bgCurrent: '',
  bgUrls: [],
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
  bgIn: { duration: 1100, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', zoomFrom: 1.06 },
  navIn: { duration: 240, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)' },
  navOut: { duration: 260, easing: 'cubic-bezier(0.4, 0, 0.25, 1)' },
  introDelay: 900,    // 开屏结束后，菜单停留多久再收回
  introTimeout: 3000, // 首图迟迟不来时的兜底等待
  splash: {
    avatarIn: { duration: 620, delay: 60, ease: 'cubic-bezier(0.16, 1, 0.3, 1)', fromY: -20 },
    textIn: { duration: 620, delay: 340, stagger: 100, ease: 'cubic-bezier(0.16, 1, 0.3, 1)', fromY: 16 },
    hold: 480,          // 名称/话停留时间
    textOut: { duration: 320, ease: 'cubic-bezier(0.4, 0, 1, 1)' },
    fly: { duration: 540, delay: 40, ease: 'cubic-bezier(0.55, 0, 0.22, 1)' },
    fadeOut: { duration: 360, ease: 'cubic-bezier(0.4, 0, 1, 1)' },
  },
  hero: {
    easeOut: 'cubic-bezier(0.16, 1, 0.3, 1)',
    easeSoft: 'cubic-bezier(0.22, 1, 0.36, 1)',
    easeIn: 'cubic-bezier(0.4, 0, 1, 1)',
    countsMs: { views: 1000, projects: 700 },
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
  state.bgCurrent = url;
  state.bgUrls = [url].concat(state.bgUrls.filter((u) => u !== url)).slice(0, 5);

  // 设置面板里的「当前壁纸 / 最近用过」跟着更新
  try {
    document.dispatchEvent(new CustomEvent('fv:bgchange', { detail: { url: url } }));
  } catch (err) {}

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

/* ===== 背景：立刻换一张（设置面板用） ===== */
function requestNextBg() {
  if (state.bgBusy) {
    setTimeout(requestNextBg, 700);
    return false;
  }
  state.bgRetry = 0;
  startBgLoop();      // 手动换过之后，自动换图的 10 分钟重新计时
  loadBg();
  return true;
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

/* ===== 左侧菜单：固定热区触发 + WAAPI 滑入滑出 ===== */
function initSideNav() {
  const nav = document.querySelector('.side-nav');
  const hot = document.querySelector('.nav-hotzone');
  if (!nav) return;

  // 从 CSS 变量读出几何，算出收起时的位移
  const rootStyle = getComputedStyle(document.documentElement);
  const card = parseFloat(rootStyle.getPropertyValue('--nav-card')) || 60;
  const left = parseFloat(rootStyle.getPropertyValue('--nav-left')) || 28;
  const peek = parseFloat(rootStyle.getPropertyValue('--nav-peek')) || 18;
  const closedX = -card - left + peek;

  const OPEN_T = 'translate(0px, -50%)';
  const CLOSED_T = 'translate(' + closedX + 'px, -50%)';

  let slideAnim = null;
  let opened = true;      // 开场就是展开的
  let closeTimer = 0;

  nav.classList.add('is-open');

  function currentTransform() {
    const t = getComputedStyle(nav).transform;
    return t && t !== 'none' ? t : CLOSED_T;
  }

  function slide(open) {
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
    clearTimeout(closeTimer);
    slide(true);
  }

  function closeNavSoon() {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      // 指针仍停在热区或菜单上，就继续保持展开
      if (hot && hot.matches(':hover')) return;
      if (nav.matches(':hover')) return;
      slide(false);
    }, 140);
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

  // 开场结束后由外部调用：收回边缘（指针已经停在菜单上就不收）
  return {
    collapse: function collapse() {
      if (hot && hot.matches(':hover')) return;
      if (nav.matches(':hover')) return;
      slide(false);
    },
    /* 无视指针位置，立刻收起：换页时和旧页离场同一帧起跑 */
    closeNow: function closeNow() {
      clearTimeout(closeTimer);
      slide(false);
    },
    openNow: function openNow() {
      clearTimeout(closeTimer);
      slide(true);
    },
  };
}

/* ===== 首屏：头像/名字/简介/三项数据 各自的进场与离场 ===== */
function initHero() {
  const hero = document.querySelector('#page-home .hero');
  if (!hero) return null;

  const avatar = hero.querySelector('[data-hero="avatar"]');
  const nameEl = hero.querySelector('[data-hero="name"]');
  const brief = hero.querySelector('[data-hero="brief"]');
  const statEls = Array.prototype.slice.call(hero.querySelectorAll('[data-hero="stat"]'));
  const extraEls = Array.prototype.slice.call(hero.querySelectorAll('[data-hero-extra]'));
  const viewsEl = hero.querySelector('[data-count]');
  const projEl = hero.querySelector('[data-stat="projects"] [data-count]');
  const H = MOTION.hero;

  let playing = false;   // 当前是否处于「显示」状态
  let rafs = [];

  function killAnims() {
    [avatar, nameEl, brief].concat(statEls, extraEls).forEach((el) => {
      if (el && el.getAnimations) el.getAnimations().forEach((a) => a.cancel());
    });
  }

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

  // 动画结束后把 clip-path / fill 状态清掉：
  // 否则最后一帧的 inset() 会把文字外发光裁成方框（文字越长切得越明显）
  function settle(el, anim) {
    if (!anim) return null;
    anim.onfinish = () => {
      if (!playing) return;      // 已离场就不要复位
      anim.cancel();
      el.style.opacity = '1';
      el.style.clipPath = 'none';
    };
    return anim;
  }

  function run(el, frames, duration, delay, easing) {
    if (!canAnimate(el)) {
      el.style.opacity = '1';
      el.style.clipPath = 'none';
      return null;
    }
    const anim = el.animate(frames, {
      duration: duration,
      delay: delay,
      easing: easing,
      fill: 'both',
    });
    return settle(el, anim);
  }

  // 终帧留出足够余量，动画过程中光晕也不会被切
  const SOFT_CLIP = 'inset(-48px -28px -48px -28px)';

  function playIn() {
    if (playing) return;
    playing = true;
    hero.classList.remove('is-idle');
    killAnims();
    stopCounts();

    // 头像：从下方轻推 + 缩放 + 去模糊
    run(
      avatar,
      [
        { opacity: 0, transform: 'translateY(18px) scale(0.92)', filter: 'blur(8px)' },
        { opacity: 1, transform: 'translateY(0) scale(1)', filter: 'blur(0px)' },
      ],
      700, 0, H.easeOut
    );

    // 名字：从右侧擦出（裁切 + 轻微位移），比单纯淡入更有骨骼感
    run(
      nameEl,
      [
        { opacity: 0, transform: 'translateX(-18px)', clipPath: 'inset(0 100% 0 0)' },
        { opacity: 1, transform: 'translateX(0px)', clipPath: SOFT_CLIP },
      ],
      660, 120, H.easeSoft
    );

    // 简介：自下浮起 + 去模糊
    run(
      brief,
      [
        { opacity: 0, transform: 'translateY(20px)', filter: 'blur(5px)' },
        { opacity: 1, transform: 'translateY(0)', filter: 'blur(0px)' },
      ],
      640, 260, H.easeOut
    );

    // 三项数据：三种不同来路，逐张错开
    const stats = [
      { el: statEls[0], frames: [
        { opacity: 0, transform: 'translateY(30px) scale(0.97)' },
        { opacity: 1, transform: 'translateY(0) scale(1)' },
      ], delay: 380 },
      { el: statEls[1], frames: [
        { opacity: 0, transform: 'translateX(34px)' },
        { opacity: 1, transform: 'translateX(0px)' },
      ], delay: 480 },
      { el: statEls[2], frames: [
        { opacity: 0, transform: 'translateX(-12px)', clipPath: 'inset(0 0 0 100%)' },
        { opacity: 1, transform: 'translateX(0px)', clipPath: SOFT_CLIP },
      ], delay: 580 },
    ];

    stats.forEach((s) => {
      if (!s.el) return;
      run(s.el, s.frames, 580, s.delay, H.easeSoft);
    });

    // 补充块（状态条 / 工具标签 / 最近在做 / 联络方式）：卡片之后逐块浮起
    extraEls.forEach((el, i) => {
      run(
        el,
        [
          { opacity: 0, transform: 'translateY(22px)', filter: 'blur(6px)' },
          { opacity: 1, transform: 'translateY(0px)', filter: 'blur(0px)' },
        ],
        500, 600 + i * 60, H.easeSoft
      );
    });

    // 数字跟着卡片一起数上去
    const viewsTo = Number(viewsEl && viewsEl.dataset.count) || 0;
    const projTo = Number(projEl && projEl.dataset.count) || 0;
    countTo(viewsEl, viewsTo, H.countsMs.views, 380);
    countTo(projEl, projTo, H.countsMs.projects, 480);
  }

  function playOut() {
    if (!playing) return;
    playing = false;
    stopCounts();
    killAnims();

    // 离场：右侧先撤，再轮到文字，最后头像落下去
    extraEls.forEach((el, i) => {
      run(el, [
        { opacity: 1, transform: 'translateY(0px)', filter: 'blur(0px)' },
        { opacity: 0, transform: 'translateY(12px)', filter: 'blur(5px)' },
      ], 280, i * 45, H.easeIn);
    });

    if (statEls[2]) {
      run(statEls[2], [
        { opacity: 1, clipPath: SOFT_CLIP },
        { opacity: 0, clipPath: 'inset(0 0 0 100%)' },
      ], 340, 0, H.easeIn);
    }
    if (statEls[1]) {
      run(statEls[1], [
        { opacity: 1, transform: 'translateX(0px)' },
        { opacity: 0, transform: 'translateX(30px)' },
      ], 320, 60, H.easeIn);
    }
    if (statEls[0]) {
      run(statEls[0], [
        { opacity: 1, transform: 'translateY(0) scale(1)' },
        { opacity: 0, transform: 'translateY(24px) scale(0.98)' },
      ], 320, 120, H.easeIn);
    }
    run(brief, [
      { opacity: 1, transform: 'translateY(0)', filter: 'blur(0px)' },
      { opacity: 0, transform: 'translateY(14px)', filter: 'blur(4px)' },
    ], 300, 180, H.easeIn);

    run(nameEl, [
      { opacity: 1, transform: 'translateX(0px)', clipPath: SOFT_CLIP },
      { opacity: 0, transform: 'translateX(-12px)', clipPath: 'inset(0 100% 0 0)' },
    ], 320, 230, H.easeIn);

    run(avatar, [
      { opacity: 1, transform: 'translateY(0) scale(1)', filter: 'blur(0px)' },
      { opacity: 0, transform: 'translateY(12px) scale(0.9)', filter: 'blur(6px)' },
    ], 380, 270, H.easeIn);

    // 数字归零，下次进来重新数
    setTimeout(() => {
      if (!playing) {
        if (viewsEl) viewsEl.textContent = '0';
        if (projEl) projEl.textContent = '0';
      }
    }, 660);
  }

  // 换页时由路由控制器显式驱动进场 / 退场
  return {
    reveal: playIn,
    enter: playIn,
    leave: playOut,
    outMs: 760,    // 补充块撤离 + 最后一张卡，取较长的那条链
    inMs: 1300,    // 最后一块补充 600 + 60*3 + 500 ≈ 1280
  };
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

/* ===== 页内换页：当前页整层退场 → 目标页控件依次进场（不开新页、不滚动） ===== */
function initRouter(heroCtl, navCtl) {
  const links = Array.prototype.slice.call(
    document.querySelectorAll('.side-nav__item[data-page]')
  );
  const avatarLink = document.getElementById('navAvatar');
  const pages = {
    home: document.getElementById('page-home'),
    about: document.getElementById('page-about'),
    blog: document.getElementById('page-blog'),
    toolbox: document.getElementById('page-toolbox'),
  };

  const IN = { duration: 560, stagger: 70, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' };
  const OUT = { duration: 320, stagger: 52, easing: 'cubic-bezier(0.4, 0, 1, 1)' };

  let current = 'home';
  let busy = false;

  function itemsOf(page) {
    return Array.prototype.slice.call(page.querySelectorAll('[data-in]'));
  }

  function inFrames(el) {
    const type = el.dataset.in || 'rise';
    const right = el.dataset.dir === 'right';
    const shift = right ? 16 : -16;

    // 中轴竖线：从中心向上下两端生长，退场时收回中心
    if (type === 'axis') {
      return [
        { opacity: 0, transform: 'scaleY(0.02)' },
        { opacity: 1, transform: 'scaleY(1)' },
      ];
    }

    if (type === 'wipe') {
      return [
        {
          opacity: 0,
          transform: 'translateX(' + shift + 'px)',
          clipPath: right ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)',
        },
        // 终帧给足余量：文字外发光不会被裁成方框
        { opacity: 1, transform: 'translateX(0px)', clipPath: 'inset(-48px -28px -48px -28px)' },
      ];
    }
    if (type === 'zoom') {
      return [
        { opacity: 0, transform: 'translateY(10px) scale(0.94)' },
        { opacity: 1, transform: 'translateY(0px) scale(1)' },
      ];
    }
    // panel：关于页那种整块卡片，抬高一点、收一点、从模糊里出来
    if (type === 'panel') {
      return [
        { opacity: 0, transform: 'translateY(34px) scale(0.965)' },
        { opacity: 1, transform: 'translateY(0px) scale(1)' },
      ];
    }
    // rise：自下浮起
    return [
      { opacity: 0, transform: 'translateY(24px)' },
      { opacity: 1, transform: 'translateY(0px)' },
    ];
  }

  function outFrames(el) {
    const type = el.dataset.in || 'rise';
    const right = el.dataset.dir === 'right';
    const shift = right ? 14 : -14;

    // 中轴竖线：收回中心（先亮一下再收，避免看起来是「闪没了」）
    if (type === 'axis') {
      return [
        { opacity: 1, transform: 'scaleY(1)' },
        { opacity: 0, transform: 'scaleY(0.02)' },
      ];
    }

    if (type === 'wipe') {
      return [
        { opacity: 1, transform: 'translateX(0px)', clipPath: 'inset(-48px -28px -48px -28px)' },
        {
          opacity: 0,
          transform: 'translateX(' + shift + 'px)',
          clipPath: right ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)',
        },
      ];
    }
    if (type === 'zoom') {
      return [
        { opacity: 1, transform: 'translateY(0px) scale(1)' },
        { opacity: 0, transform: 'translateY(8px) scale(0.96)' },
      ];
    }
    if (type === 'panel') {
      return [
        { opacity: 1, transform: 'translateY(0px) scale(1)' },
        { opacity: 0, transform: 'translateY(20px) scale(0.97)' },
      ];
    }
    return [
      { opacity: 1, transform: 'translateY(0px)' },
      { opacity: 0, transform: 'translateY(' + (right ? 12 : -12) + 'px)' },
    ];
  }

  /* 内容块上的连接线与圆点：跟着所在块一起「长出来」 */
  function growLink(bubbleEl, delay, dir) {
    const link = bubbleEl.querySelector('.about__link');
    const node = bubbleEl.querySelector('.about__node');
    if (link) {
      link.style.opacity = '0';
      const la = link.animate(
        dir > 0
          ? [
              { opacity: 0, transform: 'translateY(-50%) scaleX(0)' },
              { opacity: 1, transform: 'translateY(-50%) scaleX(1)' },
            ]
          : [
              { opacity: 1, transform: 'translateY(-50%) scaleX(1)' },
              { opacity: 0, transform: 'translateY(-50%) scaleX(0)' },
            ],
        { duration: 420, delay: delay, easing: IN.easing, fill: 'both' }
      );
      la.onfinish = () => {
        la.cancel();
        link.style.opacity = dir > 0 ? '1' : '0';
        link.style.transform = 'translateY(-50%)';
      };
    }
    if (node) {
      node.style.opacity = '0';
      const na = node.animate(
        dir > 0
          ? [{ opacity: 0, scale: '0.4' }, { opacity: 1, scale: '1' }]
          : [{ opacity: 1, scale: '1' }, { opacity: 0, scale: '0.4' }],
        { duration: 380, delay: delay + 40, easing: IN.easing, fill: 'both' }
      );
      na.onfinish = () => {
        na.cancel();
        node.style.opacity = dir > 0 ? '1' : '0';
        node.style.scale = '';
      };
    }
  }

  function enterPage(page) {
    const els = itemsOf(page);
    els.forEach((el, i) => {
      if (!canAnimate(el)) {
        el.style.opacity = '1';
        el.style.clipPath = 'none';
        return;
      }
      // 中轴竖线走得比内容慢一点，让它像「先划出一条轴」
      const isAxis = el.dataset.in === 'axis';
      const dur = isAxis ? 720 : IN.duration;
      const a = el.animate(inFrames(el), {
        duration: dur,
        delay: i * IN.stagger,
        easing: IN.easing,
        fill: 'both',
      });
      // 演完清掉裁切，光晕恢复自由扩散（文字越长越明显，必须清）
      a.onfinish = () => {
        a.cancel();
        el.style.opacity = '1';
        el.style.clipPath = 'none';
      };

      if (el.classList.contains('about__bubble')) {
        growLink(el, i * IN.stagger + 120, 1);
      }
    });
    return (els.length ? (els.length - 1) * IN.stagger : 0) + IN.duration;
  }

  function leavePage(page) {
    const els = itemsOf(page);
    els.forEach((el, i) => {
      if (!canAnimate(el)) {
        el.style.opacity = '0';
        return;
      }
      const delay = (els.length - 1 - i) * OUT.stagger;   // 后进先出
      el.getAnimations().forEach((a) => a.cancel());
      el.animate(outFrames(el), {
        duration: OUT.duration,
        delay: delay,
        easing: OUT.easing,
        fill: 'both',
      });

      if (el.classList.contains('about__bubble')) {
        growLink(el, 0, -1);
      }
    });
    return (els.length ? (els.length - 1) * OUT.stagger : 0) + OUT.duration;
  }

  function setCurrent() {
    links.forEach((a) => a.classList.toggle('is-current', a.dataset.page === current));
  }

  async function go(key) {
    if (busy) return;
    if (key === current) return;
    const fromKey = current;
    const fromPage = pages[fromKey];
    const toPage = pages[key];
    if (!toPage || toPage === fromPage) return;

    busy = true;

    /* 高亮同一帧切过来：按钮立刻亮起，不等页面演完 —— 菜单只管指示，不跟着收 */
    current = key;
    setCurrent();

    // 1) 当前页整层退出，等它演完再换
    let outMs;
    if (fromKey === 'home' && heroCtl) {
      heroCtl.leave();
      outMs = heroCtl.outMs;
    } else {
      outMs = leavePage(fromPage);
    }
    await wait(outMs);

    fromPage.hidden = true;
    fromPage.classList.remove('is-active');

    // 2) 目标页上台，控件依次进场
    toPage.hidden = false;
    toPage.classList.add('is-active');
    /* 页内滚动（简介页）每次进来都回到顶部 */
    if (toPage.scrollTop) toPage.scrollTop = 0;

    if (key === 'home' && heroCtl) {
      heroCtl.enter();
      await wait(heroCtl.inMs);
    } else {
      await wait(enterPage(toPage));
    }

    busy = false;
  }

  links.forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      go(a.dataset.page);
    });
  });

  if (avatarLink) {
    avatarLink.addEventListener('click', (e) => {
      e.preventDefault();
      go('home');
    });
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

  // 开屏撤走的同时开始拉背景图，等它淡入之后菜单再收回边缘
  initBg();
  await wait(S.fadeOut.duration);
  if (splash.parentNode) splash.parentNode.removeChild(splash);

  // 开屏撤走后，首屏各项依次进场
  if (heroCtl) heroCtl.reveal();

  Promise.race([firstBgReady, wait(MOTION.introTimeout)]).then(() => {
    if (navCtl) setTimeout(() => navCtl.collapse(), MOTION.introDelay);
  });
}

/* ===== 博客：文章数据 =====
   数据来自热铁盒 KV（见 js/blog-data.js 的 loadBlog），本地打开时用同一份占位数据兜底 */
const BLOG_COVER_FALLBACK = 'https://api.furry.ist/furry-img/?mode=large';

let BLOG_POSTS = window.BLOG_POSTS || [];

/* ===== 博客：富文本解析 ===== */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/* 行内：粗体 / 删除线 / 斜体 / 细体 可以任意叠加，顺序保证 <strong><em> 互不打断 */
function inlineRich(text) {
  let s = escapeHtml(text);
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/~~(.+?)~~/g, '<del>$1</del>');
  s = s.replace(/_(.+?)_/g, '<em>$1</em>');
  s = s.replace(/--(.+?)--/g, '<span class="rt--light">$1</span>');
  s = s.replace(
    /\[(.+?)\]\((https?:[^)\s]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
  );
  return s;
}

function renderRich(source) {
  const frag = document.createDocumentFragment();
  const lines = String(source || '').replace(/\r\n?/g, '\n').split('\n');
  let para = [];

  function flushPara() {
    if (!para.length) return;
    const p = document.createElement('p');
    p.innerHTML = inlineRich(para.join(' '));
    frag.appendChild(p);
    para = [];
  }

  function addImage(url, alt) {
    const fig = document.createElement('figure');
    const img = document.createElement('img');
    img.src = url;
    img.alt = alt || '';
    img.loading = 'lazy';
    img.decoding = 'async';
    fig.appendChild(img);
    if (alt) {
      const cap = document.createElement('figcaption');
      cap.textContent = alt;
      fig.appendChild(cap);
    }
    frag.appendChild(fig);
  }

  lines.forEach((raw) => {
    const line = raw.trim();
    if (!line) {
      flushPara();
      return;
    }

    // *1* / *2* / *3* 三级标题
    const head = line.match(/^\*(\d)\*\s*(.*)$/);
    if (head) {
      flushPara();
      const level = Math.min(3, Math.max(1, Number(head[1])));
      const tag = level === 1 ? 'h2' : level === 2 ? 'h3' : 'h4';
      const el = document.createElement(tag);
      el.innerHTML = inlineRich(head[2] || '');
      frag.appendChild(el);
      return;
    }

    // 图片：![说明](链接)
    const imgMd = line.match(/^!\[(.*?)\]\((.+?)\)$/);
    if (imgMd) {
      flushPara();
      addImage(imgMd[2], imgMd[1]);
      return;
    }

    // 图片：!链接!
    const imgBare = line.match(/^!\s*(https?:\/\/[^\s!]+)\s*!$/);
    if (imgBare) {
      flushPara();
      addImage(imgBare[1], '');
      return;
    }

    para.push(line);
  });

  flushPara();
  return frag;
}

/* ===== 自绘滚动条：跟随内容高度计算滑块，可拖拽、可点轨道跳转 ===== */
function initCustomScrollbar(scroller, opts) {
  if (!scroller || !scroller.parentElement) return null;

  const options = opts || {};
  /* host：滚动条挂在谁身上（默认滚动容器的父级）；fixed：贴视口右侧，不随页内滚动 */
  const host = options.fixed ? document.body : options.host || scroller.parentElement;
  const track = document.createElement('div');
  track.className = 'scroll-bar';
  if (options.fixed) track.classList.add('scroll-bar--fixed');
  track.setAttribute('aria-hidden', 'true');
  const thumb = document.createElement('div');
  thumb.className = 'scroll-bar__thumb';
  track.appendChild(thumb);
  host.appendChild(track);

  let dragging = false;
  let dragStartY = 0;
  let dragStartTop = 0;
  let hideTimer = 0;

  function metrics() {
    const vh = scroller.clientHeight;
    const sh = scroller.scrollHeight;
    const trackH = track.clientHeight;
    if (!vh || !trackH || sh <= vh + 1) return null;
    const thumbH = Math.max(28, Math.round((trackH * vh) / sh));
    return { vh, sh, trackH, thumbH, max: Math.max(1, trackH - thumbH) };
  }

  function sync() {
    const m = metrics();
    if (!m) {
      track.classList.remove('is-on');
      return;
    }
    const progress = scroller.scrollTop / (m.sh - m.vh);
    thumb.style.height = m.thumbH + 'px';
    thumb.style.transform = 'translateY(' + Math.round(progress * m.max) + 'px)';
    track.classList.add('is-on');

    /* 空闲后自动淡出，鼠标停在区域内或拖拽时保持可见 */
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (dragging) return;
      if (host.matches(':hover')) return;
      track.classList.remove('is-on');
    }, 1600);
  }

  function wake() {
    sync();
  }

  scroller.addEventListener('scroll', wake, { passive: true });

  host.addEventListener('pointerenter', () => {
    clearTimeout(hideTimer);
    sync();
  });

  host.addEventListener('pointerleave', () => {
    if (dragging) return;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => track.classList.remove('is-on'), 500);
  });

  thumb.addEventListener('pointerdown', (e) => {
    const m = metrics();
    if (!m) return;
    e.preventDefault();
    dragging = true;
    dragStartY = e.clientY;
    dragStartTop = scroller.scrollTop;
    track.classList.add('is-dragging');
    thumb.setPointerCapture(e.pointerId);
  });

  thumb.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const m = metrics();
    if (!m) return;
    const delta = e.clientY - dragStartY;
    scroller.scrollTop = dragStartTop + (delta / m.max) * (m.sh - m.vh);
    sync();
  });

  thumb.addEventListener('pointerup', (e) => {
    dragging = false;
    track.classList.remove('is-dragging');
    if (thumb.hasPointerCapture(e.pointerId)) thumb.releasePointerCapture(e.pointerId);
  });

  /* 点轨道空白处：跳到对应位置 */
  track.addEventListener('pointerdown', (e) => {
    if (e.target === thumb) return;
    const m = metrics();
    if (!m) return;
    const rect = track.getBoundingClientRect();
    const y = e.clientY - rect.top - m.thumbH / 2;
    scroller.scrollTop = (y / m.max) * (m.sh - m.vh);
    wake();
  });

  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => sync());
    ro.observe(scroller);
    ro.observe(track);
  }

  if (typeof MutationObserver === 'function') {
    const mo = new MutationObserver(() => sync());
    mo.observe(scroller, { childList: true, subtree: true });
  }

  requestAnimationFrame(sync);

  return { sync, track };
}

/* ===== 博客：列表 + 页内详情 ===== */
async function initBlog() {
  const page = document.getElementById('page-blog');
  if (!page) return;

  const listEl = document.getElementById('blogList');
  const postsEl = document.getElementById('blogPosts');
  const detail = document.getElementById('blogDetail');
  const backBtn = document.getElementById('blogBack');
  const dTitle = document.getElementById('blogDetailTitle');
  const dMeta = document.getElementById('blogDetailMeta');
  const dBody = document.getElementById('blogDetailBody');
  const countEl = page.querySelector('.blog__count');
  const dHead = detail && detail.querySelector('.blog-detail__head');
  if (!listEl || !postsEl || !detail || !dBody) return;

  /* 从 KV 拉文章；云函数没上线就退回本地占位数据，页面不会空着 */
  BLOG_POSTS = await (typeof window.loadBlog === 'function' ? window.loadBlog() : BLOG_POSTS);

  const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';
  const EASE_IN = 'cubic-bezier(0.4, 0, 1, 1)';

  let busy = false;

  if (countEl) countEl.textContent = '共 ' + BLOG_POSTS.length + ' 篇';

  /* 列表：按天分组的时间轴，一条一行（压扁的卡片） */
  const dayLabel = (day) => {
    const parts = String(day || '').split('-');
    return parts.length >= 3 ? parts[1] + '.' + parts[2] : String(day || '');
  };
  const weekOf = (day) => {
    const d = new Date(String(day || '') + 'T00:00:00');
    if (isNaN(d.getTime())) return '';
    return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
  };

  const groups = [];
  BLOG_POSTS.slice()
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .forEach((post) => {
      const day = post.date || '';
      const last = groups[groups.length - 1];
      if (last && last.day === day) last.posts.push(post);
      else groups.push({ day, posts: [post] });
    });

  const timeline = document.createElement('div');
  timeline.className = 'timeline';

  const rail = document.createElement('span');
  rail.className = 'timeline__rail';
  rail.setAttribute('aria-hidden', 'true');
  timeline.appendChild(rail);

  groups.forEach((group) => {
    const dayEl = document.createElement('section');
    dayEl.className = 'tl-day';

    const head = document.createElement('div');
    head.className = 'tl-day__head';

    const label = document.createElement('span');
    label.className = 'tl-day__label';
    label.textContent = dayLabel(group.day);

    const mark = document.createElement('span');
    mark.className = 'tl-day__mark';
    mark.setAttribute('aria-hidden', 'true');

    const dayMeta = document.createElement('span');
    dayMeta.className = 'tl-day__meta';
    dayMeta.textContent = [weekOf(group.day), group.posts.length + ' 篇'].filter(Boolean).join(' · ');

    head.appendChild(label);
    head.appendChild(mark);
    head.appendChild(dayMeta);

    const items = document.createElement('div');
    items.className = 'tl-day__items';

    group.posts.forEach((post) => {
      const idx = BLOG_POSTS.indexOf(post);

      const item = document.createElement('div');
      item.className = 'tl-item';
      item.setAttribute('data-in', 'rise');

      const time = document.createElement('span');
      time.className = 'tl-item__time';
      time.textContent = post.time || '';

      const railCell = document.createElement('span');
      railCell.className = 'tl-item__rail';
      railCell.setAttribute('aria-hidden', 'true');
      const dot = document.createElement('span');
      dot.className = 'tl-item__dot';
      const branch = document.createElement('span');
      branch.className = 'tl-item__branch';
      railCell.appendChild(dot);
      railCell.appendChild(branch);

      const article = document.createElement('article');
      article.className = 'post';
      article.setAttribute('role', 'button');
      article.setAttribute('tabindex', '0');
      article.setAttribute('aria-label', '阅读：' + post.title);

      const body = document.createElement('div');
      body.className = 'post__body';

      const title = document.createElement('h2');
      title.className = 'post__title';
      title.textContent = post.title;

      const intro = document.createElement('p');
      intro.className = 'post__intro';
      intro.innerHTML = inlineRich(post.intro || '');

      const meta = document.createElement('div');
      meta.className = 'post__meta';
      meta.textContent = [post.tags || '', post.views ? post.views + ' 阅读' : ''].filter(Boolean).join(' · ');

      body.appendChild(title);
      body.appendChild(intro);
      body.appendChild(meta);

      const film = document.createElement('div');
      film.className = 'post__film';
      const img = document.createElement('img');
      img.src = post.cover || BLOG_COVER_FALLBACK;
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      film.appendChild(img);

      article.appendChild(film);
      article.appendChild(body);

      const open = () => openDetail(idx);
      article.addEventListener('click', open);
      article.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open();
        }
      });

      item.appendChild(time);
      item.appendChild(railCell);
      item.appendChild(article);
      items.appendChild(item);
    });

    dayEl.appendChild(head);
    dayEl.appendChild(items);
    timeline.appendChild(dayEl);
  });

  postsEl.appendChild(timeline);

  /* 需要滚动的两个区域都换成自绘滚动条 */
  const listBar = initCustomScrollbar(postsEl);
  const detailBar = initCustomScrollbar(dBody);

  function rowsOf() {
    return Array.prototype.slice.call(postsEl.querySelectorAll('.tl-item'));
  }

  function metaLine(post) {
    const views = post.views ? post.views + ' 次阅读' : '';
    return [post.date, post.time, post.tags, views].filter(Boolean).join(' · ');
  }

  function fillDetail(post) {
    dTitle.textContent = post.title;
    dMeta.textContent = metaLine(post);
    dBody.innerHTML = '';
    const rt = document.createElement('div');
    rt.className = 'rt';
    rt.appendChild(renderRich(post.body || post.intro || ''));
    dBody.appendChild(rt);
    dBody.scrollTop = 0;
    if (detailBar) detailBar.sync();
  }

  function detailParts() {
    return [dHead, dTitle, dBody].filter(Boolean);
  }

  function clearDetailStyles() {
    detailParts().forEach((el) => {
      el.style.opacity = '';
      el.style.transform = '';
    });
  }

  async function openDetail(i) {
    const post = BLOG_POSTS[i];
    if (!post || busy) return;
    busy = true;

    /* 记一次阅读：同一个标签页里同一篇只记一次，数字回来就地把标题下面那行换掉 */
    if (typeof window.blogHit === 'function') {
      window.blogHit(post.slug).then((views) => {
        if (typeof views === 'number') {
          post.views = views;
          dMeta.textContent = metaLine(post);
        }
      });
    }

    const rows = rowsOf();
    rows.forEach((el, idx) => {
      const a = el.animate(
        [
          { opacity: 1, transform: 'translateY(0px)' },
          { opacity: 0, transform: 'translateY(-8px)' },
        ],
        {
          duration: 240,
          delay: (rows.length - 1 - idx) * 45,
          easing: EASE_IN,
          fill: 'both',
        }
      );
      a.onfinish = () => {
        a.cancel();
        el.style.opacity = '0';
      };
    });

    await wait((rows.length - 1) * 45 + 240);

    listEl.hidden = true;
    rows.forEach((el) => {
      el.style.opacity = '';
    });

    detail.hidden = false;
    fillDetail(post);

    detailParts().forEach((el, idx) => {
      const a = el.animate(
        [
          { opacity: 0, transform: 'translateY(' + (idx === 1 ? 18 : 10) + 'px)' },
          { opacity: 1, transform: 'translateY(0px)' },
        ],
        { duration: 560, delay: idx * 90, easing: EASE, fill: 'both' }
      );
      a.onfinish = () => {
        a.cancel();
        el.style.opacity = '1';
        el.style.transform = 'none';
      };
    });

    busy = false;
  }

  async function closeDetail() {
    if (busy || detail.hidden) return;
    busy = true;

    detailParts().forEach((el, idx) => {
      const a = el.animate(
        [
          { opacity: 1, transform: 'translateY(0px)' },
          { opacity: 0, transform: 'translateY(-10px)' },
        ],
        { duration: 280, delay: idx * 50, easing: EASE_IN, fill: 'both' }
      );
      a.onfinish = () => {
        a.cancel();
        el.style.opacity = '0';
      };
    });

    await wait(detailParts().length * 50 + 280);

    detail.hidden = true;
    clearDetailStyles();
    dBody.scrollTop = 0;
    listEl.hidden = false;
    if (listBar) listBar.sync();

    const rows = rowsOf();
    rows.forEach((el, idx) => {
      el.style.opacity = '0';
      const a = el.animate(
        [
          { opacity: 0, transform: 'translateY(10px)' },
          { opacity: 1, transform: 'translateY(0px)' },
        ],
        { duration: 440, delay: idx * 60, easing: EASE, fill: 'both' }
      );
      a.onfinish = () => {
        a.cancel();
        el.style.opacity = '1';
        el.style.transform = 'none';
      };
    });

    busy = false;
  }

  /* 离开博客页前静默复位，下次进来一定是列表 */
  function resetToList() {
    if (detail.hidden) return;
    detail.hidden = true;
    clearDetailStyles();
    listEl.hidden = false;
    dBody.scrollTop = 0;
    busy = false;
  }

  if (backBtn) backBtn.addEventListener('click', closeDetail);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeDetail();
  });

  document.addEventListener(
    'click',
    (e) => {
      const nav = e.target.closest('.side-nav__item, [data-goto], .brand, .side-nav__avatar');
      if (!nav) return;
      const key = nav.dataset.page || nav.dataset.goto || 'home';
      if (key !== 'blog') resetToList();
    },
    true
  );

  return { openDetail, closeDetail, resetToList };
}

/* ===== 渲染 ===== */
function render() {}

/* ===== 小提示：复制、空链接之类共用一条 ===== */
function siteToast(msg) {
  let el = document.getElementById('siteToast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'siteToast';
    el.className = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add('is-on');
  clearTimeout(siteToast._timer);
  siteToast._timer = setTimeout(() => el.classList.remove('is-on'), 1700);
}

/* 复制文本：优先剪贴板 API，失败退回 textarea 选中复制 */
function copyToClipboard(text, done) {
  const finish = (ok) => { if (typeof done === 'function') done(ok); };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => finish(true), () => finish(legacyCopy()));
    return;
  }
  finish(legacyCopy());

  function legacyCopy() {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:-1000px;left:0;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }
}

/* ===== 首屏状态条右侧：四个联络图标（只露图标，名字放悬停提示） ===== */
function initSocial() {
  const cfg = (window.SITE_CONFIG && window.SITE_CONFIG.social) || {};
  const NAMES = { github: 'GitHub', bilibili: 'B 站', qq: 'QQ', email: '邮箱' };

  document.querySelectorAll('[data-social]').forEach((btn) => {
    const key = btn.dataset.social;
    btn.addEventListener('click', () => {
      if (key === 'qq') {
        const qq = String(cfg.qq || '').trim();
        if (!qq) { siteToast('QQ 号还没填'); return; }
        copyToClipboard(qq, (ok) => siteToast(ok ? 'QQ 已复制：' + qq : '复制失败，手动选一下吧'));
        return;
      }
      if (key === 'email') {
        const mail = String(cfg.email || '').trim();
        if (!mail) { siteToast('邮箱还没填'); return; }
        location.href = 'mailto:' + mail;
        return;
      }
      const url = String(cfg[key] || '').trim();
      if (!url) { siteToast(NAMES[key] + '链接还没填'); return; }
      window.open(url, '_blank', 'noopener');
    });
  });

  // 切到手机版：在当前标签页记一位，再进 mobile/
  const toMobile = document.getElementById('toMobile');
  const toMobile2 = document.getElementById('toMobile2');
  [toMobile, toMobile2].filter(Boolean).forEach((el) => {
    el.addEventListener('click', () => {
      try { sessionStorage.setItem('fv-view', 'mobile'); } catch (err) {}
    });
  });
}

/* ===== 工具箱：第一张卡是「我的作业」，开一个小浮层放目录 =====
   显隐、标题、目录都读 js/site-config.js 里的 SITE_CONFIG.homeworks，
   enabled 改成 false 就把这张卡和数据一起关掉。 ===== */
function initToolbox() {
  const cfg = (window.SITE_CONFIG && window.SITE_CONFIG.homeworks) || {};
  const card = document.getElementById('homeworkCard');
  const btn = document.getElementById('homeworkBtn');
  const sheet = document.getElementById('homeworkSheet');
  const list = document.getElementById('homeworkList');
  if (!card || !sheet || !list) return;

  if (!cfg.enabled) {
    card.remove();
    sheet.remove();
    return;
  }

  // 默认藏在 HTML 里的 hidden 由开关点亮
  card.hidden = false;

  const title = cfg.title || '我的作业';
  const desc = cfg.desc || '课程作业合集，点开看目录';
  const titleEl = card.querySelector('.tool-card__title');
  const descEl = card.querySelector('.tool-card__desc');
  const sheetTitle = document.getElementById('homeworkSheetTitle');
  if (titleEl) titleEl.textContent = title;
  if (descEl) descEl.textContent = desc;
  if (sheetTitle) sheetTitle.textContent = title;
  if (btn) btn.setAttribute('aria-label', title);

  const items = Array.isArray(cfg.items) ? cfg.items : [];
  if (!items.length) {
    const empty = document.createElement('p');
    empty.className = 'sheet__empty';
    empty.textContent = '目录还空着：把作业放进 homeworks/ 之后，在 site-config.js 里加一条就行。';
    list.appendChild(empty);
  } else {
    items.forEach((it) => {
      const dir = String(it.dir || '').replace(/^\/+|\/+$/g, '');
      if (!dir) return;
      const a = document.createElement('a');
      a.className = 'sheet__item';
      a.href = (cfg.base || 'homeworks/') + dir + '/index.html';
      a.target = '_blank';
      a.rel = 'noopener';

      const body = document.createElement('span');
      body.className = 'sheet__item-body';
      const name = document.createElement('span');
      name.className = 'sheet__item-name';
      name.textContent = it.name || dir;
      const sub = document.createElement('span');
      sub.className = 'sheet__item-desc';
      sub.textContent = it.desc || '';
      body.appendChild(name);
      body.appendChild(sub);

      const arrow = document.createElement('span');
      arrow.className = 'sheet__item-go';
      arrow.textContent = '→';

      a.appendChild(body);
      a.appendChild(arrow);
      list.appendChild(a);
    });
  }

  let closing = false;
  let timer = 0;

  function open() {
    window.clearTimeout(timer);
    closing = false;
    sheet.hidden = false;
    requestAnimationFrame(() => sheet.classList.add('is-open'));
  }

  function close() {
    if (sheet.hidden || closing) return;
    closing = true;
    sheet.classList.remove('is-open');
    timer = window.setTimeout(() => {
      sheet.hidden = true;
      closing = false;
    }, 240);
  }

  if (btn) btn.addEventListener('click', open);
  sheet.querySelectorAll('[data-sheet-close]').forEach((el) => el.addEventListener('click', close));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !sheet.hidden) close();
  });
}

/* ===== 主题切换：菜单最下面那个圆钮 + 设置面板里的两段选择器 ===== */
let themeCtl = null;

function initTheme() {
  const rootEl = document.documentElement;
  const btn = document.getElementById('themeToggle');
  const seg = document.getElementById('themeSeg');

  const isDark = () => rootEl.dataset.theme === 'dark';

  function paint() {
    const dark = isDark();
    if (btn) {
      btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
      const label = dark ? '切换到亮色主题' : '切换到暗色主题';
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
    }
    if (seg) {
      seg.querySelectorAll('[data-theme-set]').forEach((b) => {
        const on = (b.dataset.themeSet === 'dark') === dark;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
  }

  function apply(dark, persist) {
    if (dark) rootEl.dataset.theme = 'dark';
    else delete rootEl.dataset.theme;
    if (persist !== false) {
      try { localStorage.setItem('furryTheme', dark ? 'dark' : 'light'); } catch (err) {}
    }
    paint();
  }

  paint();

  if (btn) {
    btn.addEventListener('click', () => apply(!isDark()));
  }

  if (seg) {
    seg.addEventListener('click', (e) => {
      const b = e.target.closest('[data-theme-set]');
      if (!b) return;
      const dark = b.dataset.themeSet === 'dark';
      if (dark !== isDark()) apply(dark);
    });
  }

  themeCtl = { isDark, set: apply };
}

/* ===== 背景设置：遮罩程度 / 模糊程度 / 当前壁纸预览与切换 ===== */
function initBgSettings() {
  const root = document.documentElement;
  const scrimRange = document.getElementById('scrimRange');
  const scrimValue = document.getElementById('scrimValue');
  const blurRange = document.getElementById('blurRange');
  const blurValue = document.getElementById('blurValue');
  const preview = document.getElementById('bgPreview');
  const previewImg = document.getElementById('bgPreviewImg');
  const previewHint = document.getElementById('bgPreviewHint');
  const nextBtn = document.getElementById('bgNext');
  const strip = document.getElementById('bgStrip');
  if (!scrimRange || !blurRange) return;

  const KEY_SCRIM = 'furryBgScrim';
  const KEY_BLUR = 'furryBgBlur';

  function stored(key, min, max) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return null;
      const n = Number(raw);
      if (!Number.isFinite(n)) return null;
      return Math.min(max, Math.max(min, Math.round(n)));
    } catch (err) {
      return null;
    }
  }

  /* ---------- 遮罩：0–100% ---------- */
  const cssScrim = Math.round(parseFloat(getComputedStyle(root).getPropertyValue('--bg-scrim-alpha')) || 25);
  let scrim = stored(KEY_SCRIM, 0, 100);
  if (scrim === null) scrim = Math.min(100, Math.max(0, cssScrim));
  else root.style.setProperty('--bg-scrim-alpha', scrim + '%');

  scrimRange.value = String(scrim);
  scrimValue.textContent = scrim + '%';

  scrimRange.addEventListener('input', () => {
    const v = Math.min(100, Math.max(0, Math.round(Number(scrimRange.value) || 0)));
    scrimValue.textContent = v + '%';
    root.style.setProperty('--bg-scrim-alpha', v + '%');
    try { localStorage.setItem(KEY_SCRIM, String(v)); } catch (err) {}
  });

  /* ---------- 模糊：0–20px ---------- */
  let blur = stored(KEY_BLUR, 0, 20);
  if (blur === null) blur = 0;
  root.style.setProperty('--bg-blur', blur + 'px');
  blurRange.value = String(blur);
  blurValue.textContent = blur + 'px';

  blurRange.addEventListener('input', () => {
    const v = Math.min(20, Math.max(0, Math.round(Number(blurRange.value) || 0)));
    blurValue.textContent = v + 'px';
    root.style.setProperty('--bg-blur', v + 'px');
    try { localStorage.setItem(KEY_BLUR, String(v)); } catch (err) {}
  });

  /* ---------- 当前壁纸 ---------- */
  function paintPreview(url) {
    if (!url || !preview || !previewImg) return;
    preview.href = url;
    preview.classList.remove('is-ready');
    if (previewHint) previewHint.textContent = '壁纸加载中…';
    previewImg.onload = () => preview.classList.add('is-ready');
    previewImg.onerror = () => {
      preview.classList.remove('is-ready');
      if (previewHint) previewHint.textContent = '壁纸加载失败';
    };
    previewImg.src = url;
    paintStrip();
  }

  function paintStrip() {
    if (!strip) return;
    strip.innerHTML = '';
    const rest = (state.bgUrls || []).slice(1, 5);
    rest.forEach((url) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'wallpaper__thumb';
      btn.title = '切换到这张壁纸';
      btn.setAttribute('aria-label', '切换到最近用过的这张壁纸');
      const im = new Image();
      im.alt = '';
      im.loading = 'lazy';
      im.src = url;
      btn.appendChild(im);
      btn.addEventListener('click', () => {
        applyBg(url);
        startBgLoop();
      });
      strip.appendChild(btn);
    });
  }

  document.addEventListener('fv:bgchange', (e) => {
    paintPreview(e.detail && e.detail.url);
  });
  if (state.bgCurrent) paintPreview(state.bgCurrent);

  /* ---------- 换一张 ---------- */
  function resetNext() {
    if (!nextBtn) return;
    nextBtn.disabled = false;
    nextBtn.textContent = '换一张';
  }

  if (nextBtn) {
    nextBtn.addEventListener('click', () => {
      nextBtn.disabled = true;
      nextBtn.textContent = '换图中…';
      requestNextBg();
      setTimeout(resetNext, 9000);
    });
  }
  document.addEventListener('fv:bgchange', resetNext);
}

/* ===== 设置面板：齿轮打开，遮罩 / X / Esc 收起 ===== */
function initSettings() {
  const sheet = document.getElementById('settingsSheet');
  if (!sheet) return;

  const triggers = [document.getElementById('settingsBtn')].filter(Boolean);
  let closing = false;
  let timer = 0;

  function open() {
    window.clearTimeout(timer);
    closing = false;
    if (themeCtl) themeCtl.set(themeCtl.isDark(), false);
    sheet.hidden = false;
    requestAnimationFrame(() => sheet.classList.add('is-open'));
  }

  function close() {
    if (sheet.hidden || closing) return;
    closing = true;
    sheet.classList.remove('is-open');
    timer = window.setTimeout(() => {
      sheet.hidden = true;
      closing = false;
    }, 240);
  }

  triggers.forEach((t) => t.addEventListener('click', open));
  sheet.querySelectorAll('[data-sheet-close]').forEach((el) => el.addEventListener('click', close));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !sheet.hidden) close();
  });
}

/* ===== 关于页：进场、错位、光标跟随 =====
   页面级进出场交给路由器（四张卡都挂了 data-in="zoom"，跟着页头一起依次上台）；
   这里负责页内细节：标签 / 胶囊每次进来依次冒出来，正文比卡片晚一拍，
   鼠标扫过卡片时柔光跟手、卡片轻微侧转。 */
function initLightbox() {
  const box = document.getElementById('lightbox');
  if (!box) return;
  const img = document.getElementById('lightboxImg');
  const cap = document.getElementById('lightboxCaption');
  const closeBtn = box.querySelector('.lightbox__close');
  let opener = null;

  function open(btn) {
    const src = btn.getAttribute('data-lightbox');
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

  document.addEventListener('click', (e) => {
    const trigger = e.target.closest('[data-lightbox]');
    if (trigger) {
      e.preventDefault();
      open(trigger);
      return;
    }
    if (e.target.closest('[data-lightbox-close]')) close();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !box.hidden) close();
  });
}

function initAbout() {
  const page = document.getElementById('page-about');
  if (!page) return;
  const panels = Array.prototype.slice.call(page.querySelectorAll('.ab-panel'));
  const idBlock = page.querySelector('.about__id');
  const card = page.querySelector('.about__card');
  if (!panels.length) return;

  // 标签和胶囊各自排个队，错开冒出来
  Array.prototype.forEach.call(page.querySelectorAll('.about__tag'), (el, i) => {
    el.style.setProperty('--i', i);
  });
  Array.prototype.forEach.call(page.querySelectorAll('.about__card .chip'), (el, i) => {
    el.style.setProperty('--i', i);
  });

  panels.forEach((el, i) => {
    el.style.setProperty('--panel-delay', i * 60 + 'ms');
  });

  // 每次进来重放一遍：点亮顶部两块 + 让卡片里的正文依次落下来
  let shown = false;

  function wake() {
    if (shown || page.hidden) return;
    shown = true;
    requestAnimationFrame(() => {
      if (idBlock) idBlock.classList.add('is-awake');
      if (card) card.classList.add('is-awake');
      panels.forEach((p) => p.classList.add('is-in'));
    });
  }

  function reset() {
    if (!page.hidden) return;
    // 等退场动画演完再复位，免得文字提前消失
    setTimeout(() => {
      if (!page.hidden) return;
      shown = false;
      panels.forEach((p) => p.classList.remove('is-in'));
      if (idBlock) idBlock.classList.remove('is-awake');
      if (card) card.classList.remove('is-awake');
    }, 400);
  }

  if (!page.hidden) wake();
  new MutationObserver(() => {
    if (page.hidden) reset();
    else wake();
  }).observe(page, { attributes: true, attributeFilter: ['hidden'] });

  // 鼠标在页面上移动：卡片里的光斑跟手，卡片跟着轻微侧转
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
    let raf = 0;
    let lastX = 0;
    let lastY = 0;

    function paint() {
      raf = 0;
      panels.forEach((panel) => {
        const r = panel.getBoundingClientRect();
        if (!r.width || !r.height) return;
        const px = (lastX - r.left) / r.width;
        const py = (lastY - r.top) / r.height;
        panel.style.setProperty('--mx', Math.round(px * 100) + '%');
        panel.style.setProperty('--my', Math.round(py * 100) + '%');
        panel.style.setProperty('--rot', ((px - 0.5) * 1.6).toFixed(2) + 'deg');
      });
    }

    page.addEventListener('pointermove', (e) => {
      lastX = e.clientX;
      lastY = e.clientY;
      if (!raf) raf = requestAnimationFrame(paint);
    }, { passive: true });

    page.addEventListener('pointerleave', () => {
      panels.forEach((panel) => panel.style.setProperty('--rot', '0deg'));
    });
  }
}

function init() {
  initTheme();
  initSettings();
  initBgSettings();
  const navCtl = initSideNav();
  const heroCtl = initHero();
  initBlog();
  initRouter(heroCtl, navCtl);
  initBgParallax();
  initSocial();
  initToolbox();
  initAbout();
  initLightbox();
  /* 简介页内容超过一屏时纵向滚动，滚动条同样自绘（贴视口右侧） */
  initCustomScrollbar(document.getElementById('page-about'), { fixed: true });
  runSplash(navCtl, heroCtl);
  render();
}

document.addEventListener('DOMContentLoaded', init);

