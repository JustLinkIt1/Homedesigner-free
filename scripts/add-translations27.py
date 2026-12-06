import os
LANGS = ['fr','es','tr','de','it','pt','nl','pl','ru','ja','ko','zh']
ROOT = os.path.join(os.path.dirname(__file__), '..', 'src', 'locales')
# Spanish oak front door (6 Dec 2026): catalogue name and the style label.
# Values use the typographic apostrophe (’) only: the writer below does not
# escape ASCII quotes.
KEYS = {
    'Spanish Oak Front Door': [
        'Porte d’entrée espagnole en chêne', 'Puerta de entrada de roble rústica', 'İspanyol meşe giriş kapısı', 'Spanische Eichen-Haustür',
        'Porta d’ingresso spagnola in rovere', 'Porta de entrada espanhola em carvalho', 'Spaanse eiken voordeur', 'Hiszpańskie dębowe drzwi wejściowe',
        'Испанская дубовая входная дверь', 'スペイン風オークの玄関ドア', '스페인풍 오크 현관문', '西班牙风橡木入户门',
    ],
    'Front door (Spanish oak)': [
        'Porte d’entrée (chêne espagnol)', 'Puerta de entrada (roble rústico)', 'Giriş kapısı (İspanyol meşe)', 'Haustür (spanische Eiche)',
        'Porta d’ingresso (rovere spagnolo)', 'Porta de entrada (carvalho espanhol)', 'Voordeur (Spaans eiken)', 'Drzwi wejściowe (dąb hiszpański)',
        'Входная дверь (испанский дуб)', '玄関ドア（スペイン風オーク）', '현관문 (스페인풍 오크)', '入户门（西班牙风橡木）',
    ],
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
