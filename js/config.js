// Local development default. Before deployment, replace this with your Render API URL.
window.BDF_API_URL = 'http://127.0.0.1:3000';
window.BDF_TURNSTILE_SITE_KEY = '0x4AAAAAAGMyomfRg2g18p6x';

// Add the OAuth Web Client ID here after creating it in Google Cloud Console.
window.BDF_GOOGLE_CLIENT_ID = '';
window.initGoogleSignIn = window.initGoogleSignIn || function () { window.__bdfGoogleLoaded = true; };
