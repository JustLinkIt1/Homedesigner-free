import os
LANGS = ['fr','es','tr','de','it','pt','nl','pl','ru','ja','ko','zh']
ROOT = os.path.join(os.path.dirname(__file__), '..', 'src', 'locales')
# Modern exterior pack (7 Dec 2026): two wall materials, the bar-less black
# frame, the fascia choice and four catalogue names.
# Values use the typographic apostrophe (’) only: the writer below does not
# escape ASCII quotes.
KEYS = {
    'Stacked Stone': [
        'Pierre de parement', 'Piedra apilada', 'Yığma taş kaplama', 'Riemchen-Naturstein',
        'Pietra a spacco', 'Pedra empilhada', 'Steenstrips', 'Kamień łupany',
        'Колотый камень', '積み石', '적층석', '文化石',
    ],
    'Cedar Cladding': [
        'Bardage en cèdre', 'Revestimiento de cedro', 'Sedir cephe kaplaması', 'Zedernholzverkleidung',
        'Rivestimento in cedro', 'Revestimento de cedro', 'Cederhouten gevelbekleding', 'Elewacja cedrowa',
        'Обшивка из кедра', 'シダー羽目板', '삼나무 사이딩', '雪松木外墙板',
    ],
    'Black, no bars': [
        'Noir, sans croisillons', 'Negro, sin barrotillos', 'Siyah, çıtasız', 'Schwarz, ohne Sprossen',
        'Nero, senza traversi', 'Preto, sem pinázios', 'Zwart, zonder roeden', 'Czarne, bez szprosów',
        'Чёрная, без переплёта', '黒・格子なし', '블랙, 살 없음', '黑色无格条',
    ],
    'Stone Pier': [
        'Pilier en pierre', 'Pilar de piedra', 'Taş sütun', 'Steinpfeiler',
        'Pilastro in pietra', 'Pilar de pedra', 'Stenen pijler', 'Kamienny filar',
        'Каменный столб', '石張りの柱', '석재 기둥', '石柱',
    ],
    'Boulder': [
        'Rocher', 'Roca', 'Kaya', 'Findling',
        'Masso', 'Rocha', 'Zwerfkei', 'Głaz',
        'Валун', '庭石', '조경석', '景观石',
    ],
    'Boxwood Ball': [
        'Buis en boule', 'Bola de boj', 'Top şimşir', 'Buchsbaumkugel',
        'Bosso a sfera', 'Buxo em bola', 'Buxusbol', 'Bukszpan kula',
        'Самшит-шар', '玉仕立てのツゲ', '회양목 볼', '黄杨球',
    ],
    'Fascia': [
        'Bandeau de rive', 'Frente de alero', 'Alın tahtası', 'Dachrand',
        'Fascia del tetto', 'Testeira do beiral', 'Dakrand', 'Deska czołowa',
        'Лобовая доска', '鼻隠し', '처마 돌림', '封檐板',
    ],
    'Roof colour': [
        'Couleur du toit', 'Color del tejado', 'Çatı rengi', 'Dachfarbe',
        'Colore del tetto', 'Cor do telhado', 'Dakkleur', 'Kolor dachu',
        'Цвет крыши', '屋根の色', '지붕 색상', '屋顶颜色',
    ],
    'Soffit': [
        'Sous-face de toit', 'Sofito', 'Saçak altı', 'Dachuntersicht',
        'Sottogronda', 'Sofito', 'Dakoverstek', 'Podbitka',
        'Подшивка карниза', '軒天', '처마 밑면', '檐底',
    ],
    'Same as fascia': [
        'Comme le bandeau', 'Igual que el frente', 'Alın tahtasıyla aynı', 'Wie der Dachrand',
        'Come la fascia', 'Igual à testeira', 'Zoals de dakrand', 'Jak deska czołowa',
        'Как лобовая доска', '鼻隠しと同じ', '처마 돌림과 동일', '与封檐板相同',
    ],
    'Grass Planter': [
        'Jardinière de graminées', 'Jardinera con gramíneas', 'Süs otlu saksı', 'Pflanztrog mit Gräsern',
        'Fioriera con graminacee', 'Floreira com gramíneas', 'Plantenbak met siergras', 'Donica z trawami',
        'Кашпо со злаками', 'グラスのプランター', '그라스 화분', '观赏草花槽',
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
