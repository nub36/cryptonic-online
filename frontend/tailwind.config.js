/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        terminal: {
          950: "#070a0f",
          900: "#0b1018",
          850: "#0f1621",
          800: "#141d2a",
          700: "#202c3c",
          blue: "#3b82f6",
          cyan: "#22d3ee",
          green: "#24c78b",
          red: "#f05252",
          amber: "#f6b94a"
        }
      },
      boxShadow: {
        panel: "0 18px 50px rgba(0,0,0,.24)",
        glow: "0 0 24px rgba(34,211,238,.12)"
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "SFMono-Regular", "Consolas", "monospace"]
      }
    }
  },
  plugins: []
};
