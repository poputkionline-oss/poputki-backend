/**
 * utils/seoRoutes.js
 *
 * Public SEO aggregates for bus route landing pages (poputki-front /bus/:slug).
 *
 * Privacy: output is built field-by-field from AGGREGATES only (counts, min price,
 * typical duration, departure times, carrier display names). No ids, no bookings,
 * no passenger/payment/carrier-private data ever leaves this module.
 */

'use strict';

const TRANSLIT = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y',
    к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
    х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
    қ: 'q', ғ: 'g', ӣ: 'i', ӯ: 'u', ҳ: 'h', ҷ: 'j', ў: 'u'
};

/** "Душанбе, Таджикистан" / "Худжанд (ТЈ)" -> "Душанбе" / "Худжанд" */
function normalizeCityName(raw) {
    if (typeof raw !== 'string') return '';
    return raw.split(',')[0].replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Collapse quote/space/invisible-character variants so a carrier is shown once. */
function normalizeCarrierName(raw) {
    if (typeof raw !== 'string') return '';
    const cleaned = raw.normalize('NFKC')
        .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '')
        .replace(/\\/g, '').replace(/["'`«»“”„]/g, '')
        .replace(/\s+/g, ' ').trim();
    // Mixed-script names ("OOO Рохи"): show lookalike Latin letters as Cyrillic.
    if (!/[а-яА-ЯёЁ]/.test(cleaned)) return cleaned;
    return cleaned.replace(/[ABCEHKMOPTXYaceopxy]/g, ch => LATIN_TO_CYR_ANY[ch] || ch);
}

// Latin lookalikes of Cyrillic letters (display normalisation and dedupe key).
const LATIN_TO_CYR_ANY = { A: 'А', B: 'В', C: 'С', E: 'Е', H: 'Н', K: 'К', M: 'М', O: 'О', P: 'Р', T: 'Т', X: 'Х', Y: 'У', a: 'а', c: 'с', e: 'е', o: 'о', p: 'р', x: 'х', y: 'у' };
const LATIN_TO_CYR = { a: 'а', b: 'в', c: 'с', e: 'е', h: 'н', k: 'к', m: 'м', o: 'о', p: 'р', t: 'т', x: 'х', y: 'у' };
function carrierKey(name) {
    return normalizeCarrierName(name).toLowerCase().replace(/ё/g, 'е')
        .replace(/[a-z]/g, ch => LATIN_TO_CYR[ch] || ch)
        .replace(/[^a-zа-я0-9]/g, '');
}

function slugifyCity(name) {
    const lower = normalizeCityName(name).toLowerCase().replace(/дж/g, 'j');
    let out = '';
    for (const ch of lower) {
        if (TRANSLIT[ch] !== undefined) out += TRANSLIT[ch];
        else if (/[a-z0-9]/.test(ch)) out += ch;
        else out += '-';
    }
    return out.replace(/-+/g, '-').replace(/^-|-$/g, '');
}

function buildRouteSlug(fromCity, toCity) {
    const a = slugifyCity(fromCity);
    const b = slugifyCity(toCity);
    return a && b && a !== b ? `${a}-${b}` : null;
}

function median(nums) {
    if (!nums.length) return null;
    const s = [...nums].sort((x, y) => x - y);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

function toHHMM(t) {
    return t ? String(t).substring(0, 5) : null;
}

/**
 * @param {Array} rows bus_tickets rows (from_city,to_city,price,departure_date,departure_time,duration_minutes,transport_company)
 * @param {Date} now
 * @param {{minTrips?: number}} opts
 */
function aggregateBusRoutes(rows, now = new Date(), opts = {}) {
    const minTrips = Number.isFinite(opts.minTrips) ? opts.minTrips : 2;
    const today = now.toISOString().split('T')[0];
    const nowTime = now.toISOString().split('T')[1].substring(0, 5);
    const groups = new Map();

    for (const r of Array.isArray(rows) ? rows : []) {
        const slug = buildRouteSlug(r.from_city, r.to_city);
        if (!slug) continue;
        let g = groups.get(slug);
        if (!g) {
            g = {
                slug,
                from: normalizeCityName(r.from_city),
                to: normalizeCityName(r.to_city),
                trips: 0, prices: [], upcomingPrices: [], durations: [],
                times: new Map(), carriers: new Map(), upcoming: 0, next: null
            };
            groups.set(slug, g);
        }
        g.trips += 1;
        const price = Number(r.price);
        if (price > 0) g.prices.push(price);
        const dur = Number(r.duration_minutes);
        if (dur > 0) g.durations.push(dur);
        const t = toHHMM(r.departure_time);
        if (t) g.times.set(t, (g.times.get(t) || 0) + 1);
        const carrier = normalizeCarrierName(r.transport_company);
        if (carrier && !g.carriers.has(carrierKey(carrier))) g.carriers.set(carrierKey(carrier), carrier);
        const date = r.departure_date ? String(r.departure_date).substring(0, 10) : null;
        const isUpcoming = date && (date > today || (date === today && t && t >= nowTime));
        if (isUpcoming) {
            g.upcoming += 1;
            if (price > 0) g.upcomingPrices.push(price);
            const key = `${date} ${t || '00:00'}`;
            if (!g.next || key < g.next.key) g.next = { key, date, time: t };
        }
    }

    return [...groups.values()]
        .filter(g => g.trips >= minTrips)
        .map(g => {
            const priceSrc = g.upcomingPrices.length ? g.upcomingPrices : g.prices;
            return {
                slug: g.slug,
                from: g.from,
                to: g.to,
                trips_count: g.trips,
                upcoming_count: g.upcoming,
                min_price: priceSrc.length ? Math.min(...priceSrc) : null,
                currency: 'TJS',
                typical_duration_minutes: median(g.durations),
                departure_times: [...g.times.entries()]
                    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
                    .slice(0, 6).map(e => e[0]).sort(),
                carriers: [...g.carriers.values()].sort().slice(0, 6),
                next_departure: g.next ? { date: g.next.date, time: g.next.time } : null
            };
        })
        .sort((a, b) => b.trips_count - a.trips_count || (a.slug < b.slug ? -1 : 1));
}

module.exports = { normalizeCarrierName, normalizeCityName, slugifyCity, buildRouteSlug, aggregateBusRoutes };
