<?php
/* 热铁盒 PHP 云函数：博客读取 + 阅读计数
   放在站点根目录，文件名 blog.php，访问 /blog.php 即执行。
   KV 数据库：blog（每篇文章一个键 p_<slug>，值是这篇的 JSON）；blog_views（键名 <slug>，值是阅读次数）
   ?action=list            列出全部文章（含正文与阅读数）
   ?action=hit&slug=xxx    阅读数 +1，返回最新数字
   ?action=ping            自检：返回键名列表，排查用
*/

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

$action = isset($_GET['action']) ? (string) $_GET['action'] : 'list';
$FIELDS = ['date', 'time', 'tags', 'cover', 'title', 'intro', 'body'];

function rth_out($data, $code = 200)
{
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function rth_slug($raw)
{
    $s = (string) $raw;
    return preg_match('/^[A-Za-z0-9_-]{1,64}$/', $s) ? $s : '';
}

try {
    $db = new Database('blog');
    $views = new Database('blog_views');

    if ($action === 'ping') {
        $keys = $db->list_keys();
        rth_out(['ok' => true, 'keys' => is_array($keys) ? $keys : []]);
    }

    if ($action === 'list') {
        $keys = $db->list_keys();
        $posts = [];
        if (is_array($keys)) {
            foreach ($keys as $key) {
                if (strpos($key, 'p_') !== 0) {
                    continue;
                }
                $raw = $db->get($key);
                if (!$raw) {
                    continue;
                }
                $post = json_decode($raw, true);
                if (!is_array($post)) {
                    continue; // 值不是合法 JSON 就跳过，不让整页挂掉
                }
                $slug = substr($key, 2);
                $post['slug'] = $slug;
                $v = $views->get($slug);
                $post['views'] = $v === null ? 0 : intval($v);
                foreach ($FIELDS as $f) {
                    if (!isset($post[$f])) {
                        $post[$f] = '';
                    }
                }
                $posts[] = $post;
            }
        }
        usort($posts, function ($a, $b) {
            $c = strcmp((string) $b['date'], (string) $a['date']);
            if ($c !== 0) {
                return $c;
            }
            return strcmp((string) $b['time'], (string) $a['time']);
        });
        rth_out(['ok' => true, 'count' => count($posts), 'posts' => $posts]);
    }

    if ($action === 'hit') {
        $slug = rth_slug(isset($_GET['slug']) ? $_GET['slug'] : '');
        if ($slug === '') {
            rth_out(['ok' => false, 'error' => 'bad_slug'], 400);
        }
        if ($db->get('p_' . $slug) === null) {
            rth_out(['ok' => false, 'error' => 'not_found'], 404);
        }
        $count = intval($views->get($slug));
        $count++;
        $views->set($slug, strval($count));
        rth_out(['ok' => true, 'slug' => $slug, 'views' => $count]);
    }

    rth_out(['ok' => false, 'error' => 'unknown_action'], 400);
} catch (Throwable $e) {
    rth_out(['ok' => false, 'error' => 'server_error'], 500);
}
