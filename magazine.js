// Otse.design: Magazine section on Home.
// The "All stories" and "Read full" links are stubs for now (href="#"): they must not jump the page.

(function () {
  const root = document.querySelector('[data-magazine]');
  if (!root) return;

  root.addEventListener('click', (event) => {
    const stub = event.target.closest('[data-magazine-stub]');
    if (!stub || !root.contains(stub)) return;
    event.preventDefault();
  });
})();
