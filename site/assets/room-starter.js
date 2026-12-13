import { bounds, encodeRoom, fits, initial, inch, round, door } from './room-layout.js';

const root = document.querySelector('.starter');
const get = s => root.querySelector(s);
const svg = get('svg');
const picker = get('.starter-pick');
const units = get('select');
const inputs = [...root.querySelectorAll('input')];
const names = Object.fromEntries([...picker.options].map(o => [o.value, o.textContent]));
const tabs = [...root.querySelectorAll('[data-kind]')];
const open = get('[data-open]');
const warning = get('[data-warning]');
const lang = document.documentElement.lang;
let room = initial('bedroom', lang === 'en');
let selected = 0;
let dragging;
const factor = () => room.imperial ? inch : 1;
const display = n => Number((n / factor()).toFixed(2));
const measure = n => `${Math.round(display(n)*10)/10} ${units.selectedOptions[0].textContent}`;
const piece = () => room.pieces[selected];

function controls() {
  units.value = room.imperial ? 'in' : 'cm';
  const squareMetres = room.width * room.depth / 10000;
  const area = room.imperial ? squareMetres * 10.7639 : squareMetres;
  get('[data-area]').textContent = area.toLocaleString(lang, { maximumFractionDigits: 2 }) + (room.imperial ? ' ft²' : ' m²');
  tabs.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.kind === room.kind)));
  picker.replaceChildren(...room.pieces.map(p => new window.Option(names[p.type], p.type)));
  picker.value = piece().type;
  for (const input of inputs) {
    const [target, axis] = input.dataset.dim.split('-');
    const isRoom = target === 'room';
    input.min = Math.ceil((isRoom ? 180 : 30) / factor() * 100) / 100;
    input.max = Math.floor((isRoom ? 1000 : 350) / factor() * 100) / 100;
    input.value = display((isRoom ? room : piece())[axis]);
    input.removeAttribute('aria-invalid');
  }
  warning.hidden = true;
}

function furniture(p, i, scale) {
  const w = p.width, h = p.depth;
  const rect = (x,y,width,height,fill) => `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${Math.min(w,h)*0.055}" fill="${fill}" />`;
  const wood = '#c7976d';
  let shape = rect(0,0,w,h,wood);
  if (p.type === 'bed_double') {
    shape = rect(0,0,w,h,'#b1c8d8') + rect(.035*w,.025*h,.93*w,.95*h,'#91bac6')
      + rect(.035*w,.02*h,.93*w,.28*h,'#e6eff2')
      + [0.065,0.515].map(x => rect(x*w,.05*h,.42*w,.19*h,'white')).join('')
      + rect(.03*w,.67*h,.94*w,.21*h,'#3f7b88');
  } else if (p.type === 'sofa') {
    shape = rect(0,0,w,h,'#427384') + [0,1,2].map(n => rect(w*(.08+n*.285),h*.24,w*.27,h*.72,'#93bfc7')).join('')
      + rect(.03*w,.04*h,.94*w,.19*h,'#6da0ae');
  } else if (p.type === 'wardrobe') {
    shape += [0,1,2].map(n => rect((.015+.33*n)*w,.035*h,.31*w,.92*h,'#edcba7')).join('');
  } else if (p.type === 'coffee_table') {
    shape += rect(.025*w,.05*h,w*.95,h*.9,'#eac39e');
  } else {
    shape += rect(.05*w,.33*h,w*.9,h*.16,'#2b394b');
  }
  return `<g data-index="${i}" transform="translate(${p.x} ${p.y}) rotate(${p.rotation}) translate(${-w/2} ${-h/2})">
    <title>${names[p.type]} · ${measure(w)} × ${measure(h)}</title>
    ${shape}<rect width="${w}" height="${h}" rx="3" fill="transparent" stroke="${i===selected ? '#0963e9' : '#233b5160'}" stroke-width="${(i===selected ? 3 : 1)/scale}"/>
  </g>`;
}

// Measure only objects whose footprints cross this axis. Dimension labels
// sit outside the room so a very small gap is still readable.
function clearances() {
  const box = bounds(piece());
  let left = 0, right = room.width, top = 0, bottom = room.depth;
  for (const p of room.pieces) {
    if (p === piece()) continue;
    const b = bounds(p);
    if (b.bottom > box.top && b.top < box.bottom) {
      if (b.right <= box.left + .001) left = Math.max(left, b.right);
      if (b.left >= box.right - .001) right = Math.min(right, b.left);
    }
    if (b.right > box.left && b.left < box.right) {
      if (b.bottom <= box.top + .001) top = Math.max(top, b.bottom);
      if (b.top >= box.bottom - .001) bottom = Math.min(bottom, b.top);
    }
  }
  return { box, left, right, top, bottom };
}

