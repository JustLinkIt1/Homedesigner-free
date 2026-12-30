// Three games are free; Piano, Maths and Reading open with one purchase, made by a parent.
//
// What keeps a child from buying:
//  1. A locked game only says it is asleep: no price, no shop, no way on from there.
//  2. "For grown-ups" first asks a sum. A new sum every time; three wrong answers close it for a minute.
//  3. The price comes only after the sum, and that screen closes by itself when nobody touches it.
//  4. Apple's own payment sheet comes last (and "Ask to Buy", where a family uses it).
//  5. It can only be bought once: ios/App/App/Unlock.swift asks Apple first, and never charges twice.
// There is no other thing to buy, no subscription and no ad. The privacy page is the only link, behind the sum too.
(() => {
const LOCKED = ['learn', 'maths', 'reading'], IDLE = 60000, PAUSE = 60000
const words = {
en: {grown: 'For grown-ups', nap: 'This one is asleep', other: 'Pick another game to play!', playIt: 'Play #', only: 'Grown-ups only', ask: 'What is # ?', wrong: 'Not quite. Here is a new one.', pause: 'Please try again in a minute.', back: 'Back to the games', all: 'All six games', once: 'Pay once, keep it', none: 'No ads, no subscription', buy: 'Unlock for #', restore: 'Restore purchase', then: 'Apple then asks you to confirm.', privacy: 'The game collects no data. Privacy page', load: 'Asking the App Store for the price…', away: 'The App Store can’t be reached. Please try again later.', wait: 'Waiting for approval. The games wake up once it is approved.', open: 'All six games are awake. Thank you!', nothing: 'No purchase was found for this Apple Account.', fail: 'That didn’t work. Please try again.', busy: 'One moment…', wipe: 'Delete', ok: 'OK', and: ' and '},
fr: {grown: 'Pour les adultes', nap: 'Ce jeu fait dodo', other: 'Choisis un autre jeu !', playIt: 'Jouer à #', only: 'Réservé aux adultes', ask: 'Combien font # ?', wrong: 'Pas tout à fait. Voici un autre calcul.', pause: 'Réessayez dans une minute.', back: 'Retour aux jeux', all: 'Les six jeux', once: 'Un seul paiement, pour toujours', none: 'Sans pub, sans abonnement', buy: 'Débloquer pour #', restore: 'Restaurer l’achat', then: 'Apple vous demande ensuite de confirmer.', privacy: 'Le jeu ne collecte aucune donnée. Page de confidentialité', load: 'Demande du prix à l’App Store…', away: 'L’App Store est injoignable. Réessayez plus tard.', wait: 'En attente d’autorisation. Les jeux se réveilleront dès qu’elle sera donnée.', open: 'Les six jeux sont réveillés. Merci !', nothing: 'Aucun achat trouvé pour ce compte Apple.', fail: 'Cela n’a pas marché. Réessayez.', busy: 'Un instant…', wipe: 'Effacer', ok: 'OK', and: ' et '},
de: {grown: 'Für Erwachsene', nap: 'Dieses Spiel schläft', other: 'Such dir ein anderes Spiel aus!', playIt: '# spielen', only: 'Nur für Erwachsene', ask: 'Wie viel ist # ?', wrong: 'Nicht ganz. Hier ist eine neue Aufgabe.', pause: 'Bitte in einer Minute noch einmal versuchen.', back: 'Zurück zu den Spielen', all: 'Alle sechs Spiele', once: 'Einmal zahlen, für immer behalten', none: 'Keine Werbung, kein Abo', buy: 'Für # freischalten', restore: 'Kauf wiederherstellen', then: 'Apple bittet Sie danach um Bestätigung.', privacy: 'Das Spiel sammelt keine Daten. Datenschutzseite', load: 'Der Preis wird im App Store abgefragt…', away: 'Der App Store ist nicht erreichbar. Bitte später noch einmal versuchen.', wait: 'Warten auf Genehmigung. Danach wachen die Spiele auf.', open: 'Alle sechs Spiele sind wach. Danke!', nothing: 'Für diesen Apple Account wurde kein Kauf gefunden.', fail: 'Das hat nicht geklappt. Bitte noch einmal versuchen.', busy: 'Einen Moment…', wipe: 'Löschen', ok: 'OK', and: ' und '},
lb: {grown: 'Fir Erwuessener', nap: 'Dëst Spill schléift', other: 'Sich dir en anert Spill eraus!', playIt: '# spillen', only: 'Nëmme fir Erwuessener', ask: 'Wéi vill ass # ?', wrong: 'Net ganz. Hei ass eng nei Rechnung.', pause: 'Probéiert w.e.g. an enger Minutt nach eng Kéier.', back: 'Zréck bei d’Spiller', all: 'All sechs Spiller', once: 'Eemol bezuelen, fir ëmmer behalen', none: 'Keng Reklamm, keen Abo', buy: 'Fir # fräischalten', restore: 'Kaf restauréieren', then: 'Apple freet Iech duerno ze confirméieren.', privacy: 'D’Spill sammelt keng Donnéeën. Dateschutzsäit', load: 'De Präis gëtt am App Store nogefrot…', away: 'Den App Store ass net z’erreechen. Probéiert w.e.g. méi spéit.', wait: 'Et gëtt op d’Zoustëmmung gewaart. Duerno ginn d’Spiller waakreg.', open: 'All sechs Spiller si waakreg. Merci!', nothing: 'Fir dësen Apple Account gouf kee Kaf fonnt.', fail: 'Dat huet net geklappt. Probéiert w.e.g. nach eng Kéier.', busy: 'Ee Moment…', wipe: 'Läschen', ok: 'OK', and: ' an '},
es: {grown: 'Para padres', nap: 'Este juego está dormido', other: '¡Elige otro juego!', playIt: 'Jugar a #', only: 'Solo para padres', ask: '¿Cuánto es #?', wrong: 'No es correcto. Aquí tienes otra operación.', pause: 'Inténtalo de nuevo en un minuto.', back: 'Volver a los juegos', all: 'Los seis juegos', once: 'Un solo pago, para siempre', none: 'Sin anuncios ni suscripción', buy: 'Desbloquear por #', restore: 'Restaurar compra', then: 'Después, Apple te pedirá que lo confirmes.', privacy: 'El juego no recopila datos. Página de privacidad', load: 'Consultando el precio en el App Store…', away: 'No se puede conectar con el App Store. Inténtalo más tarde.', wait: 'Esperando la aprobación. Los juegos despertarán cuando se apruebe.', open: 'Los seis juegos están despiertos. ¡Gracias!', nothing: 'No se encontró ninguna compra en esta cuenta de Apple.', fail: 'No funcionó. Inténtalo de nuevo.', busy: 'Un momento…', wipe: 'Borrar', ok: 'OK', and: ' y '},
pt: {grown: 'Para os pais', nap: 'Este jogo está dormindo', other: 'Escolha outro jogo!', playIt: 'Jogar #', only: 'Só para pais e responsáveis', ask: 'Quanto é #?', wrong: 'Não está certo. Aqui vai outra conta.', pause: 'Tente de novo em um minuto.', back: 'Voltar aos jogos', all: 'Os seis jogos', once: 'Pague uma vez, é seu para sempre', none: 'Sem anúncios, sem assinatura', buy: 'Desbloquear por #', restore: 'Restaurar compra', then: 'Depois, a Apple pede a sua confirmação.', privacy: 'O jogo não coleta dados. Página de privacidade', load: 'Consultando o preço na App Store…', away: 'Não foi possível acessar a App Store. Tente mais tarde.', wait: 'Aguardando aprovação. Os jogos vão acordar assim que a compra for aprovada.', open: 'Os seis jogos estão acordados. Obrigado!', nothing: 'Nenhuma compra encontrada nesta Conta Apple.', fail: 'Não deu certo. Tente de novo.', busy: 'Um momento…', wipe: 'Apagar', ok: 'OK', and: ' e '},
tr: {grown: 'Ebeveynler için', nap: 'Bu oyun uyuyor', other: 'Başka bir oyun seç!', playIt: 'Oyna: #', only: 'Yalnızca ebeveynler', ask: '# kaç eder?', wrong: 'Doğru değil. İşte yeni bir soru.', pause: 'Lütfen bir dakika sonra tekrar deneyin.', back: 'Oyunlara dön', all: 'Altı oyunun hepsi', once: 'Bir kez ödeyin, hep sizin olsun', none: 'Reklam yok, abonelik yok', buy: 'Kilidi aç: #', restore: 'Satın alımı geri yükle', then: 'Ardından Apple onayınızı ister.', privacy: 'Oyun hiçbir veri toplamaz. Gizlilik sayfası', load: 'Fiyat App Store’dan alınıyor…', away: 'App Store’a ulaşılamıyor. Lütfen daha sonra tekrar deneyin.', wait: 'Onay bekleniyor. Onaylanınca oyunlar uyanacak.', open: 'Altı oyunun hepsi uyandı. Teşekkürler!', nothing: 'Bu Apple Hesabı için satın alım bulunamadı.', fail: 'Olmadı. Lütfen tekrar deneyin.', busy: 'Bir saniye…', wipe: 'Sil', ok: 'Tamam', and: ' ve '},
id: {grown: 'Untuk orang tua', nap: 'Permainan ini sedang tidur', other: 'Pilih permainan lain, yuk!', playIt: 'Main #', only: 'Khusus orang tua', ask: 'Berapa #?', wrong: 'Belum tepat. Ini soal baru.', pause: 'Silakan coba lagi setelah satu menit.', back: 'Kembali ke permainan', all: 'Keenam permainan', once: 'Bayar sekali untuk selamanya', none: 'Tanpa iklan, tanpa langganan', buy: 'Buka semua: #', restore: 'Pulihkan pembelian', then: 'Setelah itu, Apple meminta konfirmasi Anda.', privacy: 'Permainan ini tidak mengumpulkan data. Halaman privasi', load: 'Memuat harga dari App Store…', away: 'App Store tidak dapat dihubungi. Silakan coba lagi nanti.', wait: 'Menunggu persetujuan. Permainan akan bangun setelah disetujui.', open: 'Keenam permainan sudah bangun. Terima kasih!', nothing: 'Tidak ada pembelian untuk Akun Apple ini.', fail: 'Tidak berhasil. Silakan coba lagi.', busy: 'Sebentar…', wipe: 'Hapus', ok: 'OK', and: ' dan '},
vi: {grown: 'Dành cho phụ huynh', nap: 'Trò chơi này đang ngủ', other: 'Hãy chọn trò chơi khác nhé!', playIt: 'Chơi #', only: 'Chỉ dành cho phụ huynh', ask: '# bằng bao nhiêu?', wrong: 'Chưa đúng. Đây là phép tính mới.', pause: 'Vui lòng thử lại sau một phút.', back: 'Quay lại các trò chơi', all: 'Cả sáu trò chơi', once: 'Trả một lần, dùng mãi mãi', none: 'Không quảng cáo, không cần gói đăng ký', buy: 'Mở khóa với giá #', restore: 'Khôi phục giao dịch mua', then: 'Sau đó Apple sẽ yêu cầu bạn xác nhận.', privacy: 'Trò chơi không thu thập dữ liệu. Trang quyền riêng tư', load: 'Đang tải giá từ App Store…', away: 'Không kết nối được với App Store. Vui lòng thử lại sau.', wait: 'Đang chờ phê duyệt. Các trò chơi sẽ thức dậy khi được phê duyệt.', open: 'Cả sáu trò chơi đã thức dậy. Cảm ơn bạn!', nothing: 'Không tìm thấy giao dịch mua nào cho Tài khoản Apple này.', fail: 'Không thành công. Vui lòng thử lại.', busy: 'Chờ một chút…', wipe: 'Xóa', ok: 'OK', and: ' và '}}
words.us = words.en
const shop = window.Capacitor?.Plugins?.Unlock
const say = (key, value = '') => words[code][key].replace('#', value)
const name = id => $(id).textContent.trim()
let open = false, busy = false, idleTimer, shown = 0, step = ''
try { open = localStorage.getItem('unicorn-open') === '1' } catch {}

const grown = document.createElement('button'); grown.id = 'grown'
const veil = document.createElement('div'); veil.id = 'veil'
veil.innerHTML = '<div id="card" role="dialog" aria-modal="true"></div>'
document.body.append(grown, veil)
const card = veil.firstChild

function paintLocks() {
  grown.textContent = say('grown')
  for (const id of LOCKED) {
    $(id).classList.toggle('asleep', !open)
    if (open) $(id).removeAttribute('aria-label'); else $(id).setAttribute('aria-label', name(id) + '. ' + say('nap'))
  }
}
function setOpen(now) {
  open = now === true
  try { localStorage.setItem('unicorn-open', open ? '1' : '0') } catch {}
  paintLocks()
}
function el(tag, text, press, style) {
  const e = document.createElement(tag); e.textContent = text; if (style) e.className = style
  // A quick second tap on the screen before must not press a button of this one.
  if (press) e.onclick = () => { if (busy || performance.now() - shown < 450) return; stir(); press(e) }
  card.append(e); return e
}
function stir() { clearTimeout(idleTimer); idleTimer = setTimeout(() => busy ? stir() : close(), IDLE) }
function screen(kind) { step = kind; shown = performance.now(); card.className = kind; card.replaceChildren(); veil.classList.add('on'); stir() }
function close() { clearTimeout(idleTimer); step = ''; veil.classList.remove('on'); card.replaceChildren() }

function asleep() {
  screen('nap'); music([392, 330])
  el('h2', say('nap')); el('p', say('other'))
  el('button', say('playIt', name('play')), () => { close(); play.onclick() }, 'go')
}

let wrong = 0
function pausedFor() { let until = 0; try { until = +localStorage.getItem('unicorn-gate') || 0 } catch {}; const left = until - Date.now(); return left > 0 && left <= PAUSE }
function gate(note = '') {
  screen('sum'); el('h2', say('only'))
  if (pausedFor()) { el('p', say('pause')); el('button', say('back'), close); return }
  const a = 12 + Math.floor(Math.random() * 8), b = 6 + Math.floor(Math.random() * 4)
  el('p', say('ask', a + ' × ' + b))
  const answer = el('div', ''); answer.id = 'answer'; answer.setAttribute('aria-live', 'polite')
  const pad = document.createElement('div'); pad.id = 'pad'
  const type = key => {
    if (step !== 'sum') return
    stir()
    if (key === 'wipe') { answer.textContent = answer.textContent.slice(0, -1); return }
    if (key !== 'ok') { if (answer.textContent.length < 3) answer.textContent += key; return }
    if (!answer.textContent) return
    if (+answer.textContent === a * b) { wrong = 0; offer(); return }
    if (++wrong >= 3) { wrong = 0; try { localStorage.setItem('unicorn-gate', Date.now() + PAUSE) } catch {} ; gate(); return }
    gate(say('wrong'))
  }
  for (const key of [1, 2, 3, 4, 5, 6, 7, 8, 9, 'wipe', 0, 'ok']) {
    const b = document.createElement('button')
    b.textContent = key === 'wipe' ? '⌫' : key === 'ok' ? say('ok') : key
    if (key === 'wipe') b.setAttribute('aria-label', say('wipe'))
    b.onclick = () => type(String(key)); pad.append(b)
  }
  card.append(pad)
  el('p', note).id = 'say'
  el('button', say('back'), close)
}

async function offer() {
  screen('offer'); el('h2', say('all'))
  const list = el('ul', '')
  for (const text of [name('learn') + ', ' + name('maths') + say('and') + name('reading'), say('once'), say('none')]) { const li = document.createElement('li'); li.textContent = text; list.append(li) }
  const note = el('p', open ? say('open') : say('load')); note.id = 'say'
  // Apple wants the privacy page within reach inside the app; it is the only way out of the game, and behind the sum.
  const back = () => { el('button', say('back'), close); el('button', say('privacy'), () => window.open('https://homedesignerapp.com/banana-swing-learn/', '_blank'), 'link') }
  if (open) { list.remove(); back(); return }
  const here = shown, still = () => step === 'offer' && shown === here
  let price = ''
  try { price = (await shop.offer()).price || '' } catch {}
  if (!still()) return
  note.textContent = price ? '' : say('away')
  const work = async (job, then) => {
    busy = true; note.textContent = say('busy'); for (const b of card.querySelectorAll('button')) b.disabled = true
    let result; try { result = await job() } catch { result = {} }
    busy = false
    if (result.open === true) setOpen(true)
    if (!still()) return
    if (open) { offer(); music([523, 659, 784, 1047]); return }
    for (const b of card.querySelectorAll('button')) b.disabled = false
    stir(); note.textContent = then(result)
  }
  if (price) el('button', say('buy', price), () => work(() => shop.buy(), r => ({cancelled: '', pending: say('wait')})[r.result] ?? say('fail')), 'go')
  if (shop) el('button', say('restore'), () => work(() => shop.restore(), r => ({cancelled: '', nothing: say('nothing')})[r.result] ?? say('fail')))
  if (price) el('small', say('then'))
  back()
}

for (const id of LOCKED) { const start = $(id).onclick; $(id).onclick = e => open ? start(e) : asleep() }
grown.onclick = () => gate()
veil.onclick = e => { if (e.target === veil && !busy && performance.now() - shown > 450) close() }
addEventListener('keydown', e => {
  if (!step) return
  e.stopImmediatePropagation()
  if (e.key === 'Escape' && !busy) close()
}, true)
document.addEventListener('visibilitychange', () => { if (document.hidden && !busy) close() })
const before = translate
translate = () => { before(); paintLocks() }
translate()
// Apple's answer is the one that counts; what the game remembers only spares it a flicker at the start.
shop?.addListener('change', s => { setOpen(s.open); if (open && step === 'offer' && !busy) offer() })
shop?.check().then(s => setOpen(s.open), () => {})
if (!shop) setOpen(false)
})()
