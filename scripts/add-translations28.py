import os
LANGS = ['fr','es','tr','de','it','pt','nl','pl','ru','ja','ko','zh']
ROOT = os.path.join(os.path.dirname(__file__), '..', 'src', 'locales')
# Black steel window frames (6 Dec 2026): the Frame setting and its two choices.
# Values use the typographic apostrophe (’) only: the writer below does not
# escape ASCII quotes.
KEYS = {
    'Frame': ['Cadre', 'Marco', 'Çerçeve', 'Rahmen', 'Telaio', 'Caixilho', 'Kozijn', 'Rama', 'Рама', 'フレーム', '프레임', '窗框'],
    'White': ['Blanc', 'Blanco', 'Beyaz', 'Weiß', 'Bianco', 'Branco', 'Wit', 'Biały', 'Белый', 'ホワイト', '화이트', '白色'],
    'Black steel': ['Acier noir', 'Acero negro', 'Siyah çelik', 'Schwarzer Stahl', 'Acciaio nero', 'Aço preto', 'Zwart staal', 'Czarna stal', 'Чёрная сталь', 'ブラックスチール', '블랙 스틸', '黑色钢框'],
}
for i, lang in enumerate(LANGS):
    path = os.path.join(ROOT, f'{lang}.ts')
    src = open(path, encoding='utf-8', newline='').read()
    nl = '\r\n' if '\r\n' in src else '\n'
    added = 0
    for key, vals in KEYS.items():
        assert len(vals) == 12, key
        assert "'" not in key and all("'" not in v for v in vals), key
        bare = key.isidentifier() and f'{nl}  {key}:' in src
        if bare or f"'{key}':" in src or f'"{key}":' in src:
            continue
        idx = src.rstrip().rfind('};')
        src = src[:idx] + f"  '{key}': '{vals[i]}',{nl}}};" + src.rstrip()[idx+2:] + nl
        added += 1
    open(path, 'w', encoding='utf-8', newline='').write(src)
    print(lang, added)
