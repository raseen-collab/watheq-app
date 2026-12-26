import type { Config } from "tailwindcss";
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/maintenance.ts"],
  theme: {
    extend: {
      colors: {
        ink: "#0B211F", deep: "#0E3A37", deep2: "#0A2C2A",
        /* (26 ديسمبر 2026) المرحلة الأولى: رمادي دافئ محايد بدل الكريمي، والبطاقات بيضاء فوقه */
        paper: "#F2F1ED", paper2: "#EAE8E2", line: "#DDDBD3",
        muted: "#4E5D5A", gold: "#B8791F", goldSoft: "#E7C877",
        /* ذهبي داكن للنصوص الصغيرة: #B8791F على أبيض = 3.63 (دون معيار AA)،
           وهذا 5.4 — يُستعمل لكل نصّ ذهبي أصغر من 18px */
        goldInk: "#8A5A11",
        /* AA على الأبيض: الأخضر 5.4 والأحمر 6.3 (كانا 3.4 و4.3) — جولة 3 */
        paid: "#137A50", late: "#A5322C",
      },
      fontFamily: {
        sans: ["-apple-system", "BlinkMacSystemFont", '"IBM Plex Sans Arabic"', "system-ui", "sans-serif"],
        display: ["-apple-system", "BlinkMacSystemFont", '"IBM Plex Sans Arabic"', "system-ui", "sans-serif"],
      },
      /* شاشات الكمبيوتر: عمود الأقسام الجانبي */
      screens: { wide: "1340px" },
      borderRadius: { md: "8px", lg: "10px", xl: "14px", "2xl": "20px" },
    },
  },
  plugins: [],
};
export default config;
