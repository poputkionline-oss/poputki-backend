'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeCarrierName, slugifyCity, buildRouteSlug, normalizeCityName, aggregateBusRoutes } = require('../utils/seoRoutes');

describe('seoRoutes', () => {
    it('transliterates and strips country suffix', () => {
        assert.equal(normalizeCityName('Душанбе, Таджикистан'), 'Душанбе');
        assert.equal(slugifyCity('Худжанд'), 'khujand');
        assert.equal(buildRouteSlug('Душанбе, Таджикистан', 'Худжанд'), 'dushanbe-khujand');
        assert.equal(buildRouteSlug('Душанбе', 'Душанбе'), null);
        assert.equal(buildRouteSlug('', 'Худжанд'), null);
    });
    it('strips parenthesised country codes and normalises carrier quotes', () => {
        assert.equal(normalizeCityName('Худжанд (ТЈ)'), 'Худжанд');
        assert.equal(buildRouteSlug('Худжанд (ТЈ)', 'Нижневартовск (РФ)'), 'khujand-nizhnevartovsk');
        assert.equal(normalizeCarrierName('ООО \\"Рохи  Абрешим\\"'), 'ООО Рохи Абрешим');
        assert.equal(normalizeCarrierName('ООО "Рохи Абрешим"'), 'ООО Рохи Абрешим');
    });
    it('dedupes carriers differing only by homoglyphs, invisible chars or quotes', () => {
        const base = { from_city: 'Худжанд (ТЈ)', to_city: 'Сургут (РФ)', price: 700, departure_date: '2026-01-01', departure_time: '12:00:00' };
        const names = ['ООО "Рохи Абрешим"', 'ООО Рохи\u200B Абрешим', 'OOO Роxи Абрешим', 'ООО «Рохи Абрешим»'];
        const out = aggregateBusRoutes(names.map(n => ({ ...base, transport_company: n })), new Date('2026-12-12T00:00:00Z'));
        assert.equal(out[0].carriers.length, 1);
    });
    it('shows mixed-script carrier names in Cyrillic', () => {
        assert.equal(normalizeCarrierName('OOO Рохи Абрешим'), 'ООО Рохи Абрешим');
        assert.equal(normalizeCarrierName('Alfa Bus'), 'Alfa Bus');
    });
    it('aggregates only safe fields and applies min trips', () => {
        const now = new Date('2026-12-12T10:00:00Z');
        const rows = [
            { from_city: 'Душанбе', to_city: 'Худжанд', price: 100, departure_date: '2026-12-10', departure_time: '08:00:00', duration_minutes: 300, transport_company: 'A', passengers_data: 'SECRET' },
            { from_city: 'Душанбе, Таджикистан', to_city: 'Худжанд', price: 120, departure_date: '2026-12-14', departure_time: '08:00:00', duration_minutes: 320, transport_company: 'B', operator_id: 5 },
            { from_city: 'Душанбе', to_city: 'Бишкек', price: 300, departure_date: '2026-12-14', departure_time: '09:00:00' }
        ];
        const out = aggregateBusRoutes(rows, now);
        assert.equal(out.length, 1);
        const r = out[0];
        assert.equal(r.slug, 'dushanbe-khujand');
        assert.equal(r.trips_count, 2);
        assert.equal(r.upcoming_count, 1);
        assert.equal(r.min_price, 120);
        assert.equal(r.typical_duration_minutes, 310);
        assert.deepEqual(r.departure_times, ['08:00']);
        assert.deepEqual(r.next_departure, { date: '2026-12-14', time: '08:00' });
        assert.ok(!JSON.stringify(r).includes('SECRET'));
        assert.ok(!('operator_id' in r));
    });
});
