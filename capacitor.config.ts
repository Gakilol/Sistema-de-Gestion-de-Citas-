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
    backgroundColor: '#f8fafc',
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  ios: {
    contentInset: 'automatic',
    backgroundColor: '#f8fafc',
    allowsLinkPreview: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 900,
      backgroundColor: '#f8fafc',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
    },
    StatusBar: {
      style: 'LIGHT',
      backgroundColor: '#f8fafc',
    },
  },
};

export default config;
