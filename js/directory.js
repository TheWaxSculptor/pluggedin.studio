(() => {
    const plan = window.sessionPlanner;
    const $ = id => document.getElementById(id);
    const form = $('roomFilters');
    const query = new URLSearchParams(location.search);
    const money = n => new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2,minimumFractionDigits:0}).format(n);
    const fallbackPhoto = 'https://images.unsplash.com/photo-1598488035139-bdbb2231ce04?auto=format&fit=crop&w=1000&q=80';
    let rooms = [];
    let ready = false;
    const make = (tag,text,cls) => {
        const el = document.createElement(tag);
        if (text) el.textContent = text;
        if (cls) el.className = cls;
        return el;
    };
    function card(item) {
        const {room,rate,length,minimum,total,engineer} = item;
        const el = make('article',null,'room');
        const cover = make('div',null,'cover');
        const src = room.image_url || room.image || room.images?.[0];
        if (typeof src === 'string' && /^https:\/\//i.test(src)) {
            const image = make('img');
            image.alt = '';
            image.loading = 'lazy';
            image.src = src;
            image.onerror = () => { image.onerror = () => image.remove(); image.src = fallbackPhoto; };
            cover.append(image);
        }
        const save = make('button',plan.has(room.id) ? '♥ Saved' : '♡ Save','save');
        save.type = 'button';
        save.setAttribute('aria-pressed',plan.has(room.id));
        save.setAttribute('aria-label','Save '+room.name);
        save.onclick = () => {
            const active = plan.toggle(room.id);
            if (active === null) { $('count').textContent = 'Browser storage unavailable. Could not save.'; return; }
            save.textContent = active ? '♥ Saved' : '♡ Save';
            save.setAttribute('aria-pressed',active);
            if ($('saved').checked) { render(); $('saved').focus(); }
        };
        cover.append(save);
        if (room.is_sample) cover.append(make('span','Sample listing','sampleTag'));
        const body = make('div',null,'roomInfo');
        const area = [room.city,room.state].filter(Boolean).join(', ') || room.location || 'Ask for location';
        body.append(make('small',area),make('h2',room.name),make('p',engineer),
            make('p',minimum ? minimum+' h minimum' : 'Minimum not listed'),
            make('strong',total !== null ? money(total)+' for '+length+' h' : 'Ask for a quote'),
            make('p',rate ? money(rate)+'/h' + (length > Number($('hours').value) ? ' · adjusted for minimum' : '') : 'Rate not listed'));
        const badges = make('div',null,'dawRow');
        badges.innerHTML = plan.badges(room);
        if (!badges.childElementCount) badges.textContent = 'DAWs not listed';
        body.append(badges);
        const link = make('a',room.is_sample ? 'Preview sample →' : 'View studio →','openRoom');
        link.href = 'app.html?' + new URLSearchParams({studio:String(room.id),hours:String(length || $('hours').value)});
        body.append(link);
        el.append(cover,body);
        return el;
    }
    function render() {
        if (!ready) return;
        const filters = {q:$('q').value,hours:Number($('hours').value),budget:Number($('budget').value),
            engineer:$('engineer').checked,saved:$('saved').checked,type:$('kind').value,daw:$('daw').value,sort:$('sort').value};
        const hits = plan.find(rooms,filters);
        $('count').textContent = hits.length+' '+(hits.length === 1 ? 'studio' : 'studios');
        $('rooms').replaceChildren(...hits.map(card));
        $('sampleNote').hidden = !hits.some(item => item.room.is_sample);
        if (!hits.length) $('rooms').append(make('p',!rooms.length ? 'No studios are listed yet.' :
            filters.saved ? 'No saved studios match. Save a room or clear your filters.' : 'No matches. Try a higher budget or clear your filters.'));
    }
    async function load() {
        ready = false;
        $('retry').hidden = true;
        $('count').textContent = 'Loading studios…';
        try {
            await window.DB_READY;
            if (!window.supabaseClient) throw Error('Offline');
            rooms = await window.db.getStudios();
            ready = true;
            render();
        } catch {
            $('count').textContent = 'The studio directory is unavailable.';
            $('retry').hidden = false;
        }
    }
    for (const [id,[name]] of Object.entries(plan.logos)) $('daw').add(new Option(name,id));
    form.onsubmit = e => {e.preventDefault();render();};
    form.oninput = render;
    $('sort').onchange = render;
    form.onreset = () => queueMicrotask(render);
    $('retry').onclick = load;
    $('saved').checked = query.get('saved') === '1';
    if (query.get('type') === 'home') $('kind').value = 'home';
    load();
})();
