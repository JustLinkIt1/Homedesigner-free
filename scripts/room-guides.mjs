// All dimensions in the drawings are inches. Keep the two presets usable as
// ordinary links so the illustrations and measurements also work without JS.
export const bedroom = {
  slug: 'bedroom-planner',
  title: 'Free Bedroom Planner | Try Two 12 × 12 ft Layouts',
  description: 'Move a queen bed in a 12 × 12 ft bedroom and measure the space beside the wardrobe. Compare two free layouts, then draw your own room in HomeDesigner.',
  name: 'Bedroom planner',
  heading: 'Free bedroom planner',
  intro: 'How much space will you have to open the wardrobe? Try a 60 × 80 in queen bed in a 12 × 12 ft room. The door and the 24 in deep wardrobe stay in place.',
  width: 144,
  axis: 'x',
  label: 'Distance from left wall to bed',
  clearance: 'Bed to wardrobe',
  totalGap: 60,
  presets: [
    ['balanced', 'Equal aisles', 30, 'Leave 30 in on each side of the bed. The wardrobe takes up the last 24 in along the right wall.'],
    ['wardrobe', 'More wardrobe space', 12, 'Shift the bed 18 in to the left. The wardrobe now has 48 in in front of it, but the left aisle narrows to 12 in.'],
  ],
  tips: [
    ['Measure the frame', 'A 60 × 80 in mattress can sit inside a larger frame. Measure the outside edges, including any projecting headboard, before buying bedside tables.'],
    ['Check the foot of the bed', 'Both layouts leave 64 in from the foot to the opposite wall. A dresser 18 in deep would leave 46 in before you pull a drawer out. Keep it clear of the door swing.'],
    ['Try the doors', 'Measure how far a wardrobe door swings out. For a 20 in door, the 30 in aisle leaves just 10 in beyond the open door. The wider layout leaves 28 in.'],
  ],
};

export const living = {
  slug: 'living-room-layout',
  title: 'Living Room Furniture Layout | 12 × 14 ft Planner',
  description: 'Try two living room furniture layouts in a 12 × 14 ft room. Move a coffee table between the sofa and TV unit to see how much walking space remains.',
  name: 'Living room layout',
  heading: 'Living room furniture layout',
  intro: 'Can you reach the coffee table and still walk past it? Test two arrangements in a 12 × 14 ft living room with an 84 × 36 in sofa and a 48 × 24 in coffee table.',
  width: 168,
  axis: 'y',
  label: 'Distance from sofa to table',
  clearance: 'Table to TV unit',
  totalGap: 68,
  presets: [
    ['near', 'Table within reach', 18, 'Set the table 18 in from the sofa. That leaves a 50 in path between the table and the TV unit.'],
    ['open', 'More legroom', 30, 'Move the table 12 in toward the TV. You get 30 in in front of the sofa, with 38 in left for the path.'],
  ],
  tips: [
    ['Start with the seat', 'The sofa takes up 36 in of the 144 in room depth. A 16 in TV unit on the opposite wall leaves 92 in between their front edges.'],
    ['Allow for the table', 'Subtract the 24 in tabletop from those 92 in. The remaining 68 in is shared between legroom and the path past the TV. A deeper table takes space from that total.'],
    ['Trace a real route', 'Walk from the door to the far end of the sofa. If you have to turn sideways, try a shorter table before moving the sofa or changing the TV wall.'],
  ],
};

export function roomDrawing(room, gap) {
  const bed = room === bedroom;
  const w = room.width;
  const label = (x, y, text) => `<text x="${x}" y="${y}" fill="#183044" text-anchor="middle" font-size="6" font-weight="700">${text}</text>`;
  const panel = (x, y, width, height, color) =>
    `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="2" fill="${color}" stroke="#516878" stroke-width=".7"/>`;
  return `<svg class="room-plan" viewBox="-12 -20 ${w + 24} 178" role="img" aria-label="${w/12} by 12 foot ${bed ? 'bedroom with queen bed and wardrobe' : 'living room with sofa, coffee table and TV unit'}">
    <defs><pattern id="grid-${gap}" width="12" height="12" patternUnits="userSpaceOnUse"><path d="M12 0H0V12" stroke="#d7e1eb" fill="none" stroke-width=".7"/></pattern></defs>
    <rect width="${w}" height="144" fill="url(#grid-${gap})"/>
    <path d="M6 144H0V0H${w}V144H38" stroke="#273c50" stroke-width="3" fill="none"/>
    <path d="M6 144V112A32 32 0 0 1 38 144" fill="#fff" fill-opacity=".4" stroke="#637d94" stroke-width=".8"/>
    <path d="M6 144V112" stroke="#273c50" stroke-width="1.6"/>
    ${label(w/2,-7, w/12 + ' ft × 12 ft')}
    ${bed ? `<g>
      ${panel(120,0,24,72,'#e6c6a5')}
      <g transform="rotate(90 132 36)">${label(132,38,'Wardrobe')}</g>
      <g data-item transform="translate(${gap} 0)">
        ${panel(0,0,60,80,'#afcdfc')}${panel(4,4,24,13,'#fff')}${panel(32,4,24,13,'#fff')}
        <path d="M0 24H60" stroke="white" stroke-width="3"/>
        ${label(30,48,'Queen bed')}${label(30,57,'60 × 80 in')}
      </g>
      <path data-gap d="M${gap+60} 37H120" stroke="#0861bb" stroke-width="1.6"/>
      ${label(81,116,'64 in to wall')}</g>` : `<g>
      ${panel(42,0,84,36,'#afcdfc')}${panel(48,6,72,30,'#d7e7fa')}${label(84,23,'Sofa')}
      ${panel(54,128,60,16,'#e6c6a5')}${label(84,138,'TV unit')}
      <g data-item transform="translate(0 ${gap})">
        ${panel(60,36,48,24,'#e6c6a5')}${label(84,50,'Table')}
      </g>
      <path data-gap d="M84 ${gap+60}V128" stroke="#0861bb" stroke-width="1.6"/></g>`}
  </svg>`;
}

export function roomTool(room) {
  const gap = room.presets[0][2];
  return `<div class="split room-tool" data-axis="${room.axis}" data-total="${room.totalGap}">
    ${roomDrawing(room, gap)}
    <div>
      <h2>Compare two layouts</h2>
      <div class="choices">${room.presets.map(([id, name, value]) =>
        `<a class="btn" href="#${id}" data-value="${value}">${name}</a>`).join('')}</div>
      <label for="distance">${room.label}</label>
      <input id="distance" type="range" min="12" max="42" value="${gap}" />
      <output for="distance">${gap} in</output>
      <p aria-live="polite">${room.clearance} <strong>${room.totalGap - gap} in</strong></p>
      <p>Each square is one foot. The blue line shows the remaining gap.</p>
    </div>
  </div>
  <div class="more">${room.presets.map(([id,name,,copy]) => `<a href="#${id}"><b>${name}</b><span>${copy}</span></a>`).join('')}</div>
  <script type="module" src="/assets/room-guide.js"></script>`;
}