function draw() {
  const { width: w, depth: h } = room;
  const s = Math.min(404/w, 348/h);
  const x = (540-w*s)/2, y = (452-h*s)/2;
  const { box, left, right, top, bottom } = clearances();
  const { x: cx, y: cy } = piece();
  const gap = (a,b) => measure(Math.max(0, a-b));
  const tag = (x,y,text) => `<text x="${x}" y="${y}" dominant-baseline="middle" text-anchor="middle" font-size="16" font-weight="800" fill="#1256b0">${text}</text>`;
  const d = door.left, e = door.size;
  svg.setAttribute('viewBox','0 0 540 452');
  svg.innerHTML = `<defs><pattern id="tiles" width="${factor()===1 ? 30 : 12*inch}" height="${factor()===1 ? 30 : 12*inch}" patternUnits="userSpaceOnUse">
      <path d="M0 40V0H40" fill="none" stroke="#dce4ec" stroke-width="1.5"/></pattern></defs>
    <g data-floor transform="translate(${x} ${y}) scale(${s})">
      <rect width="${w}" height="${h}" fill="white"/><rect width="${w}" height="${h}" fill="url(#tiles)"/>
      <path d="M${d} ${h}H0V0H${w}V${h}H${d+e}" stroke="#273d55" stroke-width="${5/s}" fill="none"/>
      <path d="M${d} ${h}v${-e}a${e} ${e} 0 0 1 ${e} ${e}" stroke="#667f93" stroke-width="${1.5/s}" fill="#f3f6f9"/>
      <path d="M${left} ${cy}H${box.left} M${box.right} ${cy}H${right} M${cx} ${top}V${box.top} M${cx} ${box.bottom}V${bottom}" stroke="#2074e3" stroke-width="${2/s}" stroke-dasharray="${5/s} ${3/s}" fill="none"/>
      ${room.pieces.map((p,i) => furniture(p,i,s)).join('')}
    </g>
    ${tag(x-34,y+cy*s,gap(box.left,left))}${tag(540-x+34,y+cy*s,gap(right,box.right))}
    ${tag(x+cx*s,y-22,gap(box.top,top))}${tag(x+cx*s,452-y+22,gap(bottom,box.bottom))}`;
  open.href = `/app/?utm_source=seo&utm_campaign=room-${lang}#room=${encodeRoom(room)}`;
}

function move(x,y,snap) {
  const p = piece();
  const b = bounds(p);
  function position(n, half, total) {
    const margin = snap ? 4 : 0;
    if (n <= half+margin) return Math.ceil((half-1e-6)*100)/100;
    if (n >= total-half-margin) return Math.floor((total-half+1e-6)*100)/100;
    return round(Math.abs(n-total/2) < margin ? total/2 : n);
  }
  const prev = { x: p.x, y: p.y };
  p.x = position(x,p.x-b.left,room.width);
  p.y = position(y,p.y-b.top,room.depth);
  if (!fits(room)) {
    const nextY = p.y;
    p.y = prev.y;
    if (!fits(room)) {
      p.x = prev.x;
      p.y = nextY;
      if (!fits(room)) { Object.assign(p,prev); return false; }
    }
  }
  draw();
  return true;
}

function reset(kind) {
  room = initial(kind,room.imperial);
  selected = 0;
  controls();
  draw();
}
tabs.forEach(t => t.onclick = () => { if (t.dataset.kind !== room.kind) reset(t.dataset.kind); });
get('[data-reset]').onclick = () => reset(room.kind);
units.onchange = () => { room.imperial = units.value === 'in'; controls(); draw(); };
picker.onchange = () => { selected = picker.selectedIndex; controls(); draw(); };
get('[data-rotate]').onclick = () => {
  const p = piece();
  const old = { ...p };
  p.rotation = (p.rotation + 90) % 360;
  if (!move(p.x,p.y,false)) { Object.assign(p,old); warning.hidden = false; }
  else controls();
};

for (const input of inputs) input.onchange = () => {
  const [target,axis] = input.dataset.dim.split('-');
  const before = room;
  room = { ...room, pieces: room.pieces.map(p => ({ ...p })) };
  const n = round(input.valueAsNumber*factor());
  if (target === 'room') {
    const delta = n-room[axis];
    const pos = axis==='width' ? 'x' : 'y';
    for (const p of room.pieces) {
      const b = bounds(p);
      const near = axis==='width' ? b.left : b.top;
      const far = room[axis] - (axis==='width' ? b.right : b.bottom);
      if (far < .01) p[pos] = round(p[pos]+delta);
      else if (Math.abs(far-near)<.01) p[pos] = round(p[pos]+delta/2);
    }
    room[axis] = n;
  } else piece()[axis] = n;
  if (!input.validity.valid || !move(piece().x,piece().y,false)) {
    room = before;
    controls();
    input.setAttribute('aria-invalid','true');
    warning.hidden = false;
  } else controls();
};

function point(event) {
  const c = svg.querySelector('[data-floor]').getScreenCTM();
  return new window.DOMPoint(event.clientX,event.clientY).matrixTransform(c.inverse());
}
svg.addEventListener('pointerdown', e => {
  const item = e.target.closest('[data-index]');
  if (!item || e.button !== 0 || dragging) return;
  selected = Number(item.dataset.index);
  const at = point(e);
  dragging = { id:e.pointerId, dx:at.x-piece().x, dy:at.y-piece().y };
  svg.setPointerCapture(e.pointerId);
  svg.focus({preventScroll:true});
  controls();
  draw();
});
svg.addEventListener('pointermove', e => {
  if (!dragging || dragging.id !== e.pointerId) return;
  const at = point(e);
  move(at.x-dragging.dx, at.y-dragging.dy, true);
});
svg.addEventListener('lostpointercapture', () => { dragging = null; });
svg.addEventListener('keydown', e => {
  const delta = {ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key];
  if (!delta) return;
  e.preventDefault();
  const step = factor()*(e.shiftKey ? 5 : 1);
  move(piece().x+delta[0]*step, piece().y+delta[1]*step, false);
});
controls();
draw();
root.hidden = false;
root.parentElement.querySelector('.hero-shot').hidden = true;
