/* Delayed tag loader. Inlined by TrackingLoader.astro only when a tracking ID is configured.
   window.__rc = { m: Meta Pixel ID, g: GA4 ID, a: Google Ads ID, l: Google Ads lead label } */
(function () {
  var c = window.__rc || {}, w = window, d = document;
  w.dataLayer = w.dataLayer || [];
  w.gtag = function () { w.dataLayer.push(arguments); };
  if (c.g || c.a) {
    gtag('js', new Date());
    if (c.g) gtag('config', c.g);
    if (c.a) gtag('config', c.a);
  }
  if (c.m) {
    var n = (w.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); });
    if (!w._fbq) w._fbq = n;
    n.push = n; n.loaded = true; n.version = '2.0'; n.queue = [];
    fbq('init', c.m);
    fbq('track', 'PageView');
  } else {
    w.fbq = function () {};
  }
  var evs = ['scroll', 'pointerdown', 'keydown', 'touchstart'], done = false;
  function add(src) { var s = d.createElement('script'); s.async = true; s.src = src; d.head.appendChild(s); }
  function load() {
    if (done) return; done = true;
    evs.forEach(function (e) { removeEventListener(e, load); });
    if (c.g || c.a) add('https://www.googletagmanager.com/gtag/js?id=' + (c.g || c.a));
    if (c.m) add('https://connect.facebook.net/en_US/fbevents.js');
  }
  w.__rcLoadNow = load; // used by /thank-you/ so conversions are sent before the visitor leaves for WhatsApp
  evs.forEach(function (e) { addEventListener(e, load, { passive: true }); });
  if (d.readyState === 'complete') setTimeout(load, 3000);
  else addEventListener('load', function () { setTimeout(load, 3000); });

  // Contact click tracking for tel: and WhatsApp links
  d.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    var h = a.getAttribute('href') || '';
    var kind = h.indexOf('tel:') === 0 ? 'click_call' : h.indexOf('wa.me/') > -1 ? 'click_whatsapp' : '';
    if (!kind) return;
    if (c.m) fbq('track', 'Contact');
    if (c.g) gtag('event', kind, { link_url: h.split('?')[0] });
  });
})();
