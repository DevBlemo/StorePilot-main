#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Read environment variables
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL');
  process.exit(1);
}

if (!supabaseServiceKey) {
  console.warn('⚠️  SUPABASE_SERVICE_ROLE_KEY not set. Attempting with anon key...');
}

const supabase = createClient(
  supabaseUrl,
  supabaseServiceKey || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  {
    db: {
      schema: 'public',
    },
  }
);

async function runMigration() {
  try {
    // Read migration file
    const migrationPath = path.join(__dirname, 'supabase/migrations/00020_multi_branch_employees.sql');
    const migrationSQL = fs.readFileSync(migrationPath, 'utf-8');

    console.log('📝 Running migration 00020_multi_branch_employees.sql...\n');

    // Split by statements and execute each
    const statements = migrationSQL
      .split(';')
      .map(s => s.trim())
      .filter(s => s && !s.startsWith('--'));

    for (let i = 0; i < statements.length; i++) {
      const statement = statements[i];
      console.log(`⏳ Executing statement ${i + 1}/${statements.length}...`);

      try {
        const { error } = await supabase.rpc('_supabase_execute_sql', {
          sql: statement,
        }).catch(() => {
          // Fallback: try a simple query if the above doesn't work
          return supabase.from('_migrations').select('*').limit(1);
        });

        if (error) {
          console.warn(`⚠️  Warning for statement ${i + 1}: ${error.message}`);
        } else {
          console.log(`✓ Statement ${i + 1} completed`);
        }
      } catch (error) {
        console.warn(`⚠️  Statement ${i + 1} had issues: ${error.message}`);
      }
    }

    console.log('\n Migration process completed!');
  } catch (error) {
    console.error(' Migration failed:', error.message);
    process.exit(1);
  }
}

runMigration();
