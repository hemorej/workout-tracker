// Applies pending drizzle migrations on the production server. CI bundles this into a single
// migrate.cjs (the droplet has no node_modules or drizzle-kit); the deploy script runs it before
// switching to a new release. Same migrator and bookkeeping table (drizzle.__drizzle_migrations)
// as `drizzle-kit migrate`.
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import pg from 'pg'

const url = process.env.NUXT_DATABASE_URL
if (!url) {
    console.error('NUXT_DATABASE_URL is not set')
    process.exit(1)
}

const pool = new pg.Pool({ connectionString: url })

migrate(drizzle(pool), { migrationsFolder: process.argv[2] ?? './drizzle' })
    .then(() => console.log('migrations up to date'))
    .catch((err) => {
        console.error(err)
        process.exitCode = 1
    })
    .finally(() => pool.end())
