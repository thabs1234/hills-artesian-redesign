from PIL import Image

src = Image.open('bottle1.jpg').convert('RGB')
w, h = src.size
px = src.load()
minx, miny, maxx, maxy = w, h, 0, 0
for y in range(0, h, 3):
    for x in range(0, w, 3):
        r, g, b = px[x, y]
        if not (r > 238 and g > 238 and b > 238):
            minx = min(minx, x); maxx = max(maxx, x)
            miny = min(miny, y); maxy = max(maxy, y)

pad = 16
box = (max(0, minx - pad), max(0, miny - pad), min(w, maxx + pad), min(h, maxy + pad))
bottle = src.crop(box)
print('bottle crop', bottle.size)

S = 1200
canvas = Image.new('RGB', (S, S), (222, 233, 240))
ch = int(S * 0.94)
cw = int(bottle.width * ch / bottle.height)
if cw > S * 0.62:
    cw = int(S * 0.62)
    ch = int(bottle.height * cw / bottle.width)
bottle = bottle.resize((cw, ch), Image.LANCZOS)
canvas.paste(bottle, ((S - cw) // 2, (S - ch) // 2))
canvas.save('header-asset.jpg', quality=92)
print('saved', canvas.size, 'bottle', cw, ch)