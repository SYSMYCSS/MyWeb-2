import numpy as np
from PIL import Image, ImageFilter
img = Image.open(r"D:\设定\头像2{有饰品}.jpg").convert('RGB')
w, h = img.size
s = min(w, h)
img = img.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s)).resize((560, 560), Image.LANCZOS).filter(ImageFilter.MedianFilter(3))
q = img.quantize(colors=12, method=Image.MEDIANCUT, dither=Image.NONE)
idx = np.array(q, dtype=np.uint8)
counts = np.bincount(idx.ravel(), minlength=12)
print('counts', counts.tolist())
mask = idx == int(np.argmax(counts))
H, W = mask.shape
C = np.zeros((H + 1, W + 1), dtype=np.bool_)
C[1:, 1:] = mask
a = C[:-1, :-1]; b = C[:-1, 1:]; c = C[1:, 1:]; d = C[1:, :-1]
case = (a.astype(np.uint8) * 8 + b.astype(np.uint8) * 4 + c.astype(np.uint8) * 2 + d.astype(np.uint8))
print('case hist', np.bincount(case.ravel(), minlength=16).tolist())
