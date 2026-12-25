import { defineConfig } from 'vitest/config';

/** npm run uctan: üretim derlemesini gerçek Chrome’da, yerel bir GitHub taklidiyle dener */
export default defineConfig({
  test: {
    include: ['tests/uctan/**/*.uc.ts'],
    globalSetup: 'tests/uctan/kurulum.ts',
    environment: 'node',
    testTimeout: 60_000,
    hookTimeout: 40_000,
    // Her dosya kendi Chrome’unu açar; hepsi birden bilgisayarı yorar
    maxWorkers: '45%',
  },
});
