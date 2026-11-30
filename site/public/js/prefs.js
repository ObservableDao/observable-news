/* Runs before first paint: marks JavaScript as available and applies the reader's
   stored theme and density, so the page never flashes the wrong theme. */
(function () {
  var d = document.documentElement;
  d.classList.add('js');
  try {
    var t = localStorage.getItem('obs.theme');
    if (t === 'light') d.classList.add('lt'); else if (t === 'dark') d.classList.add('dk');
    if (localStorage.getItem('obs.density') === 'compact') d.classList.add('cmp');
  } catch (e) { /* storage unavailable: defaults apply */ }
})();
