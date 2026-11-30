# Generates the sample illustrations used by the synthetic preview (CC0).
# Deterministic: the same seed always produces the same files. Not used in production.
#   python3 scripts/fixtures/make-images.py fixtures/site/images
import sys, math, random
from PIL import Image, ImageDraw, ImageFilter

OUT = sys.argv[1] if len(sys.argv) > 1 else 'fixtures/site/images'
INK, PAPER, VER = (18, 20, 24), (250, 248, 244), (225, 70, 43)

def grain(im, amount=10, seed=1):
    rnd = random.Random(seed); px = im.load(); w, h = im.size
    for _ in range(w * h // 6):
        x, y = rnd.randrange(w), rnd.randrange(h); r, g, b = px[x, y][:3]; d = rnd.randint(-amount, amount)
        px[x, y] = (max(0, min(255, r + d)), max(0, min(255, g + d)), max(0, min(255, b + d)))
    return im

def vgrad(w, h, top, bottom):
    im = Image.new('RGB', (w, h)); d = ImageDraw.Draw(im)
    for y in range(h):
        t = y / (h - 1); d.line([(0, y), (w, y)], fill=tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3)))
    return im

def observatory(w=1600, h=2000):
    im = vgrad(w, h, (10, 14, 34), (44, 52, 96)); d = ImageDraw.Draw(im); rnd = random.Random(7)
    for _ in range(420):
        x, y, r = rnd.randrange(w), rnd.randrange(int(h * 0.72)), rnd.choice([1, 1, 1, 2, 2, 3])
        c = rnd.randint(150, 255); d.ellipse([x - r, y - r, x + r, y + r], fill=(c, c, min(255, c + 20)))
    hy = int(h * 0.74)
    sun = Image.new('RGBA', (w, h)); sd = ImageDraw.Draw(sun)
    for i in range(30, 0, -1):
        a = int(10 + 6 * (30 - i)); rr = 230 + i * 14
        sd.ellipse([w // 2 - rr, hy - rr, w // 2 + rr, hy + rr], fill=(225, 70, 43, max(0, min(255, a // 3))))
    sun = sun.filter(ImageFilter.GaussianBlur(30)); im.paste(sun, (0, 0), sun); d = ImageDraw.Draw(im)
    d.pieslice([w // 2 - 230, hy - 230, w // 2 + 230, hy + 230], 180, 360, fill=VER)
    d.rectangle([0, hy, w, h], fill=(16, 18, 24)); d.rectangle([0, hy - 6, w, hy + 6], fill=(240, 236, 228))
    # spacecraft silhouette: body, two panels, dish
    cx, cy = int(w * 0.5), int(h * 0.36)
    d.rectangle([cx - 70, cy - 90, cx + 70, cy + 90], fill=(236, 232, 224))
    for s in (-1, 1):
        x0 = cx + s * 90; x1 = cx + s * 470
        d.rectangle([min(x0, x1), cy - 55, max(x0, x1), cy + 55], fill=(52, 70, 140))
        for k in range(1, 6):
            xx = x0 + (x1 - x0) * k / 6; d.line([(xx, cy - 55), (xx, cy + 55)], fill=(30, 40, 90), width=4)
        d.line([(cx + s * 70, cy), (x0, cy)], fill=(200, 196, 188), width=8)
    d.pieslice([cx - 110, cy - 250, cx + 110, cy - 30], 180, 360, fill=(220, 214, 204))
    d.line([(cx, cy - 140), (cx, cy - 90)], fill=(220, 214, 204), width=8)
    return grain(im, 8, 2)

def cup(w=1600, h=1067):
    im = Image.new('RGB', (w, h), (122, 62, 38)); d = ImageDraw.Draw(im)
    for i in range(0, w, 56): d.rectangle([i, 0, i + 28, h], fill=(132, 70, 44))
    d.ellipse([w * .18, h * .30, w * .82, h * .98], fill=(176, 40, 28))
    d.ellipse([w * .24, h * .38, w * .76, h * .86], fill=(150, 30, 22))
    d.ellipse([w * .31, h * .20, w * .69, h * .62], fill=(196, 48, 32))
    d.ellipse([w * .34, h * .23, w * .66, h * .55], fill=(84, 44, 24))
    d.ellipse([w * .37, h * .26, w * .63, h * .50], fill=(166, 110, 64))
    d.ellipse([w * .44, h * .32, w * .56, h * .42], fill=(196, 150, 100))
    d.line([(w * .70, h * .70), (w * .92, h * .40)], fill=(210, 206, 200), width=26)
    d.ellipse([w * .88, h * .32, w * .96, h * .44], fill=(210, 206, 200))
    return grain(im, 10, 3)

def trade(w=1600, h=1000):
    im = vgrad(w, h, (226, 232, 226), (198, 214, 206)); d = ImageDraw.Draw(im)
    hy = int(h * .66); d.rectangle([0, hy, w, h], fill=(14, 107, 97))
    for i, col in enumerate([(14, 107, 97), (86, 160, 150), (161, 38, 56), (135, 82, 0)]):
        r = 220 + i * 120; d.arc([w * .5 - r, hy - r, w * .5 + r, hy + r], 180, 360, fill=col, width=34)
    d.pieslice([w * .5 - 120, hy - 120, w * .5 + 120, hy + 120], 180, 360, fill=VER)
    for k in range(9): d.rectangle([60 + k * 170, hy + 40 + (k % 3) * 60, 60 + k * 170 + 120, hy + 70 + (k % 3) * 60], fill=(10, 80, 72))
    return grain(im, 7, 4)

def flowering(w=1600, h=1200):
    im = Image.new('RGB', (w, h), (30, 64, 60)); d = ImageDraw.Draw(im); cx, cy = w // 2, h // 2
    for ring, (n, rad, col) in enumerate([(14, 520, (244, 170, 120)), (12, 400, (250, 190, 140)), (10, 280, (252, 210, 160)), (8, 160, (250, 226, 180))]):
        for k in range(n):
            a = 2 * math.pi * k / n + ring * .2; px, py = cx + math.cos(a) * rad * .55, cy + math.sin(a) * rad * .55
            pet = Image.new('RGBA', (w, h)); pd = ImageDraw.Draw(pet)
            pd.ellipse([px - rad * .28, py - rad * .16, px + rad * .28, py + rad * .16], fill=col + (235,))
            pet = pet.rotate(-math.degrees(a), center=(px, py)); im.paste(pet, (0, 0), pet)
    d = ImageDraw.Draw(im); d.ellipse([cx - 70, cy - 70, cx + 70, cy + 70], fill=(200, 110, 50))
    return grain(im.filter(ImageFilter.GaussianBlur(1.2)), 8, 5)

def circuit(w=1600, h=1067):
    im = Image.new('RGB', (w, h), (12, 36, 38)); d = ImageDraw.Draw(im); rnd = random.Random(11)
    for _ in range(140):
        x, y = rnd.randrange(w), rnd.randrange(h); L = rnd.randint(80, 360); col = rnd.choice([(196, 160, 72), (150, 120, 60), (90, 130, 120)])
        if rnd.random() < .5: d.line([(x, y), (x + L, y), (x + L, y + rnd.choice([-60, 60]))], fill=col, width=4)
        else: d.line([(x, y), (x, y + L), (x + rnd.choice([-60, 60]), y + L)], fill=col, width=4)
        d.ellipse([x - 7, y - 7, x + 7, y + 7], fill=col)
    cx, cy = w // 2, h // 2
    d.rectangle([cx - 230, cy - 230, cx + 230, cy + 230], fill=(40, 46, 52))
    d.rectangle([cx - 170, cy - 170, cx + 170, cy + 170], fill=(70, 76, 84))
    for k in range(14):
        o = -200 + k * 31
        for (x0, y0, x1, y1) in [(cx + o, cy - 230, cx + o, cy - 280), (cx + o, cy + 230, cx + o, cy + 280), (cx - 230, cy + o, cx - 280, cy + o), (cx + 230, cy + o, cx + 280, cy + o)]:
            d.line([(x0, y0), (x1, y1)], fill=(196, 160, 72), width=8)
    return grain(im.filter(ImageFilter.GaussianBlur(.8)), 8, 6)

for name, fn in [('observatory', observatory), ('cup', cup), ('trade', trade), ('flowering', flowering), ('circuit', circuit)]:
    im = fn()
    for wd in (1600, 800):
        r = im if wd == im.width else im.resize((wd, round(im.height * wd / im.width)), Image.LANCZOS)
        r.save(f'{OUT}/{name}-{wd}.webp', 'WEBP', quality=78, method=6)
    print(name, im.size)
