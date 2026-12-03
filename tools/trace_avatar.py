import sys, os, math, json
import numpy as np
from PIL import Image, ImageFilter

SRC = r"D:\设定\头像2{有饰品}.jpg"
OUT_DIR = r"D:\Code\FurryPage\assets\images"
SIZE = 560
COLORS = 12
RDP_EPS = 1.1
MIN_AREA = 24

img = Image.open(SRC).convert("RGB")
w, h = img.size
side = min(w, h)
# 居中裁正方形
left = (w - side) // 2
top = (h - side) // 2
img = img.crop((left, top, left + side, top + side))
img = img.resize((SIZE, SIZE), Image.LANCZOS)
img = img.filter(ImageFilter.MedianFilter(3))

q = img.quantize(colors=COLORS, method=Image.MEDIANCUT, dither=Image.NONE)
pal = q.getpalette()
idx = np.array(q, dtype=np.uint8)

counts = np.bincount(idx.ravel(), minlength=COLORS)
order = np.argsort(-counts)

def marching(mask):
    """vectorised marching squares -> list of (x0,y0,x1,y1) in pixel coords (2x ints)"""
    H, W = mask.shape
    C = np.zeros((H + 1, W + 1), dtype=np.bool_)
    C[1:, 1:] = mask
    a = C[:-1, :-1]; b = C[:-1, 1:]; c = C[1:, 1:]; d = C[1:, :-1]
    case = (a.astype(np.uint8) * 8 + b.astype(np.uint8) * 4 + c.astype(np.uint8) * 2 + d.astype(np.uint8) * 1)
    segs = []
    def add(cvec, p0, p1):
        ii, jj = np.where(cvec)
        X = jj.astype(np.int32); Y = ii.astype(np.int32)
        segs.append((X * 2 + p0[0], Y * 2 + p0[1], X * 2 + p1[0], Y * 2 + p1[1]))
    L = (0, 1); T = (1, 0); R = (2, 1); B = (1, 2)
    pats = {
        1: [(L, T)],
        2: [(T, R)],
        3: [(L, R)],
        4: [(R, B)],
        5: [(L, T), (R, B)],
        6: [(T, B)],
        7: [(L, B)],
        8: [(B, L)],
        9: [(T, B)],
        10: [(T, R), (B, L)],
        11: [(R, B)],
        12: [(R, L)],
        13: [(T, R)],
        14: [(L, T)],
    }
    for k, pairs in pats.items():
        cv = case == k
        for p0, p1 in pairs:
            add(cv, p0, p1)
    x0 = np.concatenate([s[0] for s in segs])
    y0 = np.concatenate([s[1] for s in segs])
    x1 = np.concatenate([s[2] for s in segs])
    y1 = np.concatenate([s[3] for s in segs])
    return x0, y0, x1, y1

def loops_from(x0, y0, x1, y1):
    from collections import defaultdict
    segs = [(int(x0[i]), int(y0[i]), int(x1[i]), int(y1[i])) for i in range(len(x0))]
    adj = defaultdict(list)
    for i, (ax, ay, bx, by) in enumerate(segs):
        adj[(ax, ay)].append(i)
        adj[(bx, by)].append(i)
    used = np.zeros(len(segs), dtype=bool)
    loops = []
    for i0 in range(len(segs)):
        if used[i0]:
            continue
        ax, ay, bx, by = segs[i0]
        start = (ax, ay)
        used[i0] = True
        loop = [start, (bx, by)]
        cursor = (bx, by)
        while len(loop) < 500000:
            nxt = None
            for k in adj[cursor]:
                if used[k]:
                    continue
                s = segs[k]
                other = (s[2], s[3]) if (s[0], s[1]) == cursor else (s[0], s[1])
                if other == cursor:
                    continue
                nxt = (k, other)
                if other == start:
                    break
            if nxt is None:
                break
            used[nxt[0]] = True
            cursor = nxt[1]
            if cursor == start:
                break
            loop.append(cursor)
        if len(loop) >= 4:
            # 去重连续重复点
            clean = [loop[0]]
            for p in loop[1:]:
                if p != clean[-1]:
                    clean.append(p)
            if len(clean) >= 4:
                loops.append(clean)
    return loops

def rdp(points, eps):
    if len(points) < 3:
        return points
    pts = np.array(points, dtype=np.float64)
    keep = np.zeros(len(pts), dtype=bool)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        s, e = stack.pop()
        if e <= s + 1:
            continue
        p0 = pts[s]; p1 = pts[e]
        seg = p1 - p0
        L = np.hypot(*(seg)) or 1e-9
        d = pts[s + 1:e]
        dist = np.abs(seg[0] * (d[:, 1] - p0[1]) - seg[1] * (d[:, 0] - p0[0])) / L
        if len(dist) == 0:
            continue
        m = np.argmax(dist)
        if dist[m] > eps:
            k = s + 1 + m
            keep[k] = True
            stack.append((s, k))
            stack.append((k, e))
    sel = pts[keep]
    return [(float(x) / 2.0, float(y) / 2.0) for x, y in sel]

paths = []
total_pts = 0
for ci in order:
    mask = idx == ci
    area = int(counts[ci])
    if area < MIN_AREA:
        continue
    x0, y0, x1, y1 = marching(mask)
    loops = loops_from(x0, y0, x1, y1)
    print('color', ci, 'area', area, 'segs', len(x0), 'loops', len(loops), 'lens', [len(l) for l in loops][:6])
    col = (pal[ci * 3], pal[ci * 3 + 1], pal[ci * 3 + 2])
    hexc = '#%02x%02x%02x' % col
    for lp in loops:
        if len(lp) < 8:
            continue
        simp = rdp(lp, RDP_EPS)
        if len(simp) < 3:
            continue
        # 面积过滤
        ar = 0.0
        for i in range(len(simp)):
            x_a, y_a = simp[i]
            x_b, y_b = simp[(i + 1) % len(simp)]
            ar += x_a * y_b - x_b * y_a
        if abs(ar) / 2.0 < MIN_AREA:
            continue
        pts = ' '.join(('%.1f %.1f' % (p[0], p[1])) for p in simp)
        # 用绝对坐标的 M + L
        first = simp[0]
        d = 'M%.1f %.1f' % (first[0], first[1])
        for i in range(1, len(simp)):
            d += 'L%.1f %.1f' % (simp[i][0], simp[i][1])
        d += 'Z'
        paths.append('<path fill="%s" d="%s"/>' % (hexc, d))
        total_pts += len(simp)

svg = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" width="%d" height="%d">' % (SIZE, SIZE, SIZE, SIZE)]
svg.append('<rect width="%d" height="%d" fill="#ffffff"/>' % (SIZE, SIZE))
svg.extend(paths)
svg.append('</svg>')
out = '\n'.join(svg)
os.makedirs(OUT_DIR, exist_ok=True)
dest = os.path.join(OUT_DIR, 'avatar.svg')
with open(dest, 'w', encoding='utf-8') as f:
    f.write(out)
print('paths', len(paths), 'pts', total_pts, 'bytes', len(out.encode('utf-8')))
print('->', dest)
