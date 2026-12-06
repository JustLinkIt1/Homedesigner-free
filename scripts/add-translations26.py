import os
LANGS = ['fr','es','tr','de','it','pt','nl','pl','ru','ja','ko','zh']
ROOT = os.path.join(os.path.dirname(__file__), '..', 'src', 'locales')
# Spanish pack (6 Dec 2026): the ten new catalogue names.
# Values use the typographic apostrophe (’) only: the writer below does not
# escape ASCII quotes.
KEYS = {
    'Rope Dining Chair': [
        'Chaise de jardin en corde', 'Silla de exterior de cuerda', 'Halat örgü bahçe sandalyesi', 'Gartenstuhl mit Seilgeflecht',
        'Sedia da esterno in corda', 'Cadeira de exterior em corda', 'Tuinstoel met touw', 'Krzesło ogrodowe ze sznurka',
        'Садовый стул с плетением', 'ロープダイニングチェア', '로프 다이닝 체어', '编绳餐椅',
    ],
    'Teak Dining Table': [
        'Table de jardin en teck', 'Mesa de exterior de teca', 'Tik bahçe yemek masası', 'Teak-Gartentisch',
        'Tavolo da esterno in teak', 'Mesa de exterior em teca', 'Teakhouten tuintafel', 'Stół ogrodowy z teku',
        'Садовый стол из тика', 'チークダイニングテーブル', '티크 다이닝 테이블', '柚木餐桌',
    ],
    'Covered Porch': [
        'Porche couvert', 'Porche cubierto', 'Kapalı sundurma', 'Überdachte Veranda',
        'Portico coperto', 'Alpendre coberto', 'Overdekte veranda', 'Zadaszony ganek',
        'Крытая веранда', '屋根付きポーチ', '지붕 있는 포치', '带顶门廊',
    ],
    'Terracotta Urn': [
        'Jarre en terre cuite', 'Tinaja de terracota', 'Terakota küp', 'Terrakotta-Amphore',
        'Orcio in terracotta', 'Talha de terracota', 'Terracotta kruik', 'Dzban z terakoty',
        'Терракотовая ваза', 'テラコッタの壺', '테라코타 항아리', '陶土瓮',
    ],
    'Olive Tree in Pot': [
        'Olivier en pot', 'Olivo en maceta', 'Saksıda zeytin ağacı', 'Olivenbaum im Topf',
        'Olivo in vaso', 'Oliveira em vaso', 'Olijfboom in pot', 'Drzewko oliwne w donicy',
        'Оливковое дерево в горшке', '鉢植えのオリーブ', '화분 올리브나무', '盆栽橄榄树',
    ],
    'Lavender': [
        'Lavande', 'Lavanda', 'Lavanta', 'Lavendel', 'Lavanda', 'Lavanda', 'Lavendel', 'Lawenda',
        'Лаванда', 'ラベンダー', '라벤더', '薰衣草',
    ],
    'Feather Grass': [
        'Graminée plumeuse', 'Hierba pluma', 'Tüy otu', 'Federgras', 'Erba piuma', 'Erva-pluma',
        'Vedergras', 'Ostnica', 'Ковыль', 'フェザーグラス', '깃털풀', '羽毛草',
    ],
    'Wall Lantern': [
        'Lanterne murale', 'Farol de pared', 'Duvar feneri', 'Wandlaterne', 'Lanterna da parete', 'Lanterna de parede',
        'Wandlantaarn', 'Latarnia ścienna', 'Настенный фонарь', '壁掛けランタン', '벽걸이 랜턴', '壁挂灯笼',
    ],
    'Path Light': [
        'Borne lumineuse', 'Baliza de jardín', 'Yol aydınlatması', 'Wegeleuchte', 'Lampioncino da vialetto', 'Baliza de jardim',
        'Padverlichting', 'Lampa ścieżkowa', 'Садовый светильник', 'パスライト', '보행로 조명', '庭院小径灯',
    ],
    'Rush Seat Chair': [
        'Chaise paillée', 'Silla de enea', 'Hasır oturaklı sandalye', 'Stuhl mit Binsengeflecht', 'Sedia impagliata', 'Cadeira de palhinha',
        'Stoel met biezen zitting', 'Krzesło z plecionym siedziskiem', 'Стул с плетёным сиденьем', 'ラッシュシートチェア', '러시 시트 의자', '草编座椅',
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
