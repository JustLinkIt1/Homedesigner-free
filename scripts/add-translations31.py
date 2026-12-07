import os
LANGS = ['fr','es','tr','de','it','pt','nl','pl','ru','ja','ko','zh']
ROOT = os.path.join(os.path.dirname(__file__), '..', 'src', 'locales')
# Purchase failure messages (7 Dec 2026): what a buyer is told when Google Play
# cannot be reached, is not available on the device, or is too old.
# Keys and values use the typographic apostrophe (’) only: the writer below
# does not escape ASCII quotes.
KEYS = {
    'You’re offline. Connect to the internet and the Google Play checkout will open by itself.': [
        'Vous êtes hors ligne. Connectez-vous à Internet et le paiement Google Play s’ouvrira tout seul.',
        'No tienes conexión. Conéctate a internet y el pago de Google Play se abrirá solo.',
        'Çevrimdışısınız. İnternete bağlanın, Google Play ödeme ekranı kendiliğinden açılacak.',
        'Du bist offline. Verbinde dich mit dem Internet, dann öffnet sich die Google-Play-Kasse von selbst.',
        'Sei offline. Connettiti a Internet e il pagamento di Google Play si aprirà da solo.',
        'Você está offline. Conecte-se à internet e o pagamento do Google Play abrirá sozinho.',
        'Je bent offline. Maak verbinding met internet, dan opent het afrekenen van Google Play vanzelf.',
        'Jesteś offline. Połącz się z internetem, a płatność Google Play otworzy się sama.',
        'Нет подключения. Подключитесь к интернету, и оплата Google Play откроется сама.',
        'オフラインです。インターネットに接続すると、Google Play の購入画面が自動で開きます。',
        '오프라인 상태입니다. 인터넷에 연결하면 Google Play 결제 화면이 자동으로 열립니다.',
        '当前处于离线状态。连接网络后，Google Play 结账页面会自动打开。',
    ],
    'Couldn’t reach Google Play. Check your connection and tap again. You were not charged.': [
        'Impossible de joindre Google Play. Vérifiez votre connexion et appuyez de nouveau. Vous n’avez pas été débité.',
        'No se pudo conectar con Google Play. Comprueba tu conexión y vuelve a tocar. No se te ha cobrado nada.',
        'Google Play’e ulaşılamadı. Bağlantınızı kontrol edip tekrar dokunun. Sizden ücret alınmadı.',
        'Google Play ist nicht erreichbar. Prüfe deine Verbindung und tippe noch einmal. Es wurde nichts abgebucht.',
        'Impossibile raggiungere Google Play. Controlla la connessione e tocca di nuovo. Non ti è stato addebitato nulla.',
        'Não foi possível acessar o Google Play. Verifique sua conexão e toque novamente. Nada foi cobrado.',
        'Google Play is niet bereikbaar. Controleer je verbinding en tik opnieuw. Er is niets afgeschreven.',
        'Nie udało się połączyć z Google Play. Sprawdź połączenie i dotknij ponownie. Nie pobrano żadnej opłaty.',
        'Не удалось связаться с Google Play. Проверьте подключение и нажмите ещё раз. Деньги не списаны.',
        'Google Play に接続できませんでした。接続を確認して、もう一度タップしてください。請求は発生していません。',
        'Google Play에 연결할 수 없습니다. 연결을 확인하고 다시 눌러 주세요. 결제되지 않았습니다.',
        '无法连接 Google Play。请检查网络后再点一次。尚未扣款。',
    ],
    'Google Play can’t take purchases on this device right now. Open the Play Store, check that you’re signed in and that it’s up to date, then try again.': [
        'Google Play ne peut pas traiter d’achat sur cet appareil pour le moment. Ouvrez le Play Store, vérifiez que vous êtes connecté et qu’il est à jour, puis réessayez.',
        'Google Play no puede procesar compras en este dispositivo ahora mismo. Abre Play Store, comprueba que has iniciado sesión y que está actualizada, y vuelve a intentarlo.',
        'Google Play şu anda bu cihazda satın alma işlemi yapamıyor. Play Store’u açın, oturum açtığınızı ve güncel olduğunu kontrol edin, sonra tekrar deneyin.',
        'Google Play kann auf diesem Gerät gerade keine Käufe abwickeln. Öffne den Play Store, prüfe, ob du angemeldet bist und ob er aktuell ist, und versuche es dann noch einmal.',
        'Google Play non può elaborare acquisti su questo dispositivo in questo momento. Apri il Play Store, controlla di aver effettuato l’accesso e che sia aggiornato, poi riprova.',
        'O Google Play não consegue processar compras neste dispositivo agora. Abra a Play Store, confira se você está conectado e se ela está atualizada, e tente novamente.',
        'Google Play kan op dit apparaat nu geen aankopen verwerken. Open de Play Store, controleer of je bent ingelogd en of de app is bijgewerkt, en probeer het opnieuw.',
        'Google Play nie może teraz obsłużyć zakupów na tym urządzeniu. Otwórz Sklep Play, sprawdź, czy jesteś zalogowany i czy sklep jest aktualny, a potem spróbuj ponownie.',
        'Google Play сейчас не может оформить покупку на этом устройстве. Откройте Play Маркет, проверьте, что вы вошли в аккаунт и что приложение обновлено, затем попробуйте снова.',
        'この端末では現在 Google Play で購入できません。Play ストアを開き、ログインしていることと最新版であることを確認してから、もう一度お試しください。',
        '지금은 이 기기에서 Google Play 구매를 진행할 수 없습니다. Play 스토어를 열어 로그인 상태와 최신 버전인지 확인한 뒤 다시 시도해 주세요.',
        '此设备目前无法通过 Google Play 购买。请打开 Play 商店，确认已登录且已更新到最新版本，然后重试。',
    ],
    'Your Play Store app is too old for this purchase. Update the Play Store, then try again.': [
        'Votre application Play Store est trop ancienne pour cet achat. Mettez le Play Store à jour, puis réessayez.',
        'Tu aplicación Play Store es demasiado antigua para esta compra. Actualiza Play Store y vuelve a intentarlo.',
        'Play Store uygulamanız bu satın alma için çok eski. Play Store’u güncelleyip tekrar deneyin.',
        'Deine Play-Store-App ist für diesen Kauf zu alt. Aktualisiere den Play Store und versuche es dann noch einmal.',
        'La tua app Play Store è troppo vecchia per questo acquisto. Aggiorna il Play Store e riprova.',
        'Seu app Play Store é antigo demais para esta compra. Atualize a Play Store e tente novamente.',
        'Je Play Store-app is te oud voor deze aankoop. Werk de Play Store bij en probeer het opnieuw.',
        'Twoja aplikacja Sklep Play jest zbyt stara na ten zakup. Zaktualizuj Sklep Play i spróbuj ponownie.',
        'Ваше приложение Play Маркет слишком старое для этой покупки. Обновите Play Маркет и попробуйте снова.',
        'Play ストアアプリが古いため、この購入はできません。Play ストアを更新してから、もう一度お試しください。',
        'Play 스토어 앱이 오래되어 이 구매를 진행할 수 없습니다. Play 스토어를 업데이트한 뒤 다시 시도해 주세요.',
        'Play 商店版本过旧，无法完成此次购买。请更新 Play 商店后重试。',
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
