const express = require('express');
const router = express.Router();
const supabase = require('../db');
const { aggregateBusRoutes } = require('../utils/seoRoutes');

// Public, unauthenticated, aggregate-only endpoints for SEO landing pages.
const CACHE_TTL_MS = 10 * 60 * 1000;
const WINDOW_DAYS = 180;
const MAX_ROWS = 5000;
let cache = { at: 0, data: null };

async function loadRoutes() {
    if (cache.data && Date.now() - cache.at < CACHE_TTL_MS) return cache.data;
    const since = new Date(Date.now() - WINDOW_DAYS * 86400000).toISOString().split('T')[0];
    // Explicit allowlist of columns; no ids, no operator/bus/booking data.
    const { data, error } = await supabase
        .from('bus_tickets')
        .select('from_city, to_city, price, departure_date, departure_time, duration_minutes, transport_company')
        .neq('status', 'cancelled')
        .gte('departure_date', since)
        .limit(MAX_ROWS);
    if (error) throw error;
    const minTrips = Number(process.env.SEO_ROUTE_MIN_TRIPS);
    const routes = aggregateBusRoutes(data || [], new Date(), Number.isFinite(minTrips) && minTrips > 0 ? { minTrips } : {});
    cache = { at: Date.now(), data: routes };
    return routes;
}

router.get('/bus-routes', async (req, res) => {
    try {
        const routes = await loadRoutes();
        res.set('Cache-Control', 'public, max-age=300');
        res.json(routes);
    } catch (err) {
        if (cache.data) return res.json(cache.data); // serve stale on failure
        res.status(500).json({ error: 'Failed to load routes' });
    }
});

router.get('/bus-routes/:slug', async (req, res) => {
    try {
        const slug = String(req.params.slug || '').toLowerCase();
        if (!/^[a-z0-9-]{3,100}$/.test(slug)) return res.status(404).json({ error: 'Not found' });
        const route = (await loadRoutes()).find(r => r.slug === slug);
        if (!route) return res.status(404).json({ error: 'Not found' });
        res.set('Cache-Control', 'public, max-age=300');
        res.json(route);
    } catch (err) {
        res.status(500).json({ error: 'Failed to load route' });
    }
});

module.exports = router;
