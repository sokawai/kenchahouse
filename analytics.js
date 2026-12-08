/* Kencha House: Google Analytics 4.
   Loaded on every page with <script src="/analytics.js" async></script>.
   - Only runs on the live site (kenchahouse.ca), so previews and local copies are not counted.
   - Sends the page address WITHOUT its query string (keeps utm_ campaign tags only),
     so nothing like ?email=... on the unsubscribe page ever reaches Google.
   - No names, emails or other personal details are sent. */
(function () {
  var GA_ID = 'G-XXXXXXXXXX';
  var host = location.hostname.replace(/^www\./, '');
  window.khTrack = function () {};
  if (host !== 'kenchahouse.ca' || !/^G-[A-Z0-9]+$/.test(GA_ID) || GA_ID === 'G-XXXXXXXXXX') return;

  var keep = new URLSearchParams();
  new URLSearchParams(location.search).forEach(function (v, k) { if (/^utm_/.test(k)) keep.append(k, v); });
  var qs = keep.toString();
  var pageLocation = location.origin + location.pathname + (qs ? '?' + qs : '');

  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { dataLayer.push(arguments); };
  gtag('js', new Date());
  gtag('config', GA_ID, {
    page_location: pageLocation,
    allow_google_signals: false,
    allow_ad_personalization_signals: false
  });

  // Custom events, e.g. khTrack('sign_up', { class_id: 'korean-language-class' }).
  window.khTrack = function (name, params) { gtag('event', name, params || {}); };

  var s = document.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
  document.head.appendChild(s);
})();
