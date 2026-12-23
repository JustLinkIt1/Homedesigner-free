import os
LANGS = ['fr','es','tr','de','it','pt','nl','pl','ru','ja','ko','zh']
ROOT = os.path.join(os.path.dirname(__file__), '..', 'src', 'locales')
# 3D view: the Exploded view toggle (storeys lift apart, the roof lifts off).
# Typographic apostrophes only: the writer below does not escape quotes.
KEYS = {
    'Exploded view': ['Vue éclatée', 'Vista explosionada', 'Patlatılmış görünüm', 'Explosionsansicht', 'Vista esplosa', 'Vista explodida',
        'Explosieweergave', 'Widok rozstrzelony', 'Разнесённый вид', '分解ビュー', '분해 보기', '分解视图'],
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
