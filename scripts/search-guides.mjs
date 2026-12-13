import { bedroom, living, roomDrawing, roomTool } from './room-guides.mjs';
import { KITCHEN_LAYOUTS } from './kitchen-layouts-data.mjs';
import { FLOOR_PLANS } from './floor-plans-data.mjs';

const dwg = {
  slug: 'dwg-to-3d',
  title: 'DWG to 3D Online | Import Your Floor Plan Free',
  description: 'Open a DWG floor plan in your browser, check the scale and turn CAD lines into editable walls. Learn what to do if a drawing fails to convert.',
  name: 'DWG to 3D',
  heading: 'Turn a DWG floor plan into 3D',
  intro: 'Start with the 2D floor plan from your CAD drawing. HomeDesigner converts the DWG to DXF in your browser, then reads the lines to build editable walls. Importing uses no AI points.',
  tips: [
    ['Prepare one floor', 'Save a copy of the drawing with just the storey you want. Remove title blocks, site boundaries and detail drawings that could be mistaken for walls. Keep a known wall length for comparison.'],
    ['Check drawing units', 'Choose Import in the web editor and select the .dwg file. Review the wall count and estimated scale. For a drawing in millimetres, 4,000 units × 0.1 cm per unit should give a 4 m wall.'],
    ['Inspect the result', 'Compare the known wall with the 2D result before furnishing. Check corners, door openings and room boundaries. Switch to 3D and walk from the entrance through each room.'],
  ],
};
export const guides = [bedroom, living, dwg];

function steps(tips) {
  return `<div class="steps">${tips.map(([heading, copy]) =>
    `<div class="step"><h3>${heading}</h3><p>${copy}</p></div>`).join('\n')}</div>`;
}

const importLinks = [
  ['upload-floor-plan-free', 'Upload a plan'],
  ['pdf-floor-plan-to-3d', 'PDF to 3D'],
  ['dwg-to-3d', 'DWG to 3D'],
  ['dxf-to-3d', 'DXF to 3D'],
];
export function guideLinks(current) {
  const examples = {
    'floor-plan-maker': ['first-room', 'Draw a 4 × 3 m room step by step'],
    'room-planner': ['bedroom', 'Compare two 12 × 12 ft bedroom layouts'],
    'kitchen-planner': ['kitchens', 'Try a galley or L-shaped kitchen'],
    '3d-home-design': ['walkthrough', 'Try a furnished house walkthrough'],
    'ai-home-design': ['interiors', 'How to render an interior'],
  };
  if (examples[current]) {
    const [anchor, label] = examples[current];
    return `<div class="guide-links"><a href="#${anchor}">${label} ↓</a></div>`;
  }
  if (!importLinks.some(([slug]) => current === slug)) return '';
  return `<nav class="guide-links" aria-label="Floor plan import guides">${importLinks
    .filter(([slug]) => slug !== current).map(([slug, name]) => `<a href="/${slug}/">${name}</a>`).join('')}</nav>`;
}

export function guideContent(page) {
  const cad = page === dwg;
  return `<section class="hero guide">
      <div class="wrap">
        <p class="crumbs"><a href="/">HomeDesigner</a> › <a href="${cad ? '/upload-floor-plan-free/' : '/room-planner/'}">${cad ? 'Upload a plan' : 'Room planner'}</a> › ${page.name}</p>
        <h1>${page.heading}</h1>
        <p class="sub">${page.intro}</p>
${cad ? '' : roomTool(page)}
        <div class="ctas"><a class="btn primary" href="/app/?utm_source=seo&amp;utm_campaign=${page.slug}${cad ? '&amp;start=import' : ''}">${cad ? 'Open the editor to import DWG' : 'Draw your own room free'} →</a></div>
      </div>
    </section>
    <section class="block band">
      <div class="wrap">
        <h2 class="title">${cad ? 'How to import a DWG floor plan' : 'Check the fit in your own room'}</h2>
        ${steps(page.tips)}
      </div>
    </section>
    <section class="block guide">
      <div class="wrap">
        ${cad ? `<h2 class="title">What if the drawing won’t open?</h2>
        <p class="lead">If the DWG conversion fails, export a DXF from your CAD software and import that file directly. Changing the filename extension won’t convert the drawing.</p>
        <p class="lead">If the scale is off by a factor of ten, check whether the source uses millimetres or centimetres. If all you have is a scan, use the PDF or photo import and set the scale from a known length.</p>
        ${guideLinks(page.slug)}` : `<h2 class="title">Plan the rest of your home</h2>
        <p class="lead">Use the measurements above as a starting point. In the full editor, draw the inside dimensions of your room and resize the furniture to match your own pieces.</p>
        <div class="guide-links"><a href="/floor-plan-maker/">Draw a floor plan</a>
        ${page === bedroom ? '<a href="/living-room-layout/">Try the living room layout</a>' : '<a href="/bedroom-planner/">Try the bedroom planner</a>'}
        <a href="/3d-home-design/#walkthrough">Take a 3D walkthrough</a></div>`}
      </div>
    </section>`;
}

function example(id, title, lead, content) {
  return `
    <section class="block band guide" id="${id}">
      <div class="wrap">
        <h2 class="title">${title}</h2>
        <p class="lead">${lead}</p>
        ${content}
      </div>
    </section>
`;
}

