'use strict';
// Never exchange, persist or forward a code in the fallback page.
if (location.search || location.hash) history.replaceState(null, '', location.pathname);
