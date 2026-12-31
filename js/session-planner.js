// Shared by Explore and the booking form. Prices are in USD.
window.sessionPlanner = (() => {
    const storageKey = 'pluggedin.saved.v1';
    const durations = [1,2,3,4,8];
    let saved = new Set();
    try {
        const ids = JSON.parse(localStorage.getItem(storageKey) || '[]');
        if (Array.isArray(ids)) saved = new Set(ids.map(String));
    } catch {}
    function toggle(id) {
        id = String(id);
        const next = new Set(saved);
        if (next.has(id)) next.delete(id); else next.add(id);
        try { localStorage.setItem(storageKey, JSON.stringify([...next])); }
        catch { return null; }
        saved = next;
        return saved.has(id);
    }
    const logos = {
        'pro-tools':['Pro Tools',/\bpro\s*tools\b/i],
        'logic-pro':['Logic Pro',/\blogic\s*pro(?:\s*x)?\b/i],
        ableton:['Ableton Live',/\bableton(?:\s*live)?\b/i],
        'fl-studio':['FL Studio',/\b(?:fl\s*studio|fruity\s*loops)\b/i],
        cubase:['Cubase',/\bcubase\b/i],
        'studio-one':['Studio One',/\bstudio\s*(?:one|1)\b/i],
        reaper:['REAPER',/\breaper\b/i]
    };
    function daws(room) {
        const entries = [room.daws,room.daw,room.primary_daw,room.available_daws,room.software,room.equipment,room.amenities,room.tags]
            .flat(2).map(v => typeof v === 'string' ? v : v?.name || '')
            .flatMap(v=>v.split(/[,;\n|/]/)).map(v=>v.replace(/[-_]/g,' ').trim())
            .filter(v=>!/\b(no|not|without|unavailable|removed|unsupported|excluded|bring your own)\b/i.test(v));
        return Object.keys(logos).filter(key=>entries.some(v=>logos[key][1].test(v) ||
            key==='logic-pro' && /^logic$/i.test(v)));
    }
    function badges(room) {
        return daws(room).map(key => '<span class="dawBadge text-black"><img width="24" height="24" alt="" loading="lazy" src="images/'+key+'.png">'+logos[key][0]+'</span>').join('');
    }
    function picker(room = {}, disabled = false) {
        const chosen = daws(room);
        return Object.keys(logos).map(id => '<label class="dawPick"><input type="checkbox" value="'+id+'"'+(chosen.includes(id)?' checked':'')+(disabled?' disabled':'')+'>'+badges({daw:id})+'</label>').join('');
    }
    function selections(element) {
        return [...element.querySelectorAll('input:checked')].map(input=>logos[input.value][0]);
    }
    function mergeAmenities(previous, element) {
        const other = (Array.isArray(previous) ? previous : []).filter(value =>
            !Object.entries(logos).some(([id,[name]]) => [id,name.toLowerCase()].includes(String(value).toLowerCase())));
        return [...new Set([...other,...selections(element)])];
    }
    function info(room, hours = 2) {
        const rate = Number(room.price ?? room.hourly_rate ?? room.price_per_hour);
        const min = Number(room.minimum_hours ?? room.min_hours ?? room.minimum_booking_hours ?? (room.amenities || []).find?.(v=>/^minimum_hours:/.test(v))?.split(':')[1]);
        const minimum = Number.isFinite(min) && min > 0 ? min : null;
        const length = durations.find(n => n >= Math.max(hours,minimum || 1));
        const tags = [room.amenities,room.tags,room.services,room.equipment,room.primary_daw,...daws(room).map(id=>logos[id][0])].flat()
            .map(v => typeof v === 'string' ? v : v?.name || '').join(' ').replaceAll('_',' ').toLowerCase();
        const engineer = (room.engineer_included === true || room.amenities?.includes('engineer_included')) ? 'Engineer included' :
            room.engineer_included === false ? 'Engineer not included' :
            room.engineer_available === true || /\bengineer\b/.test(tags) ? 'Engineer listed · ask about cost' : 'Engineer details not listed';
        return {rate:Number.isFinite(rate) && rate > 0 ? rate : null, minimum, length, tags, engineer,
            total:length && Number.isFinite(rate) && rate > 0 ? Math.round(rate*length*100)/100 : null};
    }
    function find(rooms, filters) {
        return rooms.filter(room => room?.id != null && room.name).map(room=>({room,...info(room,filters.hours)}))
            .filter(item => {
                const r = item.room;
                const haystack = [r.name,r.location,r.city,r.state,r.studio_type,item.tags].join(' ').toLowerCase();
                return filters.q.trim().toLowerCase().split(/\s+/).every(term=>haystack.includes(term)) &&
                    (!filters.budget || (item.total !== null && item.total <= filters.budget)) &&
                    (!filters.daw || daws(r).includes(filters.daw)) &&
                    (!filters.engineer || item.engineer === 'Engineer included') &&
                    (!filters.saved || saved.has(String(r.id))) &&
                    (!filters.type || String(r.studio_type || '').toLowerCase().includes(filters.type));
            }).sort((a,b)=>Number(!!a.room.is_sample)-Number(!!b.room.is_sample) || (filters.sort === 'price' ? (a.total ?? Infinity)-(b.total ?? Infinity) :
                filters.sort === 'name' ? a.room.name.localeCompare(b.room.name) : 0));
    }
    return {mergeAmenities,picker,selections,logos,daws,badges,info,find,toggle,has:id=>saved.has(String(id)),durations};
})();
