// One light/dark switch for every page. Load in <head>, before Tailwind.
(() => {
    const root = document.documentElement;
    const os = matchMedia('(prefers-color-scheme: dark)');
    const saved = () => { try { return localStorage.getItem('theme'); } catch { return null; } };
    const wanted = () => saved() ? saved() === 'dark' : os.matches;
    const icons = {
        moon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20.7 14.6A8.6 8.6 0 0 1 9.4 3.3a.7.7 0 0 0-.9-.9A10 10 0 1 0 21.6 15.500a.7.7 0 0 0-.9-.9z"/></svg>',
        sun: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.600" fill="currentColor"/><path stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M12 2v2.500M12 19.500V22M2 12h2.500M19.500 12H22M4.900 4.900l1.800 1.800M17.300 17.300l1.800 1.800M4.900 19.100l1.800-1.800M17.300 6.700l1.800-1.800"/></svg>'
    };
    function apply(dark = wanted()) {
        root.classList.toggle('dark', dark);
        root.style.colorScheme = dark ? 'dark' : 'light';
        document.body?.classList.toggle('dark-mode', dark);
        const button = document.getElementById('themeToggle');
        if (button) {
            button.innerHTML = dark ? icons.sun : icons.moon;
            button.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
            button.title = button.getAttribute('aria-label');
        }
        document.getElementById('kofi-iframe')?.contentWindow?.postMessage(dark ? 'dark-mode' : 'light-mode', location.origin);
    }
    apply();
    const style = document.createElement('style');
    style.textContent = '#themeToggle{display:inline-flex!important;align-items:center;justify-content:center;width:42px!important;height:42px;min-height:42px!important;padding:0!important;flex:none;border-radius:12px;border:1px solid #d9dae0;background:#f3f3f6;color:#26272c}#themeToggle svg{width:20px;height:20px}#themeToggle:hover{background:#e6e7ec}.dark #themeToggle{background:#202126;border-color:#3a3b42;color:#ffd84d}.dark #themeToggle:hover{background:#2c2d33}';
    document.head.append(style);
    document.addEventListener('DOMContentLoaded', () => {
        if (!document.getElementById('themeToggle')) {
            const nav = document.querySelector('nav:not(.mobile-bottom-nav), header');
            const rows = nav ? [...nav.querySelectorAll('.space-x-4,.space-x-6')].filter(el => getComputedStyle(el).display !== 'none') : [];
            const row = rows.pop() || nav?.querySelector('.justify-between');
            if (row) row.append(Object.assign(document.createElement('button'), { id: 'themeToggle', type: 'button' }));
        }
        apply();
        document.getElementById('kofi-iframe')?.addEventListener('load', () => apply());
        document.getElementById('themeToggle')?.addEventListener('click', () => {
            const dark = !root.classList.contains('dark');
            try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch {}
            apply(dark);
        });
    });
    os.addEventListener('change', () => { if (!saved()) apply(); });
    addEventListener('storage', event => { if (event.key === 'theme') apply(); });
})();
