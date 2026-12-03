# Découpe les figures d'un chapitre dans le PDF et écrit index.json (page, taille).
# Usage : pdftohtml -xml -zoom 1.5 -f <1re page> -l <dernière page> livre.pdf pages   (sans -i)
#         python3 tools/figs.py pages.xml livre.pdf <source>/figs/ch<N> <N> <décalage page PDF -> page du livre>
import re, sys, subprocess, json, os
xml = open(sys.argv[1], encoding='utf-8', errors='replace').read()
pdf, outdir = sys.argv[2], sys.argv[3]
CH = sys.argv[4] if len(sys.argv) > 4 else '11'
OFFSET = int(sys.argv[5]) if len(sys.argv) > 5 else 284
os.makedirs(outdir, exist_ok=True)
pages = re.split(r'(?=<page number=")', xml)[1:]
K = 150/72/1.5   # px par unité xml à 150 dpi
index = {}
for pg in pages:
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
            if dy < -30: continue          # la légende est sous l'image
            dx = 0 if (c['left'] - 40 <= cx <= c['left'] + 460) else abs(cx - (c['left'] + 180))
            d = dy + 2.5*dx
            if d < bd: bd, best = d, c
        if best: groups.setdefault(best['num'], []).append(im)
    for num, g in groups.items():
        x0 = min(i['left'] for i in g) - 4; y0 = min(i['top'] for i in g) - 4
        x1 = max(i['left']+i['w'] for i in g) + 4; y1 = max(i['top']+i['h'] for i in g) + 4
        out = os.path.join(outdir, 'fig-' + num.replace('.', '-'))
        subprocess.run(['pdftoppm', '-f', str(pn), '-l', str(pn), '-r', '150', '-x', str(int(x0*K)), '-y', str(int(y0*K)), '-W', str(int((x1-x0)*K)), '-H', str(int((y1-y0)*K)), '-jpeg', '-jpegopt', 'quality=82', '-singlefile', pdf, out], stderr=subprocess.DEVNULL)
        index[num] = dict(page=pn+OFFSET, panels=len(g), w=int((x1-x0)*K), h=int((y1-y0)*K))
json.dump(index, open(os.path.join(outdir, 'index.json'), 'w'), indent=0)
print(len(index), 'figures')
