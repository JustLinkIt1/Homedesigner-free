import os
LANGS = ['fr','es','tr','de','it','pt','nl','pl','ru','ja','ko','zh']
ROOT = os.path.join(os.path.dirname(__file__), '..', 'src', 'locales')
# AI plans come with Pro (8 Dec 2026, 1.22.86): the "Pro includes N AI plans"
# card in the AI plan dialog, its Pro wall, and the matching Pro bullet.
# {plans} is the number of AI plans in Pro's points bundle (10 today): the
# pl/ru nouns are the "many" forms, right for 5 and up.
# Keys and values use the typographic apostrophe (’) only: the writer below
# does not escape ASCII quotes.
KEYS = {
    'Pro includes {plans} AI plans': [
        'Pro inclut {plans} plans IA',
        'Pro incluye {plans} planos con IA',
        'Pro’ya {plans} yapay zekâ planı dahildir',
        'Pro enthält {plans} KI-Pläne',
        'Pro include {plans} progetti IA',
        'O Pro inclui {plans} plantas com IA',
        'Pro bevat {plans} AI-ontwerpen',
        'Pro zawiera {plans} planów AI',
        'В Pro входит {plans} ИИ-планов',
        'ProにはAIプラン{plans}件が含まれます',
        'Pro에는 AI 도면 {plans}개가 포함됩니다',
        'Pro 包含 {plans} 个 AI 平面图',
    ],
    '{plans} AI plans included': [
        '{plans} plans IA inclus',
        '{plans} planos con IA incluidos',
        '{plans} yapay zekâ planı dahil',
        '{plans} KI-Pläne inklusive',
        '{plans} progetti IA inclusi',
        '{plans} plantas com IA incluídas',
        '{plans} AI-ontwerpen inbegrepen',
        '{plans} planów AI w cenie',
        '{plans} ИИ-планов включено',
        'AIプラン{plans}件付き',
        'AI 도면 {plans}개 포함',
        '含 {plans} 个 AI 平面图',
    ],
    'Plus every project, every floor and plan export.': [
        'Plus tous vos projets, tous les étages et l’export des plans.',
        'Además, todos tus proyectos, todas las plantas y la exportación de planos.',
        'Ayrıca tüm projeler, tüm katlar ve plan dışa aktarma.',
        'Dazu alle Projekte, alle Etagen und der Plan-Export.',
        'In più tutti i progetti, tutti i piani e l’esportazione delle planimetrie.',
        'E mais: todos os projetos, todos os andares e a exportação de plantas.',
        'Plus al je projecten, alle verdiepingen en het exporteren van plattegronden.',
        'Do tego wszystkie projekty, wszystkie piętra i eksport planów.',
        'А ещё все проекты, все этажи и экспорт планов.',
        'さらに、すべてのプロジェクト、すべての階、図面の書き出しも使えます。',
        '모든 프로젝트, 모든 층, 도면 내보내기도 함께 제공됩니다.',
        '还包括所有项目、所有楼层和平面图导出。',
    ],
    'Or buy AI points': [
        'Ou achetez des points IA',
        'O compra puntos de IA',
        'Veya yapay zekâ puanı satın alın',
        'Oder KI-Punkte kaufen',
        'Oppure acquista punti IA',
        'Ou compre pontos de IA',
        'Of koop AI-punten',
        'Albo kup punkty AI',
        'Или купите ИИ-баллы',
        'またはAIポイントを購入',
        '또는 AI 포인트 구매',
        '或购买AI积分',
    ],
    'More AI plans with Pro': [
        'Plus de plans IA avec Pro',
        'Más planos con IA con Pro',
        'Pro ile daha fazla yapay zekâ planı',
        'Mehr KI-Pläne mit Pro',
        'Più progetti IA con Pro',
        'Mais plantas com IA com o Pro',
        'Meer AI-ontwerpen met Pro',
        'Więcej planów AI z Pro',
        'Больше ИИ-планов с Pro',
        'ProでAIプランをもっと',
        'Pro로 더 많은 AI 도면',
        '用 Pro 获得更多 AI 平面图',
    ],
    'Pro adds AI points to your account for more plans and edits. Your answers so far are saved.': [
        'Pro ajoute des points IA à votre compte pour d’autres plans et modifications. Vos réponses sont enregistrées.',
        'Pro añade puntos de IA a tu cuenta para más planos y cambios. Tus respuestas hasta ahora están guardadas.',
        'Pro, daha fazla plan ve değişiklik için hesabınıza yapay zekâ puanı ekler. Şimdiye kadarki yanıtlarınız kaydedildi.',
        'Pro schreibt deinem Konto KI-Punkte für weitere Pläne und Änderungen gut. Deine bisherigen Angaben sind gespeichert.',
        'Pro aggiunge punti IA al tuo account per altri progetti e modifiche. Le tue risposte finora sono salvate.',
        'O Pro adiciona pontos de IA à sua conta para mais plantas e alterações. Suas respostas até aqui estão salvas.',
        'Pro zet AI-punten op je account voor meer ontwerpen en aanpassingen. Je antwoorden tot nu toe zijn opgeslagen.',
        'Pro dodaje do konta punkty AI na kolejne plany i zmiany. Twoje dotychczasowe odpowiedzi są zapisane.',
        'Pro добавляет на ваш аккаунт ИИ-баллы для новых планов и изменений. Ваши ответы сохранены.',
        'Proにすると、プランや変更に使えるAIポイントがアカウントに追加されます。ここまでの回答は保存されています。',
        'Pro를 구매하면 도면과 변경에 쓸 AI 포인트가 계정에 추가됩니다. 지금까지의 답변은 저장되어 있습니다.',
        'Pro 会为你的账户添加 AI积分，可用于更多平面图和修改。你目前的回答已保存。',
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
