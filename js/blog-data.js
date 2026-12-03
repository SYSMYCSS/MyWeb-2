/* ===== 博客数据：桌面版与手机版共用这一份 =====
   线上：页面通过 blog.php 云函数从热铁盒 KV 数据库 `blog` 读取（键名 p_<slug>，值是这篇文章的 JSON）。
   本地：直接双击 index.html 时不会发请求，用下面这份占位数据兜底，改样式时也能正常预览。
   每篇字段：slug / date / time / tags / cover / title / intro / body（body 用纯文本 + 富文本语法）
*/
/* 云函数地址：桌面版在站根目录，手机版在 /mobile/ 下，所以要按当前路径往上退一层 */
window.BLOG_API = (function () {
  var path = (location.pathname || '').replace(/\\/g, '/');
  return path.indexOf('/mobile/') >= 0 ? '../blog.php' : 'blog.php';
})();

window.BLOG_POSTS = [
  {
    slug: 'ph1',
    date: '2026-11-25',
    time: '21:40',
    tags: '占位 · 随笔',
    cover: 'https://picsum.photos/seed/furry-f1/900/1200',  // 留空 = 用背景 API；也可以填任意图片直链
    title: '第一篇占位：这个页面怎么长出来的',
    intro: '这里是占位简介，一句话交代这篇在写什么，列表里只显示一行，超出会自动省略。',
    body: [
      '*1*正文语法演示',
      '这一段用来看行内样式：**这是粗体**，_这是斜体_，**_粗斜叠加_**，~~这是删除线~~，--这是细体--，还能叠成~~**加粗删除**~~。',
      '空一行就是新的一段。段落之间不用写任何标记。',
      '*2*二级标题',
      '下面插一张图，单独一行用感叹号包住链接就行：',
      '!https://picsum.photos/seed/furryblog1/1200/620!',
      '*3*三级标题',
      '也可以写成带说明的形式，下面这一行就是：',
      '![底片示例](https://picsum.photos/seed/furryblog2/1200/620)',
      '图片说明会显示在图片下方。链接也支持 [文字](https://example.com) 这种写法。',
    ].join('\n'),
  },
  {
    slug: 'ph2',
    date: '2026-11-25',
    time: '11:05',
    tags: '记录 · 尾巴',
    cover: 'https://picsum.photos/seed/furry-f0/900/1200',
    title: '第零篇占位：同一天的第二条',
    intro: '占位简介，用来演示同一天里可以挂多条，时间轴会在同一天下面继续往下排枝丫。',
    body: [
      '*1*同一天的两条',
      '占位正文。时间轴按天分组，同一天的条目共用一个日期标签，各自带时间与枝丫。',
      '~~删除线示例~~，--细体示例--，**粗体示例**，_斜体示例_。',
    ].join('\n'),
  },
  {
    slug: 'ph3',
    date: '2026-11-18',
    time: '19:20',
    tags: '动效 · 界面',
    cover: 'https://picsum.photos/seed/furry-f2/900/1200',
    title: '第二篇占位：动效的取舍',
    intro: '占位简介第二段。这里可以写这篇的重点，比如为什么入场要慢、退场要快。',
    body: [
      '*1*慢与快的边界',
      '占位正文。**柔和**来自缓动曲线的长尾，_快_来自更短的时长，两者不冲突。',
      '~~这一句先留着当删除线的例子~~，--这一句是细体--。',
      '*2*一些细节',
      '退场永远比进场快，因为人对「消失」的耐心更低。',
    ].join('\n'),
  },
  {
    slug: 'ph4',
    date: '2026-11-09',
    time: '09:15',
    tags: '排版 · 记录',
    cover: 'https://picsum.photos/seed/furry-f3/900/1200',
    title: '第三篇占位：图片与排版的语法',
    intro: '占位简介第三段，说明这一篇主要是语法备忘，正式内容之后再替换。',
    body: [
      '*1*常用写法',
      '`*1*` 一级标题，`*2*` 二级，`*3*` 三级；粗体 `**文字**`，斜体 `_文字_`，删除线 `~~文字~~`，细体 `--文字--`。',
      '*2*图片',
      '图片两种写法，单独成行即可：`!链接!` 或 `![说明](链接)`。',
      '!https://picsum.photos/seed/furryblog3/1200/560!',
    ].join('\n'),
  },
];

/* 读文章列表：线上走云函数，本地用手上这份兜底 */
window.loadBlog = function () {
  if (location.protocol === 'file:' || !window.BLOG_API) return Promise.resolve(window.BLOG_POSTS);
  return fetch(window.BLOG_API + '?action=list', { cache: 'no-store' })
    .then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    })
    .then(function (data) {
      if (!data || !data.ok || !Array.isArray(data.posts)) throw new Error('payload');
      window.BLOG_POSTS = data.posts.map(function (p) {
        p.views = Number(p.views) || 0;
        return p;
      });
      return window.BLOG_POSTS;
    })
    .catch(function (err) {
      // 云函数没上线/没数据库时，页面照样能看，只是不计数
      console.warn('[blog] 云函数不可用，先用本地占位数据：', err && err.message ? err.message : err);
      return window.BLOG_POSTS;
    });
};

/* 打开文章时记一次阅读：同一个标签页里同一篇只记一次，避免来回点把数字刷高 */
window.blogHit = function (slug) {
  if (!slug) return Promise.resolve(null);
  if (location.protocol === 'file:' || !window.BLOG_API) return Promise.resolve(null);
  try {
    var seen = JSON.parse(sessionStorage.getItem('fv-blog-read') || '[]');
    if (seen.indexOf(slug) >= 0) return Promise.resolve(null);
    seen.push(slug);
    sessionStorage.setItem('fv-blog-read', JSON.stringify(seen));
  } catch (err) {}
  return fetch(window.BLOG_API + '?action=hit&slug=' + encodeURIComponent(slug), { cache: 'no-store' })
    .then(function (res) {
      return res.ok ? res.json() : null;
    })
    .then(function (data) {
      return data && data.ok && typeof data.views === 'number' ? data.views : null;
    })
    .catch(function () {
      return null;
    });
};
