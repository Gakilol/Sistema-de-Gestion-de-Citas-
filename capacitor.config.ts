/**
 * Capacitor configuration for NovaCita Android (.apk) and future iOS App Store builds.
 * Loaded by Capacitor CLI in `.github/workflows/build-android-apk.yml` (runs free on GitHub Actions).
 */
const serverUrl =
  process.env.CAPACITOR_SERVER_URL ||
  process.env.NEXT_PUBLIC_APP_URL ||
  'https://sistema-de-gestion-de-citas.vercel.app';

const config = {
  appId: 'app.novacita.mobile',
  appName: 'NovaCita',
  webDir: 'public',
  server: {
    url: serverUrl,
    cleartext: false,
    androidScheme: 'https',
    allowNavigation: [
      '*.vercel.app',
      '*.paypal.com',
      'wa.me',
      'api.whatsapp.com',
    ],
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#080808',
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  ios: {
    contentInset: 'automatic',
    backgroundColor: '#080808',
    allowsLinkPreview: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      backgroundColor: '#080808',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#080808',
    },
  },
};

export default config;
