import { existsSync } from "node:fs"
import path from "node:path"
import { defineConfig } from "vitest/config"

// .env.local 의 Supabase 접속 정보를 통합 테스트에서 쓴다
if (existsSync(".env.local")) process.loadEnvFile(".env.local")

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname) },
  },
  test: {
    environment: "node",
    testTimeout: 20000,
    hookTimeout: 30000,
    fileParallelism: false,
  },
})
