import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// A relative base lets the build be hosted from any folder, such as GitHub Pages.
export default defineConfig({ base: "./", plugins: [react()] });
