import os
LANGS = ['fr','es','tr','de','it','pt','nl','pl','ru','ja','ko','zh']
ROOT = os.path.join(os.path.dirname(__file__), '..', 'src', 'locales')
# Spanish interior pack (6 Dec 2026): the ten new catalogue names.
# Values use the typographic apostrophe (’) only: the writer below does not
# escape ASCII quotes.
KEYS = {
    'Linen Slipcover Sofa': [
        'Canapé houssé en lin', 'Sofá con funda de lino', 'Keten kılıflı kanepe', 'Hussensofa aus Leinen',
        'Divano sfoderabile in lino', 'Sofá com capa de linho', 'Bank met linnen hoes', 'Sofa w lnianym pokrowcu',
        'Диван в льняном чехле', 'リネンカバーソファ', '리넨 커버 소파', '亚麻布套沙发',
    ],
    'Woven Pendant': [
        'Suspension tressée', 'Lámpara colgante de fibra', 'Hasır sarkıt lamba', 'Geflochtene Pendelleuchte',
        'Lampada a sospensione intrecciata', 'Pendente de fibra trançada', 'Gevlochten hanglamp', 'Pleciona lampa wisząca',
        'Плетёный подвесной светильник', '編みペンダントライト', '라탄 펜던트 조명', '编织吊灯',
    ],
    'Brass Dome Pendant': [
        'Suspension dôme en laiton', 'Lámpara colgante de latón', 'Pirinç kubbe sarkıt', 'Messing-Pendelleuchte',
        'Sospensione a cupola in ottone', 'Pendente cúpula de latão', 'Messing koepelhanglamp', 'Mosiężna lampa wisząca',
        'Латунный купольный подвес', '真鍮ドームペンダント', '황동 돔 펜던트', '黄铜圆顶吊灯',
    ],
    'Ceiling Beam': [
        'Poutre apparente', 'Viga de techo', 'Tavan kirişi', 'Deckenbalken',
        'Trave a vista', 'Viga de teto', 'Plafondbalk', 'Belka sufitowa',
        'Потолочная балка', '天井の梁', '천장 보', '天花板木梁',
    ],
    'Oak Dining Table': [
        'Table à manger en chêne', 'Mesa de comedor de roble', 'Meşe yemek masası', 'Esstisch aus Eiche',
        'Tavolo da pranzo in rovere', 'Mesa de jantar de carvalho', 'Eiken eettafel', 'Dębowy stół jadalny',
        'Дубовый обеденный стол', 'オークダイニングテーブル', '오크 식탁', '橡木餐桌',
    ],
    'Rush Bar Stool': [
        'Tabouret de bar paillé', 'Taburete alto de enea', 'Hasır oturaklı bar taburesi', 'Barhocker mit Binsengeflecht',
        'Sgabello impagliato', 'Banco alto de palhinha', 'Barkruk met biezen zitting', 'Hoker z plecionym siedziskiem',
        'Барный табурет с плетёным сиденьем', 'い草座面のバースツール', '러시 바 스툴', '草编吧凳',
    ],
    'Shaker Island': [
        'Îlot Shaker', 'Isla de cocina Shaker', 'Shaker mutfak adası', 'Shaker-Kücheninsel',
        'Isola Shaker', 'Ilha de cozinha Shaker', 'Shaker kookeiland', 'Wyspa kuchenna Shaker',
        'Кухонный остров в стиле шейкер', 'シェーカーアイランド', '셰이커 아일랜드', '夏克风岛台',
    ],
    'Walnut Media Console': [
        'Meuble TV en noyer', 'Mueble de TV de nogal', 'Ceviz TV ünitesi', 'TV-Lowboard aus Nussbaum',
        'Mobile TV in noce', 'Móvel de TV em nogueira', 'Notenhouten tv-meubel', 'Orzechowa szafka RTV',
        'ТВ-тумба из ореха', 'ウォールナットのテレビボード', '월넛 TV 콘솔', '胡桃木电视柜',
    ],
    'Walnut Coffee Table': [
        'Table basse en noyer', 'Mesa de centro de nogal', 'Ceviz sehpa', 'Couchtisch aus Nussbaum',
        'Tavolino in noce', 'Mesa de centro em nogueira', 'Notenhouten salontafel', 'Orzechowy stolik kawowy',
        'Журнальный стол из ореха', 'ウォールナットのコーヒーテーブル', '월넛 커피 테이블', '胡桃木茶几',
    ],
    'Retro Fridge': [
        'Réfrigérateur rétro', 'Frigorífico retro', 'Retro buzdolabı', 'Retro-Kühlschrank',
        'Frigorifero rétro', 'Geladeira retrô', 'Retro koelkast', 'Lodówka retro',
        'Ретро-холодильник', 'レトロ冷蔵庫', '레트로 냉장고', '复古冰箱',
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
