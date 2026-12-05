# Repère les figures d'un chapitre : page du livre et cadre (en points PDF, origine en haut à gauche).
# Le fichier XML vient de : pdftohtml -xml -zoom 1.5 -f <1re page> -l <dernière page> livre.pdf pages
# Usage : python3 figindex.py pages.xml <chapitre> <décalage page PDF -> page du livre> <sortie.json>
import re, sys, json
xml = open(sys.argv[1], encoding='utf-8', errors='replace').read()
CH, OFFSET, out = sys.argv[2], int(sys.argv[3]), sys.argv[4]
Z = 1.5
index = {}
for pg in re.split(r'(?=<page number=")', xml)[1:]:
    pn = int(re.match(r'<page number="(\d+)"', pg).group(1))
    imgs = [dict(top=int(t), left=int(l), w=int(w), h=int(h)) for t, l, w, h in re.findall(r'<image top="(-?\d+)" left="(-?\d+)" width="(\d+)" height="(\d+)"', pg)]
    caps = []
    for t, l, w, h, txt in re.findall(r'<text top="(\d+)" left="(\d+)" width="(\d+)" height="(\d+)"[^>]*>(.*?)</text>', pg):
        plain = re.sub(r'<[^>]+>', '', txt).replace('&#160;', ' ')
        m = re.match(r'\s*Fig\.\s*(' + re.escape(CH) + r'\.\d+)', plain)
        if m: caps.append(dict(num=m.group(1), top=int(t), left=int(l)))
    if not imgs or not caps: continue
    groups = {}
    for im in imgs:
        if im['w'] < 60 or im['h'] < 40: continue
        cx = im['left'] + im['w']/2; bottom = im['top'] + im['h']
        best, bd = None, 1e9
        for c in caps:
            dy = c['top'] - bottom
            if dy < -30: continue
            dx = 0 if (c['left'] - 40 <= cx <= c['left'] + 460) else abs(cx - (c['left'] + 180))
            d = dy + 2.5*dx
            if d < bd: bd, best = d, c
        if best: groups.setdefault(best['num'], []).append(im)
    for num, g in groups.items():
        x0 = min(i['left'] for i in g) - 4; y0 = min(i['top'] for i in g) - 4
        x1 = max(i['left']+i['w'] for i in g) + 4; y1 = max(i['top']+i['h'] for i in g) + 4
        index[num] = dict(page=pn+OFFSET, box=[round(v/Z, 1) for v in (x0, y0, x1, y1)])
json.dump(index, open(out, 'w'))
print(CH, len(index), 'figures')
