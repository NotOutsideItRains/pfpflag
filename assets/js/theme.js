/* Applies the saved theme before first paint. Only the choice "light" / "dark" is stored, locally. */
(function () {
  try {
    var t = localStorage.getItem('pfpflag-theme');
    if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  } catch (e) {}
})();
