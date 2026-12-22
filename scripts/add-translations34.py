import os
LANGS = ['fr','es','tr','de','it','pt','nl','pl','ru','ja','ko','zh']
ROOT = os.path.join(os.path.dirname(__file__), '..', 'src', 'locales')
# Selecting several pieces, and furniture that snaps to tables and walls.
# Typographic apostrophes only: the writer below does not escape quotes.
KEYS = {
    'Select more': ['Sélectionner plus', 'Seleccionar más', 'Daha fazla seç', 'Mehr auswählen', 'Seleziona altri', 'Selecionar mais',
        'Meer selecteren', 'Zaznacz więcej', 'Выбрать ещё', 'さらに選択', '더 선택', '选择更多'],
    'Tap more objects to add them, then drag one to move them all.': [
        'Touchez d’autres objets pour les ajouter, puis faites glisser l’un d’eux pour tous les déplacer.',
        'Toca más objetos para añadirlos y arrastra uno para moverlos todos.',
        'Eklemek için başka nesnelere dokunun, sonra birini sürükleyerek hepsini taşıyın.',
        'Tippe weitere Objekte an, um sie hinzuzufügen, und ziehe dann eines, um alle zu verschieben.',
        'Tocca altri oggetti per aggiungerli, poi trascinane uno per spostarli tutti.',
        'Toque em mais objetos para os adicionar e arraste um para mover todos.',
        'Tik op meer objecten om ze toe te voegen en sleep er één om ze allemaal te verplaatsen.',
        'Dotknij kolejnych obiektów, aby je dodać, a potem przeciągnij jeden, aby przesunąć wszystkie.',
        'Коснитесь других объектов, чтобы добавить их, затем перетащите один, чтобы переместить все.',
        '他のオブジェクトをタップして追加し、どれか1つをドラッグするとまとめて移動できます。',
        '다른 개체를 탭해 추가한 다음 하나를 끌면 모두 함께 움직입니다.',
        '点按更多物品进行添加，然后拖动其中一个即可全部移动。'],
    'Hold Shift and click to select several objects, or drag a box around them': [
        'Maintenez Maj et cliquez pour sélectionner plusieurs objets, ou tracez un cadre autour d’eux',
        'Mantén Mayús y haz clic para seleccionar varios objetos, o dibuja un recuadro a su alrededor',
        'Birden çok nesne seçmek için Shift tuşunu basılı tutup tıklayın veya çevrelerine bir kutu çizin',
        'Umschalttaste halten und klicken, um mehrere Objekte auszuwählen, oder einen Rahmen darum ziehen',
        'Tieni premuto Maiusc e fai clic per selezionare più oggetti, oppure traccia un riquadro intorno',
        'Mantenha Shift premido e clique para selecionar vários objetos, ou desenhe uma caixa à volta deles',
        'Houd Shift ingedrukt en klik om meerdere objecten te selecteren, of trek er een kader omheen',
        'Przytrzymaj Shift i klikaj, aby zaznaczyć kilka obiektów, lub obrysuj je ramką',
        'Удерживайте Shift и щёлкайте, чтобы выбрать несколько объектов, или обведите их рамкой',
        'Shiftキーを押しながらクリックすると複数のオブジェクトを選択できます。ドラッグで囲んでも選べます',
        'Shift 키를 누른 채 클릭해 여러 개체를 선택하거나, 끌어서 상자로 둘러싸세요',
        '按住 Shift 并点击可选择多个物品，也可拖出方框将它们框选'],
    'Tap an object, then Select more, to move or duplicate several at once': [
        'Touchez un objet, puis Sélectionner plus, pour en déplacer ou dupliquer plusieurs à la fois',
        'Toca un objeto y luego Seleccionar más para mover o duplicar varios a la vez',
        'Birkaçını birden taşımak veya çoğaltmak için bir nesneye, sonra Daha fazla seç’e dokunun',
        'Tippe ein Objekt an und dann Mehr auswählen, um mehrere auf einmal zu verschieben oder zu duplizieren',
        'Tocca un oggetto, poi Seleziona altri, per spostarne o duplicarne più di uno insieme',
        'Toque num objeto e depois em Selecionar mais para mover ou duplicar vários de uma vez',
        'Tik op een object en dan op Meer selecteren om er meerdere tegelijk te verplaatsen of dupliceren',
        'Dotknij obiektu, a potem Zaznacz więcej, aby przesunąć lub powielić kilka naraz',
        'Коснитесь объекта, затем «Выбрать ещё», чтобы переместить или скопировать сразу несколько',
        'オブジェクトをタップして「さらに選択」を選ぶと、複数をまとめて移動や複製ができます',
        '개체를 탭하고 더 선택을 누르면 여러 개를 한 번에 옮기거나 복제할 수 있습니다',
        '点按一个物品，再点“选择更多”，即可同时移动或复制多个物品'],
    'Chairs snap to tables and furniture snaps to walls; hold Alt while dragging to place freely': [
        'Les chaises s’alignent sur les tables et les meubles sur les murs ; maintenez Alt en faisant glisser pour placer librement',
        'Las sillas se ajustan a las mesas y los muebles a las paredes; mantén Alt al arrastrar para colocarlos libremente',
        'Sandalyeler masalara, mobilyalar duvarlara hizalanır; serbest yerleştirmek için sürüklerken Alt tuşunu basılı tutun',
        'Stühle rasten an Tischen und Möbel an Wänden ein; beim Ziehen Alt halten, um frei zu platzieren',
        'Le sedie si agganciano ai tavoli e i mobili alle pareti; tieni premuto Alt mentre trascini per posizionarli liberamente',
        'As cadeiras encaixam nas mesas e os móveis nas paredes; mantenha Alt premido ao arrastar para colocar livremente',
        'Stoelen klikken vast aan tafels en meubels aan muren; houd Alt ingedrukt tijdens het slepen om vrij te plaatsen',
        'Krzesła przyciągają się do stołów, a meble do ścian; przytrzymaj Alt podczas przeciągania, aby ustawić je swobodnie',
        'Стулья притягиваются к столам, а мебель к стенам; удерживайте Alt при перетаскивании, чтобы ставить свободно',
        '椅子はテーブルに、家具は壁に吸着します。Altキーを押しながらドラッグすると自由に配置できます',
        '의자는 테이블에, 가구는 벽에 맞춰집니다. Alt 키를 누른 채 끌면 자유롭게 놓을 수 있습니다',
        '椅子会吸附到桌子，家具会吸附到墙面；拖动时按住 Alt 可自由放置'],
    'Chairs snap to tables and furniture snaps to walls; keep dragging to pull it free': [
        'Les chaises s’alignent sur les tables et les meubles sur les murs ; continuez à glisser pour les détacher',
        'Las sillas se ajustan a las mesas y los muebles a las paredes; sigue arrastrando para soltarlos',
        'Sandalyeler masalara, mobilyalar duvarlara hizalanır; ayırmak için sürüklemeye devam edin',
        'Stühle rasten an Tischen und Möbel an Wänden ein; zieh weiter, um sie zu lösen',
        'Le sedie si agganciano ai tavoli e i mobili alle pareti; continua a trascinare per staccarli',
        'As cadeiras encaixam nas mesas e os móveis nas paredes; continue a arrastar para os soltar',
        'Stoelen klikken vast aan tafels en meubels aan muren; sleep verder om ze los te trekken',
        'Krzesła przyciągają się do stołów, a meble do ścian; przeciągaj dalej, aby je odczepić',
        'Стулья притягиваются к столам, а мебель к стенам; тяните дальше, чтобы отцепить',
        '椅子はテーブルに、家具は壁に吸着します。さらにドラッグすると離れます',
        '의자는 테이블에, 가구는 벽에 맞춰집니다. 계속 끌면 떨어집니다',
        '椅子会吸附到桌子，家具会吸附到墙面；继续拖动即可脱离'],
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
