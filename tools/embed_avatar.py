import base64, io, os
from PIL import Image

SRC = r"D:\设定\头像2{有饰品}.jpg"
OUT_DIR = r"D:\Code\FurryPage\assets\images"
SIZE = 512

img = Image.open(SRC).convert("RGB")
w, h = img.size
s = min(w, h)
img = img.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s))
img = img.resize((SIZE, SIZE), Image.LANCZOS)

buf = io.BytesIO()
img.save(buf, format="WEBP", quality=86, method=6)
b64 = base64.b64encode(buf.getvalue()).decode("ascii")

svg = (
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" '
    'viewBox="0 0 %d %d" width="%d" height="%d">\n' % (SIZE, SIZE, SIZE, SIZE)
    + '<image width="%d" height="%d" xlink:href="data:image/webp;base64,%s"/>\n' % (SIZE, SIZE, b64)
    + '</svg>'
)
dest = os.path.join(OUT_DIR, "avatar-embed.svg")
with open(dest, "w", encoding="utf-8") as f:
    f.write(svg)
print("webp bytes", len(buf.getvalue()), "svg bytes", len(svg.encode()), "->", dest)
