import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'store.adityastudio.editor',
  appName: 'AS Editor',
  webDir: 'www',
  server: {
    url: 'https://www.adityastudio.store/editor',
    cleartext: false,
    allowNavigation: ['adityastudio.store', 'www.adityastudio.store']
  },
  android: {
    allowMixedContent: false
  }
};

export default config;
