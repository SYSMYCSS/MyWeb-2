import os
import numpy as np
from PIL import Image, ImageFilter, ImageEnhance
from collections import defaultdict

SRC = r"D:\设定\头像2{有饰品}.jpg"
OUT_DIR = r"D:\Code\FurryPage\assets\images"
SIZE = 640
COLORS = 28
RDP_EPS = 1.15
MIN_AREA = 18

img = Image.open(SRC).convert("RGB")
w, h = img.size
s = min(w, h)
img = img.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s))
img = img.resize((SIZE, SIZE), Image.LANCZOS).filter(ImageFilter.MedianFilter(5))
img = ImageEnhance.Color(img).enhance(1.22)

q = img.quantize(colors=COLORS, method=Image.FASTOCTREE, dither=Image.NONE)
pal = q.getpalette()
idx = np.array(q, dtype=np.uint8)
counts = np.bincount(idx.ravel(), minlength=COLORS)
order = np.argsort(-counts)


def edges_of(mask):
    """返回该 mask 的边界边集合（像素格点坐标系，单位 1px）"""
    H, W = mask.shape
    P = np.zeros((H + 2, W + 2), dtype=np.bool_)
    P[1:H + 1, 1:W + 1] = mask
    # 竖直边：左右邻居不同
    d = P[:, :-1] != P[:, 1:]
    ii, jj = np.where(d)
    x = jj + 1
    y0 = ii
    vert = np.stack([np.stack([x, y0], 1), np.stack([x, y0 + 1], 1)], 1)  # (N,2,2)
    # 水平边：上下邻居不同
    d2 = P[:-1, :] != P[1:, :]
    ii2, jj2 = np.where(d2)
    y = ii2 + 1
    x0 = jj2
    horz = np.stack([np.stack([x0, y], 1), np.stack([x0 + 1, y], 1)], 1)
    return np.concatenate([vert, horz], 0)


def loops_from(edges):
    segs = [((int(a[0][0]), int(a[0][1])), (int(a[1][0]), int(a[1][1]))) for a in edges]
    adj = defaultdict(list)
    for i, (p, q2) in enumerate(segs):
        adj[p].append(i)
        adj[q2].append(i)
    used = [False] * len(segs)
    loops = []
    for i0 in range(len(segs)):
        if used[i0]:
            continue
        a, b = segs[i0]
        start = a
        used[i0] = True
        pts = [a, b]
        cursor = b
        closed = False
        while True:
            cand = None
            for k in adj[cursor]:
                if used[k]:
                    continue
                s = segs[k]
                other = s[1] if s[0] == cursor else s[0]
                if other == cursor:
                    continue
                cand = (k, other)
                if other == start:
                    closed = True
                    break
            if cand is None:
                break
            k, other = cand
            used[k] = True
            cursor = other
            if other == start:
                closed = True
                break
            pts.append(other)
        # 只保留真正闭合的环：走断的链如果强行 Z 闭合，会拉出长尖角
        if closed and len(pts) >= 4:
            loops.append(pts)
    return loops


def rdp(points, eps):
    pts = np.array(points, dtype=np.float64)
    n = len(pts)
    if n < 3:
        return pts
    keep = np.zeros(n, dtype=bool)
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        s0, e0 = stack.pop()
        if e0 <= s0 + 1:
            continue
        p0 = pts[s0]
        p1 = pts[e0]
        seg = p1 - p0
        L = float(np.hypot(seg[0], seg[1])) or 1e-9
        mid = pts[s0 + 1:e0]
        if len(mid) == 0:
            continue
        dist = np.abs(seg[0] * (mid[:, 1] - p0[1]) - seg[1] * (mid[:, 0] - p0[0])) / L
        m = int(np.argmax(dist))
        if dist[m] > eps:
            k = s0 + 1 + m
            keep[k] = True
            stack.append((s0, k))
            stack.append((k, e0))
    return pts[keep]


def area_of(pts):
    x = pts[:, 0]
    y = pts[:, 1]
    return abs(float(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) / 2.0)


paths = []
total_pts = 0
for ci in order:
    mask = (idx == ci)
    if int(counts[ci]) < MIN_AREA:
        continue
    edges = edges_of(mask)
    loops = loops_from(edges)
    hexc = '#%02x%02x%02x' % (pal[ci * 3], pal[ci * 3 + 1], pal[ci * 3 + 2])
    kept = 0
    for lp in loops:
        sp = rdp(lp, RDP_EPS)
        if len(sp) < 3 or area_of(sp) < MIN_AREA:
            continue
        d = 'M%.1f %.1f' % (sp[0][0], sp[0][1])
        for i in range(1, len(sp)):
            d += 'L%.1f %.1f' % (sp[i][0], sp[i][1])
        d += 'Z'
        paths.append('<path fill="%s" stroke="%s" stroke-width="1.2" stroke-linejoin="round" d="%s"/>' % (hexc, hexc, d))
        kept += 1
        total_pts += len(sp)
    print('color', ci, 'area', int(counts[ci]), 'loops', len(loops), 'kept', kept)

svg = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" width="%d" height="%d">' % (SIZE, SIZE, SIZE, SIZE),
       '<rect width="%d" height="%d" fill="#%02x%02x%02x"/>' % (SIZE, SIZE, pal[order[0] * 3], pal[order[0] * 3 + 1], pal[order[0] * 3 + 2])]
svg.extend(paths)
svg.append('</svg>')
out = '\n'.join(svg)
os.makedirs(OUT_DIR, exist_ok=True)
dest = os.path.join(OUT_DIR, 'avatar.svg')
with open(dest, 'w', encoding='utf-8') as f:
    f.write(out)
print('paths', len(paths), 'pts', total_pts, 'bytes', len(out.encode('utf-8')))
print('->', dest)


