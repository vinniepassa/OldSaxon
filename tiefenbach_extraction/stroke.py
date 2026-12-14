"""Bold or not: median-ish horizontal stroke width of the (first) headword, right 60% (the bold base after a light prefix)."""
import json, sys, numpy as np
from PIL import Image
R = json.load(open(sys.argv[1]))
cache = {}
out = []
for r in R:
    p = r['page']
    if p not in cache:
        cache.clear(); cache[p] = np.array(Image.open(f'imgs/{p:03d}.png').convert('L')) < 128
    c = cache[p][r['y0']:r['y1'], r['hx0']:max(r['first_x1'], r['hx0'] + 10)]
    w = c.shape[1]
    c = c[:, int(w * 0.4):] if w > 60 else c
    runs = []
    for row in c:
        d = np.diff(np.concatenate([[0], row.astype(np.int8), [0]]))
        s = np.where(d == 1)[0]; e = np.where(d == -1)[0]
        runs.extend((e - s).tolist())
    runs = [x for x in runs if x < 40]
    out.append(float(np.mean(runs)) if runs else 0.0)
json.dump(out, open(sys.argv[2], 'w'))
print(np.histogram(out, bins=16))
