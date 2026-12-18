/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter"', '"Segoe UI"', '"PingFang SC"', '"Microsoft YaHei"', 'sans-serif'],
        mono: ['"JetBrains Mono"', '"Cascadia Code"', '"Consolas"', 'monospace'],
      },
      // Studio Paper Palette: crisp daylight CAD & hardware IDE surfaces with high-contrast jewel accents.
      colors: {
        slate: {
          50: '#0f172a',
          100: '#16202e',
          200: '#243244',
          300: '#3b4d63',
          400: '#586b82',
          500: '#64768c',
          600: '#8a9ab0',
          700: '#d3dce8',
          800: '#e6edf5',
          900: '#ffffff',
          950: '#f3f6fb',
        },
        emerald: {
          200: '#1864ab',
          300: '#1971c2',
          400: '#1c7ed6',
          500: '#1c7ed6',
          600: '#1864ab',
        },
        cyan: {
          200: '#0e7490',
          300: '#0891b2',
          400: '#0891b2',
          500: '#06b6d4',
          600: '#0891b2',
        },
        sky: {
          200: '#0369a1',
          300: '#0284c7',
          400: '#0284c7',
          500: '#0ea5e9',
          600: '#0284c7',
        },
        amber: {
          200: '#92400e',
          300: '#b45309',
          400: '#d97706',
          500: '#f59e0b',
          950: '#fffbeb',
        },
        rose: {
          200: '#9f1239',
          300: '#be123c',
          400: '#e11d48',
          500: '#f43f5e',
          600: '#e11d48',
          900: '#ffe4e6',
          950: '#fff1f2',
        },
        violet: {
          200: '#5b21b6',
          300: '#6d28d9',
          400: '#7c3aed',
          500: '#8b5cf6',
          600: '#7c3aed',
        },
        fuchsia: {
          200: '#86198f',
          300: '#a21caf',
          400: '#c026d3',
          500: '#d946ef',
        },
        teal: {
          200: '#115e59',
          300: '#0f766e',
          400: '#0d9488',
          500: '#14b8a6',
        },
        indigo: {
          100: '#312e81',
          200: '#3730a3',
          300: '#4338ca',
          400: '#4f46e5',
          500: '#6366f1',
        },
        orange: {
          200: '#9a3412',
          300: '#c2410c',
          400: '#ea580c',
          500: '#f97316',
        },
      },
    },
  },
  plugins: [],
}
