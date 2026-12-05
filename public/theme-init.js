(function () {
  try {
    var mode = localStorage.getItem('totale_traxs_theme');
    var isDark =
      mode === 'dark' ||
      (mode === 'system' &&
        window.matchMedia &&
        window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (isDark) {
      document.documentElement.classList.add('dark');
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', '#111010');
    }
  } catch (_) {}
})();
