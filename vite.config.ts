import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react-swc";
import { defineConfig } from "vite";
import { fileURLToPath, URL } from "node:url";

// https://vite.dev/config/
export default defineConfig({
  envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
  plugins: [
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('node_modules/react-dom') || id.includes('node_modules/react/')) {
              return 'vendor-react'
            }
            if (id.includes('framer-motion')) {
              return 'vendor-motion'
            }
            if (id.includes('@radix-ui')) {
              return 'vendor-radix'
            }
            if (id.includes('recharts') || id.includes('d3-')) {
              return 'vendor-charts'
            }
            if (id.includes('date-fns') || id.includes('uuid') || id.includes('zod') || id.includes('marked') || id.includes('sonner')) {
              return 'vendor-utils'
            }
            if (id.includes('@phosphor-icons') || id.includes('lucide-react')) {
              return 'vendor-icons'
            }
            if ((id.includes('@neondatabase/auth') && !id.includes('@neondatabase/auth-ui')) || id.includes('better-auth') || id.includes('@better-fetch') || id.includes('@better-auth')) {
              return 'vendor-auth'
            }
            if (id.includes('node_modules/three')) {
              // Keep GLTFLoader / meshopt in the lazy 3D walk chunk, not vendor-three.
              if (id.includes('/examples/')) {
                return undefined
              }
              return 'vendor-three'
            }
          }
        },
      },
    },
  },
});
