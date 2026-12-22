// Mengisi bagian kiri slider di panel properti sesuai nilainya.
(function () {
  var panel = document.getElementById('screen-editor');
  if (!panel) return;
  function paint(r) {
    var min = +r.min || 0, max = r.max === '' ? 100 : +r.max;
    r.style.setProperty('--fill', ((r.value - min) / (max - min || 1)) * 100 + '%');
  }
  function all() { panel.querySelectorAll('input[type="range"]').forEach(paint); }
  function hex(el) {
    var c = el.style.backgroundColor, m = c.match(/[\d.]+/g);
    var none = !m || (m.length > 3 && +m[3] === 0);
    var label = none ? 'NONE' : '#' + m.slice(0, 3).map(function (n) { return (+n).toString(16).padStart(2, '0'); }).join('').toUpperCase();
    if (el.dataset.hex === label) return;
    el.dataset.hex = label;
    el.style.setProperty('--sw', none ? 'transparent' : c);
  }
  function pills() { panel.querySelectorAll('.tp-color-swatch-pill').forEach(hex); }
  new MutationObserver(pills).observe(panel, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
  pills();
  panel.addEventListener('input', all);
  panel.addEventListener('click', all);
  new MutationObserver(all).observe(panel, { childList: true, subtree: true });
  all();
})();
