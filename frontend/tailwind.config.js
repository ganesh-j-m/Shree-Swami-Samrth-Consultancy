/** Per-role themes are driven by CSS variables (see index.css): public=saffron/navy, student=teal, admin=indigo, super=maroon. */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: { DEFAULT: "rgb(var(--brand) / <alpha-value>)", dark: "rgb(var(--brand-dark) / <alpha-value>)", soft: "rgb(var(--brand-soft) / <alpha-value>)" },
        navy: { DEFAULT: "#1E2B55", 900: "#141d3b" },
        saffron: "#E8701A",
        gold: "#C9962B",
      },
      fontFamily: { sans: ["Inter", "system-ui", "sans-serif"], display: ["Poppins", "Inter", "sans-serif"] },
      boxShadow: { card: "0 1px 2px rgb(16 24 40 / .05), 0 4px 16px rgb(16 24 40 / .06)" },
    },
  },
  plugins: [],
};
