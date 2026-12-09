'use client';

// Page analytics for the website (BUWEB-132, spec 19.o): Plausible, pageviews
// only. The tracker is bundled into the site's own JavaScript, so nothing is
// loaded from plausible.io; the only thing that leaves is the event POST to
// the endpoint below (the CSP's connect-src names exactly that address).
// Every extra is off: outbound links, file downloads, form submissions,
// hash routing, custom events. The tracker sets no cookie, and it skips
// localhost and automated browsers, so local runs and the test suite send
// nothing. (It also sends scroll depth and time on page by itself; the
// Privacy page says so.) What the Privacy page promises is enforced here:
// the address is cut at "?" and "#", and the referrer is cut to its site.
import { useEffect } from 'react';
import { init } from '@plausible-analytics/tracker';
import { cleanPayload } from '@/lib/analytics-clean.mjs';

export const PLAUSIBLE_DOMAIN = 'bengusa.pro';
export const PLAUSIBLE_ENDPOINT = 'https://plausible.io/api/event';

let started = false;

export default function PageAnalytics() {
    useEffect(() => {
        if (started) return;
        started = true;
        try {
            init({
                domain: PLAUSIBLE_DOMAIN,
                endpoint: PLAUSIBLE_ENDPOINT,
                autoCapturePageviews: true,
                outboundLinks: false,
                fileDownloads: false,
                formSubmissions: false,
                hashBasedRouting: false,
                captureOnLocalhost: false,
                logging: false,
                transformRequest: cleanPayload,
            });
        } catch {
            // Analytics must never break the page.
        }
    }, []);
    return null;
}
