// What the page-analytics call may send (BUWEB-132, spec 19.o). Pure, no
// imports, so the tests can run it without a browser.
// The Privacy page promises: the page address without anything after "?"
// (and nothing after "#"), and the referrer as a site only.
export function cleanPayload(payload) {
    try {
        payload.u = String(payload.u).split('?')[0].split('#')[0];
        if (payload.r) {
            try { payload.r = new URL(payload.r).origin; } catch { payload.r = null; }
        }
    } catch {
        return null; // a payload we cannot clean is not sent
    }
    return payload;
}
