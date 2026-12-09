// Page analytics guards (BUWEB-132, spec 19.o). What the Privacy page promises
// ("without anything after a ?", the referrer as a site only, no other host)
// is checked here, so the promise and the code cannot drift apart.
import { test, expect } from '@playwright/test';
import { cleanPayload } from '../../src/lib/analytics-clean.mjs';
import { OUTSIDE_HOSTS, termHits } from '../support/release1-scan.mjs';

test.describe('Page analytics', () => {
    test('the address is cut at "?" and "#", and the referrer is cut to its site', () => {
        const cases = [
            [{ u: 'https://bengusa.pro/privacy/?a=1&b=2#top', r: 'https://www.example.com/path?q=secret' }, 'https://bengusa.pro/privacy/', 'https://www.example.com'],
            [{ u: 'https://bengusa.pro/', r: null }, 'https://bengusa.pro/', null],
            [{ u: 'https://bengusa.pro/#x', r: 'not a url' }, 'https://bengusa.pro/', null],
        ];
        for (const [input, u, r] of cases) {
            const out = cleanPayload({ ...input });
            expect.soft(out.u, `u for ${input.u}`).toBe(u);
            expect.soft(out.r, `r for ${input.u}`).toBe(r);
        }
    });

    test('the host scan allows only Plausible\'s event endpoint and data-policy address', () => {
        for (const s of ['https://plausible.io/api/event', 'plausible.io/data-policy']) {
            expect.soft(termHits('t', s, OUTSIDE_HOSTS), `allowed: ${s}`).toEqual([]);
        }
        for (const s of ['https://plausible.io/js/script.js', 'https://plausible.io/js/pa-abc.js', 'plausible.io']) {
            expect.soft(termHits('t', s, OUTSIDE_HOSTS).length, `should catch: ${s}`).toBeGreaterThan(0);
        }
    });
});
