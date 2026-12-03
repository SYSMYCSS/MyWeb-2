<?php
/* 一次性导入：把现有 4 篇占位文章写进 KV 数据库 blog。传完、跑过一次就可以把这个文件删掉。
   用法：先在浏览器打开 /seed-blog.php?run=1，看到写入清单后再删掉本文件。
   重复运行是安全的：只会覆盖同名的 p_<slug> 键，不会动阅读数。
*/

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

if (!isset($_GET['run']) || $_GET['run'] !== '1') {
    http_response_code(400);
    echo json_encode(['ok' => false, 'error' => 'add_run_1_to_url'], JSON_UNESCAPED_UNICODE);
    exit;
}

function seed_post($slug, $date, $time, $tags, $cover, $title, $intro, $bodyLines)
{
    return [
        'slug' => $slug,
        'date' => $date,
        'time' => $time,
        'tags' => $tags,
        'cover' => $cover,
        'title' => $title,
        'intro' => $intro,
        'body' => implode("\n", $bodyLines),
    ];
}

$posts = [
    seed_post(
        'ph1',
        '2026-11-25',
        '21:40',
        '占位 · 随笔',
        'https://picsum.photos/seed/furry-f1/900/1200',
        '第一篇占位：这个页面怎么长出来的',
        '这里是占位简介，一句话交代这篇在写什么，列表里只显示一行，超出会自动省略。',
        [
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
        ]
    ),
    seed_post(
        'ph2',
        '2026-11-25',
        '11:05',
        '记录 · 尾巴',
        'https://picsum.photos/seed/furry-f0/900/1200',
        '第零篇占位：同一天的第二条',
        '占位简介，用来演示同一天里可以挂多条，时间轴会在同一天下面继续往下排枝丫。',
        [
            '*1*同一天的两条',
            '占位正文。时间轴按天分组，同一天的条目共用一个日期标签，各自带时间与枝丫。',
            '~~删除线示例~~，--细体示例--，**粗体示例**，_斜体示例_。',
        ]
    ),
    seed_post(
        'ph3',
        '2026-11-18',
        '19:20',
        '动效 · 界面',
        'https://picsum.photos/seed/furry-f2/900/1200',
        '第二篇占位：动效的取舍',
        '占位简介第二段。这里可以写这篇的重点，比如为什么入场要慢、退场要快。',
        [
            '*1*慢与快的边界',
            '占位正文。**柔和**来自缓动曲线的长尾，_快_来自更短的时长，两者不冲突。',
            '~~这一句先留着当删除线的例子~~，--这一句是细体--。',
            '*2*一些细节',
            '退场永远比进场快，因为人对「消失」的耐心更低。',
        ]
    ),
    seed_post(
        'ph4',
        '2026-11-09',
        '09:15',
        '排版 · 记录',
        'https://picsum.photos/seed/furry-f3/900/1200',
        '第三篇占位：图片与排版的语法',
        '占位简介第三段，说明这一篇主要是语法备忘，正式内容之后再替换。',
        [
            '*1*常用写法',
            '`*1*` 一级标题，`*2*` 二级，`*3*` 三级；粗体 `**文字**`，斜体 `_文字_`，删除线 `~~文字~~`，细体 `--文字--`。',
            '*2*图片',
            '图片两种写法，单独成行即可：`!链接!` 或 `![说明](链接)`。',
            '!https://picsum.photos/seed/furryblog3/1200/560!',
        ]
    ),
];

$written = [];
$failed = [];

try {
    $db = new Database('blog');
    foreach ($posts as $post) {
        $key = 'p_' . $post['slug'];
        $json = json_encode($post, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $db->set($key, $json);
        $written[] = $key;
    }
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => 'server_error', 'written' => $written], JSON_UNESCAPED_UNICODE);
    exit;
}

echo json_encode([
    'ok' => true,
    'written' => $written,
    'next' => '打开 /blog.php?action=list 确认能读到，确认无误后删除 seed-blog.php',
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
