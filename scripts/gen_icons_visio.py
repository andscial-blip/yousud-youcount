#!/usr/bin/env python3
"""Marchio YouCount con l'identità VISIO (scelto da Andrea l'8/12/2026): ricevuta verde profondo con il globo del logo
YouSud (tracciati originali del file in Drive 08.1 Identità visiva, solo il globo, senza scritta) e la spunta gialla.
Genera public/brand/youcount-mark.svg (fondi chiari), youcount-mark-light.svg (fondi scuri), le icone PWA e la favicon.
Richiede rsvg-convert e ImageMagick (convert)."""
import pathlib, subprocess

root = pathlib.Path(__file__).resolve().parent.parent
brand, icons = root / 'public/brand', root / 'public/icons'
GLOBE = (root / 'scripts/visio-globe.svgfrag').read_text().strip()
# palette YouCount (8/12, proposta di Andrea): Slate, Pine, Sand, Mist, Amber
DEEP, GREEN, CREAM, SAGE, YELLOW = '#2C3E50', '#6BAF9B', '#F3E9DC', '#DCE8E6', '#E6B64C'
RECEIPT = 'M18 8 Q18 4 22 4 L78 4 Q82 4 82 8 L82 90 L75 84 L68 90 L61 84 L54 90 L47 84 L40 90 L33 84 L26 90 L18 84 Z'
CHECK = 'M-6 0.5 L-1.5 5 L6.5 -4'


def mark(paper, globe, lines, small=False):
    # versione piccola (favicon 16-32 px): niente righe, spunta più grossa
    out = [f'<path d="{RECEIPT}" fill="{paper}"/>',
           f'<g transform="translate(27,14) scale(0.51)" fill="{globe}">{GLOBE}</g>']
    if not small:
        out.append(f'<path d="M30 66 L46 66 M30 73 L58 73" stroke="{lines}" stroke-width="3" stroke-linecap="round"/>')
    r, s, w = (15, 1.15, 4) if small else (13, 0.95, 3.4)
    out += [f'<circle cx="74" cy="70" r="{r}" fill="{YELLOW}"/>',
            f'<path d="{CHECK}" transform="translate(74,70) scale({s})" fill="none" stroke="{DEEP}" stroke-width="{w}" '
            'stroke-linecap="round" stroke-linejoin="round"/>']
    return ''.join(out)


def svg(body, bg='', vb='0 0 100 100'):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}">{bg}{body}</svg>'


TIGHT = '6 1 88 92'          # la ricevuta occupa x 18-90 (con la spunta), y 4-90
dark, light = mark(DEEP, '#FFFFFF', SAGE), mark(CREAM, '#405A70', '#C9D6DE')
(brand / 'youcount-mark.svg').write_text(svg(dark, vb=TIGHT))
(brand / 'youcount-mark-light.svg').write_text(svg(light, vb=TIGHT))
(brand / 'youcount-mark-small.svg').write_text(svg(mark(DEEP, '#FFFFFF', SAGE, True), vb=TIGHT))


def fit(scale):
    return f'translate({50 - 50 * scale:.2f} {50 - 47 * scale:.2f}) scale({scale})'


BG = f'<rect width="100" height="100" fill="{CREAM}"/>'
icon = svg(f'<g transform="{fit(.86)}">{dark}</g>', f'<rect width="100" height="100" rx="22" fill="{CREAM}"/>')
mask = svg(f'<g transform="{fit(.72)}">{dark}</g>', BG)          # resta nel cerchio sicuro dell'80%
apple = svg(f'<g transform="{fit(.82)}">{dark}</g>', BG)
(icons / 'icon.svg').write_text(icon)
(icons / 'maskable.svg').write_text(mask)
(icons / 'apple.svg').write_text(apple)
for name, src in (('icon', icon), ('maskable', mask)):
    for size in (192, 512):
        subprocess.run(['rsvg-convert', '-w', str(size), '-h', str(size), icons / f'{name}.svg', '-o', icons / f'{name}-{size}.png'], check=True)
subprocess.run(['rsvg-convert', '-w', '180', '-h', '180', icons / 'apple.svg', '-o', icons / 'apple-touch-icon.png'], check=True)
for s in (16, 32, 48):
    src = brand / ('youcount-mark-small.svg' if s <= 32 else 'youcount-mark.svg')
    subprocess.run(['rsvg-convert', '-w', str(s), '-h', str(s), src, '-o', f'/tmp/yc-fav{s}.png'], check=True)
subprocess.run(['convert', '/tmp/yc-fav16.png', '/tmp/yc-fav32.png', '/tmp/yc-fav48.png', root / 'src/app/favicon.ico'], check=True)
print('marchio VISIO e icone generati')
