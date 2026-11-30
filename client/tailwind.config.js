/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        teal: {
          primary: '#0F766E',
        },
        amber: {
          highlight: '#F59E0B',
        },
        red: {
          alert: '#DC2626',
        },
        slate: {
          text: '#1E293B',
          secondary: '#64748B',
          border: '#E2E8F0',
          light: '#F8FAFC',
        },
      },
      fontFamily: {
        sans: ['"Noto Sans Tamil"', '"Noto Sans"', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
