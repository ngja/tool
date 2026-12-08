// .env.local 의 SUPABASE_DB_PASSWORD 를 넣어 원격 프로젝트에 마이그레이션을 적용한다
import { spawnSync } from "node:child_process"

const result = spawnSync("npx", ["supabase", "db", "push", "--remote", ...process.argv.slice(2)], {
  stdio: "inherit",
  shell: process.platform === "win32",
  env: process.env,
})
process.exit(result.status ?? 1)
