import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        ink: "#11110f",
        paper: "#f6f4ef",
        gold: "#b99a61"
      }
    }
  },
  plugins: []
};

export default config;
