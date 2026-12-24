// What the sniffer knows. Add a line here to teach it something; the logic is in detect.mjs.
// kind: desktop | server | site | cli | library | script | phone

// package.json dependency -> what it makes the project. First match wins, so apps come before their parts.
export const NODE_DEPS = [
  ['electron', 'desktop', 'Electron'],
  ['next', 'server', 'Next.js'],
  ['nuxt', 'server', 'Nuxt'],
  ['@remix-run/node', 'server', 'Remix'],
  ['@sveltejs/adapter-static', 'site', 'SvelteKit'],
  ['@sveltejs/kit', 'server', 'SvelteKit'],
  ['@nestjs/core', 'server', 'NestJS'],
  ['express', 'server', 'Express'],
  ['fastify', 'server', 'Fastify'],
  ['koa', 'server', 'Koa'],
  ['hono', 'server', 'Hono'],
  ['astro', 'site', 'Astro'],
  ['@11ty/eleventy', 'site', 'Eleventy'],
  ['react-scripts', 'site', 'Create React App'],
  ['vite', 'site', 'Vite'],
];

// Python package -> what it makes the project.
export const PYTHON_DEPS = [
  ['pywebview', 'desktop', 'pywebview'], ['pyqt5', 'desktop', 'PyQt'], ['pyqt6', 'desktop', 'PyQt'],
  ['pyside6', 'desktop', 'PySide'], ['wxpython', 'desktop', 'wxPython'], ['kivy', 'desktop', 'Kivy'], ['pygame', 'desktop', 'Pygame'],
  ['django', 'server', 'Django'], ['fastapi', 'server', 'FastAPI'], ['flask', 'server', 'Flask'], ['starlette', 'server', 'Starlette'],
  ['streamlit', 'server', 'Streamlit'],
  ['typer', 'cli', 'Typer'], ['click', 'cli', 'Click'],
];

// Package -> the database that has to be running for it. SQLite needs nothing, so it isn't here.
export const DATABASES = [
  ['mssql', 'SQL Server'], ['msnodesqlv8', 'SQL Server'], ['tedious', 'SQL Server'], ['pymssql', 'SQL Server'],
  ['pg', 'PostgreSQL'], ['postgres', 'PostgreSQL'], ['psycopg2', 'PostgreSQL'], ['psycopg2-binary', 'PostgreSQL'], ['psycopg', 'PostgreSQL'], ['asyncpg', 'PostgreSQL'],
  ['mysql2', 'MySQL'], ['mysql', 'MySQL'], ['pymysql', 'MySQL'], ['mysqlclient', 'MySQL'],
  ['mongoose', 'MongoDB'], ['mongodb', 'MongoDB'], ['pymongo', 'MongoDB'], ['ioredis', 'Redis'], ['redis', 'Redis'],
];
// Package -> the online service it talks to.
export const HOSTED = [['@supabase/supabase-js', 'Supabase'], ['supabase', 'Supabase'], ['firebase', 'Firebase'], ['firebase-admin', 'Firebase'], ['convex', 'Convex'], ['appwrite', 'Appwrite']];

// Source text that shows a program answers web requests.
export const SERVES = {
  node: /\bcreateServer\s*\(|\bBun\.serve\s*\(|\bDeno\.serve\s*\(/,
  python: /\b(HTTPServer|ThreadingHTTPServer)\s*\(|\b(Flask|FastAPI)\s*\(/,
};

// Lockfile -> package manager.
export const NODE_LOCKS = [['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['bun.lockb', 'bun'], ['bun.lock', 'bun'], ['package-lock.json', 'npm']];

export const RUNTIMES = {
  node: { name: 'Node.js', get: 'https://nodejs.org' },
  python: { name: 'Python', bin: 'python', also: ['py'], get: 'https://python.org' },
  rust: { name: 'Rust', bin: 'cargo', get: 'https://rustup.rs' },
  go: { name: 'Go', bin: 'go', args: ['version'], get: 'https://go.dev' },
  dotnet: { name: '.NET SDK', bin: 'dotnet', get: 'https://dotnet.microsoft.com' },
  java: { name: 'Java', bin: 'java', get: 'https://adoptium.net' },
};

export const KIND_NAMES = {
  desktop: 'Desktop app', server: 'Server', site: 'Website', cli: 'Command-line tool', library: 'Library', script: 'Script', phone: 'Phone app',
};

// Folders that never hold the app itself.
export const SKIP_DIRS = /^(\.|_|dist|build)|^(node_modules|src-tauri|out|target|vendor|venv|env|tests?|__tests__|fixtures?|examples?|samples?|demos?|docs?|spikes?|sandbox.*|public|static|assets|scripts?|tools?|perfect-install)$/i;