export function topicExample(slug, picture) {
  switch (slug) {
    case 'pdf-floor-plan-to-3d':
      return example('sample-pdf', 'Try a three-room example',
        'Use the sample to trace a living room, bedroom and study. The full sheet is 12 m wide including the margins. The long outside wall measures 10 m between corners.',
        steps([
          ['Open the sample', 'Open the importer in an empty project and choose Try a sample PDF. The included file loads at the correct scale.'],
          ['Check the preview', 'Look for the three openings, including the entrance at the bottom left. Check the dividing wall between the bedroom and study.'],
          ['Trace the walls', 'Confirm the trace, inspect the room boundaries in 2D and switch to 3D. Try adding a sofa along the long living room wall.'],
        ]) + '<div class="guide-links"><a href="/app/?start=import&amp;utm_source=seo&amp;utm_campaign=pdf-sample">Open the importer →</a><a href="/app/sample-floor-plan.pdf" download>Download the sample PDF</a></div>');
    case 'room-planner':
      return example('bedroom', 'Two layouts for a 12 × 12 ft bedroom',
        'Keep the door and wardrobe fixed. In both plans the 60 × 80 in bed leaves 64 in at the foot. The blue line shows the gap beside the wardrobe.',
        `<div class="compare">${bedroom.presets.map(([id,name,gap,copy]) =>
          `<figure><a href="/bedroom-planner/#${id}">${roomDrawing(bedroom, gap)}
          <figcaption><b>${name}</b><br>${copy}<br><span>Edit this layout →</span></figcaption></a></figure>`).join('')}</div>
          <div class="guide-links"><a href="/bedroom-planner/">Free bedroom planner</a><a href="/living-room-layout/">Compare living room furniture layouts</a></div>`);
    case 'kitchen-planner':
      return example('kitchens', 'Which kitchen layout fits?',
        'Edit the furnished metric kitchen in 3D or start with an empty room in feet. The clearance examples use the empty room sizes.',
        `<div class="compare">${[
          ['galley-kitchen', 'Galley', 'Two 24 in deep runs along the long walls leave a 48 in aisle. Try standing at the sink while someone passes behind you.'],
          ['l-shaped-kitchen', 'L-shaped', 'With 24 in deep cabinets on two adjacent walls, the open rectangle is 10 × 8 ft. Try a small table before adding more cabinets.'],
        ].map(([key,name,copy]) => {
          const layout = KITCHEN_LAYOUTS.find(l => l.slug === key);
          const size = layout.en.buttons.find(b => b.label.endsWith('ft'));
          return `<figure>${picture(layout.images.view3d, name + ' kitchen arrangement in 3D')}
            <figcaption><b>${name} · ${size.label}</b><br>${copy}
              <div class="guide-links"><a href="/app/?utm_source=seo&amp;utm_campaign=${key}-3d#kitchen=${key}">Edit furnished kitchen · ${layout.en.buttons[0].label} →</a><a href="${size.href}&amp;utm_source=seo&amp;utm_campaign=${key}">Empty ${size.label} room</a><a href="${layout.en.path}">${name} guide</a></div>
            </figcaption></figure>`;
        }).join('')}</div>`);
    case 'floor-plan-maker':
      return example('first-room', 'Draw your first room to scale',
        'Try a rectangular room measuring 4 m by 3 m. Set the editor to metric units and start in 2D.',
        steps([
          ['Enter an exact length', 'Start a wall and point in the direction you want it to run. Type 4 and press Enter on a keyboard, or use the Length field on a phone.'],
          ['Close the rectangle', 'Turn 90 degrees and enter 3 m for the next wall. Draw the opposite 4 m wall, then connect the last side to your starting point.'],
          ['Check the area', 'A 4 m × 3 m rectangle covers 12 m². Check the room label and wall lengths. If the room has no area label, zoom in and check that all four corners meet.'],
        ]) + `<p class="lead">Save a PNG with a HomeDesigner watermark for free. PDF and watermark-free exports require Pro.</p>
        <div class="guide-links"><a href="/floor-plan-export-free/">Compare export options</a><a href="/upload-floor-plan-free/">Start from a file instead</a></div>`);
    case '3d-home-design': {
      const house = FLOOR_PLANS.find(p => p.slug === '3-bedroom-house-plan-13x9m');
      return example('walkthrough', 'Try a 3D house walkthrough online',
        'Open a furnished three-bedroom house and choose Walk through in the 3D view. On a phone, look under View.',
        steps([
          ['Start at the entrance', 'Face the living room from the front door. Which pieces of furniture can you see before you step inside?'],
          ['Follow a daily route', 'Walk from the kitchen to the dining table. Look for tight turns beside the chairs, then return to 2D to measure the gap.'],
          ['Try a second layout', 'Move the table closer to a wall and repeat the same route. Check whether there is still space to pull out every chair.'],
        ]) + `<div class="guide-links"><a href="${house.appLink}&amp;utm_source=seo&amp;utm_campaign=walkthrough">Open the 13 × 9 m house →</a><a href="/living-room-layout/">Test sofa spacing</a><a href="/ai-home-design/#interiors">Render an interior</a></div>`);
    }
    case 'ai-home-design':
      return example('interiors', 'AI interior rendering from your 3D view',
        'Frame the room in 3D before you open AI render. A view from the doorway can show how the sofa, rug and windows fit together.',
        steps([
          ['Choose one view', 'Keep the main furniture in frame and move away from any wall blocking the camera. Check the preview for details you want to keep private.'],
          ['Review the point cost', 'Sign in, choose the rendering options and check the points shown before generating. You’ll be asked for permission to send the preview image for rendering.'],
          ['Compare with the plan', 'Look at the materials and lighting, then check doors, windows and furniture against your original view. AI can change details. Use the 2D plan for measurements.'],
        ]) + `<div class="guide-links"><a href="/3d-home-design/#walkthrough">Choose a walkthrough view</a><a href="/room-planner/">Arrange a room</a></div>`);
    default: return '';
  }
}
