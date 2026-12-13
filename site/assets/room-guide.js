// The SVG uses a one-inch coordinate system. Change just the moving furniture
// and its dimension line, leaving the door and fixed storage untouched.
(() => {
  const tool = document.querySelector('.room-tool');
  const input = tool.querySelector('input');
  const choices = tool.querySelectorAll('[data-value]');
  const horizontal = tool.dataset.axis === 'x';
  function draw() {
    const gap = Number(input.value);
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
    const link = Array.from(choices).find(a => a.hash === location.hash) || choices[0];
    input.value = link.dataset.value;
    draw();
  }
  input.addEventListener('input', () => {
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    draw();
  });
  window.addEventListener('hashchange', selectPreset);
  selectPreset();
})();
