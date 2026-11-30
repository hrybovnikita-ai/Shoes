import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const DEV_OPEN_URL = "http://shoes.localhost:5173/";

export default defineConfig({
  plugins: [react()],

  server: {
    host: true,
    port: 5173,
    strictPort: true,
    open: DEV_OPEN_URL,

    proxy: {
      "/api": {
        target: "http://127.0.0.1:5000",
        changeOrigin: true,
        secure: false,
        ws: false,
      },
      "/socket.io": {
        target: "http://127.0.0.1:5000",
        changeOrigin: true,
        secure: false,
        ws: true,
      },
    },
  },
});
