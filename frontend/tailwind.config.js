/** Per-role themes are driven by CSS variables (see index.css): public=logo orange/navy, student=navy, admin=deep navy, super=logo brown, college=teal. */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: { DEFAULT: "rgb(var(--brand) / <alpha-value>)", dark: "rgb(var(--brand-dark) / <alpha-value>)", soft: "rgb(var(--brand-soft) / <alpha-value>)" },
        navy: { DEFAULT: "#162951", 900: "#0d1a38", 700: "#1f3a78" },
        saffron: "#F67D20",
        brown: "#BA5004",
        gold: "#BA5004",
      },
      fontFamily: { sans: ["Poppins", "Noto Sans Devanagari", "system-ui", "sans-serif"], display: ["Poppins", "Noto Sans Devanagari", "system-ui", "sans-serif"] },
      keyframes: {
        float: { "0%,100%": { transform: "translateY(0)" }, "50%": { transform: "translateY(-14px)" } },
        marquee: { from: { transform: "translateX(0)" }, to: { transform: "translateX(-50%)" } },
        shimmer: { from: { backgroundPosition: "0% 50%" }, to: { backgroundPosition: "200% 50%" } },
      },
      animation: { float: "float 6s ease-in-out infinite", "float-slow": "float 9s ease-in-out infinite", marquee: "marquee 30s linear infinite", shimmer: "shimmer 6s linear infinite" },
      boxShadow: { card: "0 1px 2px rgb(16 24 40 / .05), 0 4px 16px rgb(16 24 40 / .06)" },
    },
  },
  plugins: [],
};
