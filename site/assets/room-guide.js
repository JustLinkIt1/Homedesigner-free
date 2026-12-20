import { initial, encodeRoom } from './room-layout.js';

// The SVG uses a one-inch coordinate system. Change just the moving furniture
// and its dimension line, leaving the door and fixed storage untouched.
(() => {
  const tool = document.querySelector('.room-tool');
  const input = tool.querySelector('input');
  const choices = tool.querySelectorAll('[data-value]');
  const horizontal = tool.dataset.axis === 'x';
  const open = tool.closest('section').querySelector('.ctas a');
  open.textContent = tool.dataset.openLabel || 'Open this layout in 3D →';
  function draw() {
    const gap = Number(input.value);
    open.hash = 'room=' + encodeRoom(initial(horizontal ? 'bedroom' : 'living', true, gap));
    const move = horizontal ? `translate(${gap} 0)` : `translate(0 ${gap})`;
    const line = horizontal ? `M${gap + 60} 37H120` : `M84 ${gap + 60}V128`;
    tool.querySelector('[data-item]').setAttribute('transform', move);
    tool.querySelector('[data-gap]').setAttribute('d', line);
    tool.querySelector('output').value = `${gap} in`;
    tool.querySelector('strong').textContent = `${Number(tool.dataset.total) - gap} in`;
    input.setAttribute('aria-valuetext', `${gap} inches`);
    for (const link of choices) link.classList.toggle('primary', link.dataset.value === input.value);
  }
  function selectPreset() {
    const link = Array.from(choices).find(a => a.hash === window.location.hash) || choices[0];
    input.value = link.dataset.value;
    draw();
  }
  input.addEventListener('input', () => {
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname + window.location.search);
    draw();
  });
  window.addEventListener('hashchange', selectPreset);
  selectPreset();
})();
