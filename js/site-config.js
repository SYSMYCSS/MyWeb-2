/* =====================================================
   站点配置：改这里就行，不用碰 HTML / JS
   桌面版、手机版读的是同一份（手机版在 ../js/site-config.js）
   ===================================================== */
window.SITE_CONFIG = {
  /* 首屏状态条右侧四个图标对应的地址
     填空字符串 = 点了只弹一句「还没填」，不会跳转；
     qq 填号码（点了复制），email 填邮箱地址（点了发信） */
  social: {
    github: 'https://github.com/SYSMYCSS',
    bilibili: '',                 // 例：'https://space.bilibili.com/123456'
    qq: '1052596524',
    email: ''                     // 例：'ys@example.com'
  },

  /* 工具箱第一项「我的作业」
     enabled 改 false：卡片、浮层、数据一起从页面上消失，这就是一键开关
     items 里一条 = 一个作业目录，目录里放一个 index.html
     链接固定写成 <站点根>/homeworks/<dir>/index.html：
     本地 file:// 下也能直接打开（file:// 打开目录只会列出文件，不会自动用 index.html）
     线上换成 http(s) 后同样有效
     手机版会自动在 base 前面补 ../ */
  homeworks: {
    enabled: true,
    title: '我的作业',
    desc: '课程作业合集，点开看目录',
    base: 'homeworks/',
    items: [
      { name: 'M2-HMW问题卡', desc: '固态电池 M2 问题定义报告', dir: 'm2' },
      { name: 'M3', desc: '固态电池 M3 方案设计报告', dir: 'm3' }
    ]
  }
};
