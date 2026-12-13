// All copy stays in the generated HTML, including the accessible control names.
const labels = {
  en: ['Will your furniture fit?', 'Bedroom', 'Living room', 'Inside dimensions', 'Width', 'Depth', 'Units', 'in', 'cm',
    'Bed', 'Wardrobe', 'Sofa', 'Table', 'TV unit', 'Rotate', 'Reset', 'Open my room in 3D',
    'Drag a piece or select it and use the arrow keys. Blue lines show gaps to the next item or wall.',
    'Leave space for the door and other pieces.', 'Room', 'Furniture', 'Move', 'Select furniture'],
  de: ['Passen deine Möbel?', 'Schlafzimmer', 'Wohnzimmer', 'Innenmaße', 'Breite', 'Tiefe', 'Einheit', 'Zoll', 'cm',
    'Bett', 'Schrank', 'Sofa', 'Tisch', 'TV-Möbel', 'Drehen', 'Zurücksetzen', 'Mein Zimmer in 3D öffnen',
    'Ziehe ein Möbelstück oder wähle es aus und nutze die Pfeiltasten. Blau zeigt den Abstand zur Wand oder zum nächsten Möbelstück.',
    'Lass Platz für die Tür und die anderen Möbel.', 'Raum', 'Möbel', 'Verschieben', 'Möbel auswählen'],
  fr: ['Vos meubles vont-ils rentrer ?', 'Chambre', 'Salon', 'Dimensions intérieures', 'Largeur', 'Profondeur', 'Unité', 'po', 'cm',
    'Lit', 'Armoire', 'Canapé', 'Table', 'Meuble TV', 'Pivoter', 'Réinitialiser', 'Ouvrir ma pièce en 3D',
    'Déplacez un meuble en le faisant glisser ou utilisez les flèches du clavier. Les traits bleus indiquent la distance au mur ou au meuble suivant.',
    'Laissez de la place pour la porte et les autres meubles.', 'Pièce', 'Meubles', 'Déplacer', 'Choisir un meuble'],
  es: ['¿Caben tus muebles?', 'Dormitorio', 'Salón', 'Medidas interiores', 'Ancho', 'Fondo', 'Unidad', 'pulg', 'cm',
    'Cama', 'Armario', 'Sofá', 'Mesa', 'Mueble TV', 'Girar', 'Restablecer', 'Abrir mi habitación en 3D',
    'Arrastra un mueble o selecciónalo y usa las flechas del teclado. Las líneas azules indican la distancia a la pared o al mueble más cercano.',
    'Deja espacio para la puerta y los demás muebles.', 'Habitación', 'Muebles', 'Mover', 'Elegir mueble'],
};

export function roomStarter(code) {
  const areaNote = {
    en: 'Inside area · The editor measures to wall centres.',
    de: 'Innenfläche · Der Editor misst bis zur Wandmitte.',
    fr: 'Surface intérieure · L’éditeur mesure jusqu’au milieu des murs.',
    es: 'Área interior · El editor mide hasta el eje de los muros.',
  }[code];
  const [title,bed,living,inside,width,depth,units,inch,cm,...rest] = labels[code];
  const [bedLabel,wardrobe,sofa,table,tv,rotate,reset,open,hint,warning,room,furniture,move,select] = rest;
  const inputs = (key, name) => `<fieldset><legend>${name}</legend>
    <label>${width}<input type="number" step="any" inputmode="decimal" required data-dim="${key}-width"></label>
    <label>${depth}<input type="number" step="any" inputmode="decimal" required data-dim="${key}-depth"></label>
  </fieldset>`;
  return `<section class="starter" hidden aria-labelledby="fit-title">
    <div class="starter-head">
      <h2 id="fit-title">${title}</h2>
      <div class="starter-tabs"><button data-kind="bedroom">${bed}</button><button data-kind="living">${living}</button></div>
    </div>
    <div class="starter-body">
      <div class="starter-board">
        <svg tabindex="0" role="group" aria-label="${room} · ${move}" aria-describedby="fit-hint" xmlns="http://www.w3.org/2000/svg"></svg>
      </div>
      <div class="starter-options">
        <div class="starter-line"><strong>${inside}</strong>
          <select aria-label="${units}"><option value="in">${inch}</option><option value="cm">${cm}</option></select>
        </div>
        ${inputs('room',room)}
        <p class="starter-area"><strong data-area></strong> ${areaNote}</p>
        <div class="starter-line">
          <select aria-label="${select}" class="starter-pick">
            <option value="bed_double">${bedLabel}</option><option value="wardrobe">${wardrobe}</option>
            <option value="sofa">${sofa}</option><option value="coffee_table">${table}</option><option value="tv_stand">${tv}</option>
          </select>
          <button data-rotate>↻ ${rotate}</button>
        </div>
        ${inputs('piece',furniture)}
        <p id="fit-hint">${hint}</p>
        <p data-warning role="status" hidden>${warning}</p>
        <a class="btn primary" data-open>${open} →</a>
        <button data-reset>${reset}</button>
      </div>
    </div>
  </section>
  <script type="module" src="/assets/room-starter.js"></script>`;
}
