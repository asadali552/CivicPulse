export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          100: '#eaf2eb', 200: '#cde5d6', 300: '#a4d3b9', 400: '#86c9a7',
          500: '#51a37e', 600: '#318060', 700: '#185b43', 800: '#01411c', 950: '#102a20',
          on: '#ffffff',
        },
        civic: { obsidian: '#070A11', navy: '#0C1322', surface: '#111B2E', card: '#15223A', border: '#1E2F4F' } },
      fontFamily: { sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'], mono: ['JetBrains Mono', 'SFMono-Regular', 'Menlo', 'monospace'] },
    },
  },
  plugins: [],
};
