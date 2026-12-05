// Use local backend during local development and Render test API for deployed previews.
(function () {
  var host = typeof window !== 'undefined' && window.location ? window.location.hostname : '';
  var isLocal = host === 'localhost' || host === '127.0.0.1';
  window.BDF_API_URL = isLocal
    ? 'http://localhost:3000'
    : 'https://blooddonorfinderbit-v2-test.onrender.com';
})();
window.BDF_TURNSTILE_SITE_KEY = '0x4AAAAAAGMyomfRg2g18p6x';

// Add the OAuth Web Client ID here after creating it in Google Cloud Console.
window.BDF_GOOGLE_CLIENT_ID = '145807500828-fonrnbq638bhjteen3hbstu957hvcrnh.apps.googleusercontent.com';
window.initGoogleSignIn = window.initGoogleSignIn || function () { window.__bdfGoogleLoaded = true; };
